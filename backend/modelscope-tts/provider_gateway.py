"""Standardized pass-through adapters for SN's pluggable AI providers.

Each upstream endpoint is configured server-side. The gateway never accepts an
upstream URL or API key from the browser, preventing credential disclosure and
client-controlled SSRF. Providers must implement the documented SN adapter
contract; vendor-specific mapping belongs in a future named adapter.
"""
import os
from typing import Optional
from fastapi import HTTPException, UploadFile
from fastapi.responses import Response
import httpx

SLOT_ENV = {
    "director_llm": ("SN_DIRECTOR_BASE_URL", "SN_DIRECTOR_API_KEY", "SN_DIRECTOR_MODEL", "SN_DIRECTOR_API_PATH", "/chat/completions"),
    "image_generation": ("SN_IMAGE_BASE_URL", "SN_IMAGE_API_KEY", "SN_IMAGE_MODEL", "SN_IMAGE_API_PATH", "/images/generations"),
    "vision_analysis": ("SN_VISION_BASE_URL", "SN_VISION_API_KEY", "SN_VISION_MODEL", "SN_VISION_API_PATH", "/v1/media/vision"),
    "image_to_video": ("SN_VIDEO_BASE_URL", "SN_VIDEO_API_KEY", "SN_VIDEO_MODEL", "SN_VIDEO_API_PATH", "/v1/video/generate"),
    "tts": ("SN_TTS_BASE_URL", "SN_TTS_API_KEY", "SN_TTS_MODEL", "SN_TTS_API_PATH", "/v1/audio/speech"),
    "asr": ("SN_ASR_BASE_URL", "SN_ASR_API_KEY", "SN_ASR_MODEL", "SN_ASR_API_PATH", "/v1/audio/transcriptions"),
    "music": ("SN_MUSIC_BASE_URL", "SN_MUSIC_API_KEY", "SN_MUSIC_MODEL", "SN_MUSIC_API_PATH", "/v1/music/generate"),
    "upscale": ("SN_UPSCALE_BASE_URL", "SN_UPSCALE_API_KEY", "SN_UPSCALE_MODEL", "SN_UPSCALE_API_PATH", "/v1/images/upscale"),
}

def slot_config(slot: str):
    if slot not in SLOT_ENV:
        raise HTTPException(status_code=404, detail="未知的AI供应商能力")
    base_env, key_env, model_env, path_env, default_path = SLOT_ENV[slot]
    base = os.getenv(base_env, "").strip().rstrip("/")
    key = os.getenv(key_env, "").strip()
    model = os.getenv(model_env, "").strip()
    path = os.getenv(path_env, default_path).strip()
    if not (base and key and model):
        raise HTTPException(status_code=503, detail=f"{slot} 尚未配置服务地址、密钥和模型")
    if not base.startswith("https://"):
        raise HTTPException(status_code=503, detail="上游AI服务地址必须使用HTTPS")
    if not path.startswith("/") or "://" in path:
        raise HTTPException(status_code=500, detail="服务端供应商路径配置无效")
    return base, key, model, path

async def proxy_json(slot: str, payload: dict, timeout: float = 180.0):
    base, key, model, path = slot_config(slot)
    body = dict(payload or {})
    body.setdefault("model", model)
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
            upstream = await client.post(base + path, json=body, headers={
                "Authorization": "Bearer " + key,
                "Accept": "application/json",
                "Content-Type": "application/json",
            })
    except httpx.TimeoutException as exc:
        raise HTTPException(status_code=504, detail="上游AI服务响应超时") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="无法连接上游AI服务：" + type(exc).__name__) from exc
    if upstream.status_code >= 400:
        raise HTTPException(status_code=upstream.status_code, detail="上游AI服务请求失败：" + upstream.text[:800])
    content_type = upstream.headers.get("content-type", "application/json")
    return Response(content=upstream.content, status_code=upstream.status_code, media_type=content_type.split(";")[0],
                    headers={k: v for k, v in upstream.headers.items() if k.lower() in {"x-music-license", "x-music-commercial-use", "retry-after"}})

async def proxy_upload(slot: str, upload: UploadFile, fields: Optional[dict] = None, timeout: float = 300.0):
    base, key, model, path = slot_config(slot)
    data = dict(fields or {})
    data.setdefault("model", model)
    try:
        content = await upload.read()
        if not content:
            raise HTTPException(status_code=400, detail="上传文件为空")
        files = {"file": (upload.filename or "source.bin", content, upload.content_type or "application/octet-stream")}
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
            upstream = await client.post(base + path, data=data, files=files, headers={
                "Authorization": "Bearer " + key,
                "Accept": "application/json, audio/*, video/mp4, image/*",
            })
    except httpx.TimeoutException as exc:
        raise HTTPException(status_code=504, detail="上游AI服务处理超时") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="无法连接上游AI服务：" + type(exc).__name__) from exc
    if upstream.status_code >= 400:
        raise HTTPException(status_code=upstream.status_code, detail="上游AI服务请求失败：" + upstream.text[:800])
    content_type = upstream.headers.get("content-type", "application/octet-stream")
    return Response(content=upstream.content, status_code=upstream.status_code, media_type=content_type.split(";")[0],
                    headers={k: v for k, v in upstream.headers.items() if k.lower() in {"x-music-license", "x-music-commercial-use", "retry-after", "x-job-id"}})


def proxy_json_sync(slot: str, payload: dict, timeout: float = 240.0):
    base, key, model, path = slot_config(slot)
    body = dict(payload or {})
    body.setdefault("model", model)
    try:
        with httpx.Client(timeout=timeout, follow_redirects=False) as client:
            upstream = client.post(base + path, json=body, headers={
                "Authorization": "Bearer " + key,
                "Accept": "audio/*, application/json",
                "Content-Type": "application/json",
            })
    except httpx.TimeoutException as exc:
        raise HTTPException(status_code=504, detail="上游AI服务处理超时") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="无法连接上游AI服务：" + type(exc).__name__) from exc
    if upstream.status_code >= 400:
        raise HTTPException(status_code=upstream.status_code, detail="上游AI服务请求失败：" + upstream.text[:800])
    content_type = upstream.headers.get("content-type", "application/octet-stream")
    return Response(content=upstream.content, status_code=upstream.status_code, media_type=content_type.split(";")[0])


async def proxy_multi_upload(slot: str, uploads, fields: Optional[dict] = None, upstream_field: str = "files", timeout: float = 300.0):
    base, key, model, path = slot_config(slot)
    data = dict(fields or {})
    data.setdefault("model", model)
    file_parts = []
    for upload in uploads:
        content = await upload.read()
        if not content:
            raise HTTPException(status_code=400, detail="上传素材包含空文件")
        file_parts.append((upstream_field, (upload.filename or "source.bin", content, upload.content_type or "application/octet-stream")))
    if not file_parts:
        raise HTTPException(status_code=400, detail="没有上传需要分析的素材")
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
            upstream = await client.post(base + path, data=data, files=file_parts, headers={
                "Authorization": "Bearer " + key, "Accept": "application/json"
            })
    except httpx.TimeoutException as exc:
        raise HTTPException(status_code=504, detail="上游视觉模型处理超时") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="无法连接上游视觉模型：" + type(exc).__name__) from exc
    if upstream.status_code >= 400:
        raise HTTPException(status_code=upstream.status_code, detail="上游视觉模型请求失败：" + upstream.text[:800])
    try:
        payload = upstream.json()
    except ValueError as exc:
        raise HTTPException(status_code=502, detail="上游视觉模型没有返回有效JSON") from exc
    from fastapi.responses import JSONResponse
    return JSONResponse(content=payload, status_code=upstream.status_code)
