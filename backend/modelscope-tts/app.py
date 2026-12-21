import asyncio
import base64
import io
import json
import os
import subprocess
import threading
import time
import tempfile
from collections import defaultdict, deque
from pathlib import Path

import numpy as np
import soundfile as sf
import httpx
from fastapi import FastAPI, HTTPException, Request, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field
from scenedetect import AdaptiveDetector, detect
from provider_registry import get_capabilities, get_provider_registry
from provider_gateway import proxy_json, proxy_upload, proxy_json_sync, proxy_multi_upload, proxy_director, proxy_vision_files, proxy_music_audio, consume_provider_call

try:
    import edge_tts
except ImportError:
    edge_tts = None

MODEL_DIR = Path(os.getenv("XIAOZHI_TTS_MODEL_DIR", "/mnt/workspace/models"))
MAX_TEXT_CHARS = int(os.getenv("XIAOZHI_TTS_MAX_CHARS", "600"))
RATE_LIMIT_PER_MINUTE = max(1, int(os.getenv("XIAOZHI_TTS_RATE_LIMIT", "15")))
# Hojo-TTS-Light-40M officially publishes only two Mandarin voices, both female.
# Do not invent Chinese male IDs from its English voice catalog.
HOJO_VOICES = {"hojo_zh_f_01", "hojo_zh_f_02"}
KOKORO_MODEL_ID = "kokoro-1.1-zh-q8"
KOKORO_VOICES = {
    "xiaozhi_zh_f_warm": {"speaker": "zf_001", "name": "温柔女声", "gender": "female", "style": "温柔亲切"},
    "xiaozhi_zh_f_clear": {"speaker": "zf_002", "name": "清晰女声", "gender": "female", "style": "清晰知性"},
    "xiaozhi_zh_m_steady": {"speaker": "zm_009", "name": "沉稳男声", "gender": "male", "style": "成熟稳重"},
    "xiaozhi_zh_m_bright": {"speaker": "zm_010", "name": "阳光男声", "gender": "male", "style": "阳光活力"},
}
TTS_ENGINE = os.getenv("XIAOZHI_TTS_ENGINE", "edge").strip().lower()
YOVOICE_API_URL = os.getenv("YOVOICE_API_URL", "http://127.0.0.1:8081").rstrip("/")
YOVOICE_API_TOKEN = os.getenv("YOVOICE_API_TOKEN", "")
EDGE_VOICES = {
    "xiaozhi_zh_f_warm": {"voice": "zh-CN-XiaoxiaoNeural", "name": "温柔女声", "gender": "female", "style": "温柔亲切"},
    "xiaozhi_zh_f_clear": {"voice": "zh-CN-XiaoyiNeural", "name": "清晰女声", "gender": "female", "style": "清晰知性"},
    "xiaozhi_zh_f_soft": {"voice": "zh-CN-XiaobeiNeural", "name": "柔和女声", "gender": "female", "style": "柔和自然"},
    "xiaozhi_zh_m_steady": {"voice": "zh-CN-YunyangNeural", "name": "沉稳男声", "gender": "male", "style": "成熟稳重"},
    "xiaozhi_zh_m_bright": {"voice": "zh-CN-YunxiNeural", "name": "阳光男声", "gender": "male", "style": "阳光活力"},
    "xiaozhi_zh_m_deep": {"voice": "zh-CN-YunjianNeural", "name": "磁性男声", "gender": "male", "style": "低沉磁性"},
}
SAMPLE_RATE = 24000

app = FastAPI(title="Xiaozhi Unified Chinese TTS", version="1.0.1")
from merchant_pipeline import router as merchant_pipeline_router
origins = [item.strip() for item in os.getenv("XIAOZHI_TTS_ALLOWED_ORIGINS", "https://a674341702-sudo.github.io,capacitor://localhost,http://localhost,https://localhost").split(",") if item.strip()]
app.include_router(merchant_pipeline_router)
app.add_middleware(CORSMiddleware, allow_origins=origins or ["*"],
                   allow_methods=["GET", "POST", "OPTIONS"],
                   allow_headers=["Content-Type", "Accept"],
                   expose_headers=["Content-Type", "Content-Length", "X-Music-License", "X-Music-Commercial-Use", "X-Job-ID", "Retry-After"])

_model = None
_model_error = None
_inference_lock = threading.Lock()
# Limit simultaneous upstream Edge websocket sessions to reduce transient 502s.
_EDGE_MAX_CONCURRENCY = max(1, int(os.getenv("XIAOZHI_TTS_MAX_CONCURRENCY", "1")))
_edge_request_slots = threading.BoundedSemaphore(_EDGE_MAX_CONCURRENCY)
_requests = defaultdict(deque)


class TTSRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)
    voice: str = Field(default="xiaozhi_zh_f_warm", max_length=64)


def _load_model():
    global _model, _model_error
    required = [
        "Hojo-TTS-Light-40M-llm.onnx", "Hojo-TTS-Light-40M-fine_local.onnx",
        "Hojo-TTS-Light-40M-decoder.onnx", "Hojo-TTS-Light-40M-voice.npz",
        "config.json", "tokenizer.json", "tokenizer_config.json",
    ]
    missing = [name for name in required if not (MODEL_DIR / name).is_file()]
    if missing:
        _model_error = "模型文件不完整：" + ", ".join(missing)
        return
    try:
        import sys
        hojo_src = Path(os.getenv("HOJO_TTS_SOURCE", "/opt/hojo/Hojo-TTS-Light-40M"))
        if str(hojo_src) not in sys.path:
            sys.path.insert(0, str(hojo_src))
        from infer import get_model
        _model = get_model(model=str(MODEL_DIR))
        _model_error = None
    except Exception as exc:
        _model = None
        _model_error = f"模型加载失败：{type(exc).__name__}: {exc}"


@app.on_event("startup")
def startup():
    if TTS_ENGINE == "hojo":
        _load_model()


def _yovoice_headers():
    return {"Authorization": "Bearer " + YOVOICE_API_TOKEN}


def _kokoro_status():
    if not YOVOICE_API_TOKEN:
        return False, "Kokoro 服务令牌尚未配置"
    try:
        with httpx.Client(timeout=5.0) as client:
            status = client.get(YOVOICE_API_URL + "/v1/status", headers=_yovoice_headers())
            models = client.get(YOVOICE_API_URL + "/v1/models", headers=_yovoice_headers())
        if status.status_code != 200 or models.status_code != 200:
            return False, "Kokoro 推理服务暂不可用"
        if KOKORO_MODEL_ID not in models.text:
            return False, "中文 Kokoro 模型尚未安装"
        return True, None
    except Exception as exc:
        return False, "Kokoro 推理服务连接失败：" + type(exc).__name__


MAX_REFERENCE_VIDEO_BYTES = 100 * 1024 * 1024
REFERENCE_VIDEO_EXTENSIONS = {".mp4", ".mov", ".webm", ".mkv"}


@app.post("/v1/video/analyze")
def analyze_reference_video(video: UploadFile = File(...)):
    """Detect reference-video cut rhythm with PySceneDetect (BSD-3-Clause)."""
    suffix = Path(video.filename or "reference.mp4").suffix.lower()
    if suffix not in REFERENCE_VIDEO_EXTENSIONS:
        raise HTTPException(status_code=400, detail="参考视频仅支持 MP4、MOV、WebM 或 MKV")
    temp_path = None
    try:
        with tempfile.NamedTemporaryFile(prefix="sn-reference-", suffix=suffix, delete=False) as temp:
            temp_path = temp.name
            total = 0
            while True:
                chunk = video.file.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_REFERENCE_VIDEO_BYTES:
                    raise HTTPException(status_code=413, detail="参考视频超过100MB，请先压缩或截取片段")
                temp.write(chunk)
        if total < 1024:
            raise HTTPException(status_code=400, detail="参考视频文件为空或损坏")
        scenes = detect(temp_path, AdaptiveDetector(min_scene_len=15))
        cuts = []
        for index, scene in enumerate(scenes[:120]):
            start = max(0.0, float(scene[0].get_seconds()))
            end = max(start, float(scene[1].get_seconds()))
            if end <= start:
                continue
            cuts.append({
                "index": index + 1,
                "start_seconds": round(start, 3),
                "end_seconds": round(end, 3),
                "duration_seconds": round(end - start, 3)
            })
        duration = cuts[-1]["end_seconds"] if cuts else 0.0
        average = sum(item["duration_seconds"] for item in cuts) / len(cuts) if cuts else 0.0
        return {
            "success": True,
            "engine": "PySceneDetect",
            "license": "BSD-3-Clause",
            "duration_seconds": round(duration, 3),
            "shot_count": len(cuts),
            "average_shot_seconds": round(average, 3),
            "cuts": cuts
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=422, detail="参考视频镜头切点分析失败：" + type(exc).__name__) from exc
    finally:
        if temp_path and os.path.exists(temp_path):
            try:
                os.unlink(temp_path)
            except OSError:
                pass
        try:
            video.file.close()
        except Exception:
            pass


def _remote_provider_calls_enabled():
    if os.getenv("SN_PROVIDER_CALLS_ENABLED", "false").strip().lower() != "true":
        return False
    try:
        return int(os.getenv("SN_PROVIDER_DAILY_CALL_LIMIT", "0")) > 0
    except ValueError:
        return False


@app.get("/health")
def health():
    if _remote_provider_calls_enabled() and all(os.getenv(name, "").strip() for name in ("SN_TTS_PROVIDER", "SN_TTS_BASE_URL", "SN_TTS_API_KEY", "SN_TTS_MODEL")):
        provider_voices = [
            {"id": "xiaozhi_zh_f_warm", "name": "温柔女声", "gender": "female", "style": "温柔亲切"},
            {"id": "xiaozhi_zh_f_clear", "name": "清晰女声", "gender": "female", "style": "清晰自然"},
            {"id": "xiaozhi_zh_m_steady", "name": "稳重男声", "gender": "male", "style": "稳重自然"},
            {"id": "xiaozhi_zh_m_bright", "name": "明亮男声", "gender": "male", "style": "明亮有力"},
            {"id": "xiaozhi_zh_f_soft", "name": "柔和女声", "gender": "female", "style": "柔和舒缓"},
            {"id": "xiaozhi_zh_m_deep", "name": "深沉男声", "gender": "male", "style": "沉稳深厚"},
        ]
        return {"success": True, "service": "xiaozhi-unified-tts", "ready": False,
                "engine": "Configured SN TTS provider", "sample_rate": SAMPLE_RATE,
                "voices": [voice["id"] for voice in provider_voices],
                "voice_catalog": provider_voices,
                "error": "供应商凭据已配置，但尚未完成真实音频验收",
                "provider_verified": False, "status": "configured_unverified"}
    if TTS_ENGINE == "edge":
        available = edge_tts is not None
        catalog = [
            {"id": voice_id, **{key: value for key, value in voice.items() if key != "voice"}}
            for voice_id, voice in EDGE_VOICES.items()
        ] if available else []
        return {"success": True, "service": "xiaozhi-unified-tts", "ready": available,
                "engine": "Microsoft Edge online neural TTS", "sample_rate": SAMPLE_RATE,
                "voices": list(EDGE_VOICES) if available else [],
                "voice_catalog": catalog,
                "error": None if available else "edge-tts 依赖未安装"}
    if TTS_ENGINE == "kokoro":
        ready, error = _kokoro_status()
        catalog = [
            {"id": voice_id, **{key: value for key, value in voice.items() if key != "speaker"}}
            for voice_id, voice in KOKORO_VOICES.items()
        ] if ready else []
        return {"success": True, "service": "xiaozhi-unified-tts", "ready": ready,
                "engine": "Kokoro-82M-v1.1-zh via yovoice/audio.cpp", "sample_rate": SAMPLE_RATE,
                "voices": list(KOKORO_VOICES) if ready else [], "voice_catalog": catalog, "error": error}
    return {"success": True, "service": "xiaozhi-unified-tts", "ready": _model is not None,
            "engine": "Hojo-TTS-Light-40M-ONNX", "sample_rate": SAMPLE_RATE,
            "voices": sorted(HOJO_VOICES),
            "voice_catalog": [
                {"id": "hojo_zh_f_01", "name": "温柔女声", "gender": "female", "style": "温柔亲切"},
                {"id": "hojo_zh_f_02", "name": "清晰女声", "gender": "female", "style": "清晰自然"},
            ],
            "error": _model_error}




@app.get("/v1/providers")
def list_provider_slots():
    """Expose provider readiness only; never expose server credentials."""
    return get_provider_registry()


@app.get("/v1/capabilities")
def capabilities():
    """Report only capabilities that this service can actually execute."""
    return get_capabilities(tts_ready=bool(health().get("ready")))




@app.post("/v1/director/generate")
async def director_generate(payload: dict):
    return await proxy_director(payload)


@app.post("/v1/media/vision")
async def analyze_merchant_media_vision(files: list[UploadFile] = File(...), industry: str = ""):
    if not 1 <= len(files) <= 12:
        raise HTTPException(status_code=400, detail="商家素材视觉分析一次支持1到12个文件")
    return await proxy_vision_files(files, task="merchant_assets", industry=industry[:40])


@app.post("/v1/video/vision")
async def analyze_reference_video_vision(
    keyframes: list[UploadFile] = File(...),
    timestamps_seconds: str = Form(""),
    duration_seconds: str = Form("0"),
    task: str = Form("reference_video"),
    source_image: UploadFile | None = File(None),
    shot_context: str = Form("{}"),
):
    if task not in {"reference_video", "generated_clip_quality"}:
        raise HTTPException(status_code=400, detail="不支持的视频视觉分析任务")
    max_frames = 4 if task == "generated_clip_quality" else 5
    min_frames = 2 if task == "generated_clip_quality" else 1
    if not min_frames <= len(keyframes) <= max_frames:
        raise HTTPException(status_code=400, detail="视频视觉分析关键帧数量不正确")
    try:
        timestamps = json.loads(timestamps_seconds) if timestamps_seconds else []
        duration = min(600, max(0, float(duration_seconds or 0)))
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="视频关键帧时间信息格式无效")
    if not isinstance(timestamps, list) or len(timestamps) != len(keyframes):
        raise HTTPException(status_code=400, detail="关键帧数量与时间戳不一致")
    if task == "generated_clip_quality":
        if source_image is None:
            raise HTTPException(status_code=400, detail="成片质检缺少原始商家照片")
        try:
            context = json.loads(shot_context or "{}")
        except ValueError:
            raise HTTPException(status_code=400, detail="成片质检镜头说明格式无效")
        if not isinstance(context, dict):
            raise HTTPException(status_code=400, detail="成片质检镜头说明必须是对象")
        return await proxy_vision_files(
            keyframes, task=task, timestamps=timestamps, duration_seconds=duration,
            source_image=source_image, shot_context=context
        )
    return await proxy_vision_files(keyframes, task=task, timestamps=timestamps, duration_seconds=duration)


@app.post("/v1/images/generate")
async def image_generate(payload: dict):
    body = dict(payload or {})
    prompt = str(body.get("prompt") or "").strip()
    if len(prompt) < 4 or len(prompt) > 2000:
        raise HTTPException(status_code=400, detail="图片生成提示词长度必须为4到2000个字符")
    try:
        count = int(body.get("n", 1))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="图片生成数量只支持1到4张")
    if not 1 <= count <= 4:
        raise HTTPException(status_code=400, detail="图片生成数量只支持1到4张")
    body["prompt"] = prompt
    body["n"] = count
    response = await proxy_json("image_generation", body, timeout=240.0)
    if "json" not in (response.media_type or "").lower():
        raise HTTPException(status_code=502, detail="图片生成服务未返回JSON图片结果")
    try:
        result = json.loads(response.body)
    except ValueError as exc:
        raise HTTPException(status_code=502, detail="图片生成服务返回的JSON无效") from exc
    data = result.get("data") if isinstance(result, dict) else None
    if not isinstance(data, list) or not data:
        raise HTTPException(status_code=502, detail="图片生成服务没有返回图片数据")
    for item in data:
        if not isinstance(item, dict):
            raise HTTPException(status_code=502, detail="图片生成结果结构无效")
        encoded = item.get("b64_json") or item.get("b64")
        url = item.get("url")
        if encoded:
            try:
                raw = base64.b64decode(encoded, validate=True)
            except Exception as exc:
                raise HTTPException(status_code=502, detail="生成图片Base64数据无效") from exc
            valid = (raw.startswith(b"\xff\xd8\xff") or raw.startswith(b"\x89PNG\r\n\x1a\n") or
                     (len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"))
            if not valid or len(raw) < 128 or len(raw) > 20 * 1024 * 1024:
                raise HTTPException(status_code=502, detail="生成图片文件无效或大小异常")
        elif isinstance(url, str) and url.startswith("https://"):
            continue
        else:
            raise HTTPException(status_code=502, detail="图片生成结果必须包含有效图片数据或HTTPS图片地址")
    return response


@app.post("/v1/images/upscale")
async def image_upscale(file: UploadFile = File(...), scale: str = Form("2")):
    content_type = (file.content_type or "").lower()
    if content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=415, detail="图片增强只接受 JPG、PNG 或 WebP 图片")
    if scale not in {"2", "4"}:
        raise HTTPException(status_code=400, detail="图片增强倍率只支持2倍或4倍")
    raw = await file.read()
    if not raw or len(raw) > 20 * 1024 * 1024:
        raise HTTPException(status_code=413 if raw else 400, detail="图片为空或超过20MB，请先压缩")
    await file.seek(0)
    response = await proxy_upload("upscale", file, {"scale": scale}, timeout=240.0)
    result_type = (response.media_type or "").lower().split(";")[0]
    data = response.body
    valid = (
        (result_type == "image/jpeg" and data.startswith(b"\xff\xd8\xff")) or
        (result_type == "image/png" and data.startswith(b"\x89PNG\r\n\x1a\n")) or
        (result_type == "image/webp" and len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP")
    )
    if not valid or len(data) < 128 or len(data) > 40 * 1024 * 1024:
        raise HTTPException(status_code=502, detail="图片增强服务未返回有效图片文件")
    return response


@app.post("/v1/audio/transcriptions")
async def audio_transcribe(file: UploadFile = File(...), language: str = "zh"):
    allowed_audio_types = {
        "audio/wav", "audio/x-wav", "audio/mpeg", "audio/mp3", "audio/mp4",
        "audio/x-m4a", "audio/aac", "audio/ogg", "audio/webm", "audio/flac",
        "application/octet-stream",
    }
    content_type = (file.content_type or "application/octet-stream").lower().split(";")[0]
    suffix = Path(file.filename or "").suffix.lower()
    allowed_suffixes = {".wav", ".mp3", ".m4a", ".aac", ".ogg", ".webm", ".flac"}
    if content_type not in allowed_audio_types and suffix not in allowed_suffixes:
        raise HTTPException(status_code=415, detail="语音识别仅支持 WAV、MP3、M4A、AAC、OGG、WebM 或 FLAC")
    if language not in {"zh", "zh-CN", "auto", "en"}:
        raise HTTPException(status_code=400, detail="语音识别语言参数不受支持")
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="上传音频为空")
    if len(raw) > 25 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="音频文件超过25MB，请先压缩或截取")
    await file.seek(0)
    response = await proxy_upload("asr", file, {"language": language}, timeout=240.0)
    if "json" not in (response.media_type or "").lower():
        raise HTTPException(status_code=502, detail="语音识别供应商未返回JSON转写结果")
    try:
        result = json.loads(response.body)
    except ValueError as exc:
        raise HTTPException(status_code=502, detail="语音识别供应商返回的JSON无效") from exc
    nested_result = result.get("result") if isinstance(result, dict) else None
    transcript = (result.get("text") or result.get("transcription") or
                  (nested_result.get("text") if isinstance(nested_result, dict) else None))
    if not isinstance(transcript, str) or not transcript.strip():
        raise HTTPException(status_code=502, detail="语音识别供应商未返回有效转写文字")
    return {"success": True, "text": transcript.strip(), "language": language,
            "provider_response": result}


@app.post("/v1/music/generate")
async def music_generate(payload: dict):
    return await proxy_music_audio(payload)


@app.post("/v1/video/generate")
async def video_generate(image: UploadFile = File(...), prompt: str = Form(""), orientation: str = Form("portrait")):
    if orientation not in {"portrait", "landscape"}:
        raise HTTPException(status_code=400, detail="视频方向只支持 portrait 或 landscape")
    if (image.content_type or "").lower() not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=415, detail="图生视频只接受 JPG、PNG 或 WebP 图片")
    clean_prompt = prompt.strip()
    if len(clean_prompt) < 8 or len(clean_prompt) > 2000:
        raise HTTPException(status_code=400, detail="动态镜头提示词长度必须为8到2000个字符")
    image_bytes = await image.read()
    if not image_bytes or len(image_bytes) > 20 * 1024 * 1024:
        raise HTTPException(status_code=413 if image_bytes else 400, detail="图片为空或超过20MB，请先压缩")
    await image.seek(0)
    response = await proxy_upload("image_to_video", image, {"prompt": clean_prompt, "orientation": orientation}, timeout=600.0)
    content_type = (response.media_type or "").lower()
    if "json" in content_type:
        try:
            data = json.loads(response.body)
        except ValueError:
            raise HTTPException(status_code=502, detail="图生视频供应商返回的任务JSON无效")
        nested = data.get("data") if isinstance(data.get("data"), dict) else {}
        job_id = data.get("job_id") or data.get("id") or data.get("task_id") or nested.get("job_id") or nested.get("task_id") or nested.get("id") or response.headers.get("x-job-id")
        job_id = str(job_id or "").strip()
        if not job_id or len(job_id) > 160 or not all(ch.isascii() and (ch.isalnum() or ch in "-_.") for ch in job_id):
            raise HTTPException(status_code=502, detail="图生视频供应商没有返回有效任务编号")
        state = data.get("status") or data.get("state") or nested.get("status") or nested.get("state") or "queued"
        return {"success": True, "job_id": job_id, "status": str(state).lower()}
    if "video/mp4" not in content_type:
        raise HTTPException(status_code=502, detail="图生视频供应商既未返回MP4，也未返回任务编号")
    video_bytes = response.body
    if len(video_bytes) < 1024 or len(video_bytes) > 250 * 1024 * 1024 or len(video_bytes) < 12 or video_bytes[4:8] != b"ftyp":
        raise HTTPException(status_code=502, detail="图生视频供应商返回的 MP4 文件无效或大小异常")
    return response


@app.get("/v1/video/jobs/{job_id}")
async def video_job_status(job_id: str):
    if not job_id or len(job_id) > 160 or not all(ch.isalnum() or ch in "-_." for ch in job_id):
        raise HTTPException(status_code=400, detail="视频任务编号无效")
    base, key, model, path = __import__("provider_gateway").slot_config("image_to_video")
    consume_provider_call("image_to_video_status")
    status_path = os.getenv("SN_VIDEO_STATUS_PATH", "/v1/video/jobs/{job_id}").replace("{job_id}", job_id)
    if not status_path.startswith("/") or "://" in status_path:
        raise HTTPException(status_code=500, detail="视频任务状态路径配置无效")
    try:
        async with httpx.AsyncClient(timeout=45.0, follow_redirects=False) as client:
            upstream = await client.get(base + status_path, headers={"Authorization": "Bearer " + key, "Accept": "application/json"})
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="视频任务状态查询失败：" + type(exc).__name__) from exc
    if upstream.status_code >= 400:
        raise HTTPException(status_code=upstream.status_code, detail="上游视频任务查询失败：" + upstream.text[:800])
    try:
        data = upstream.json()
    except ValueError:
        raise HTTPException(status_code=502, detail="视频任务状态JSON无效")
    nested = data.get("data") if isinstance(data.get("data"), dict) else {}
    state = data.get("status") or data.get("state") or data.get("task_status") or nested.get("status") or nested.get("state") or nested.get("task_status") or "processing"
    return {"success": True, "job_id": job_id, "status": str(state).lower(), "provider_response": data}




@app.get("/v1/video/jobs/{job_id}/result")
async def video_job_result(job_id: str):
    if not job_id or len(job_id) > 160 or not all(ch.isalnum() or ch in "-_." for ch in job_id):
        raise HTTPException(status_code=400, detail="视频任务编号无效")
    base, key, model, path = __import__("provider_gateway").slot_config("image_to_video")
    consume_provider_call("image_to_video_result")
    result_path = os.getenv("SN_VIDEO_RESULT_PATH", "/v1/video/jobs/{job_id}/result").replace("{job_id}", job_id)
    if not result_path.startswith("/") or "://" in result_path:
        raise HTTPException(status_code=500, detail="视频结果路径配置无效")
    try:
        async with httpx.AsyncClient(timeout=240.0, follow_redirects=False) as client:
            upstream = await client.get(base + result_path, headers={"Authorization": "Bearer " + key, "Accept": "video/mp4"})
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="视频结果下载失败：" + type(exc).__name__) from exc
    if upstream.status_code >= 400:
        raise HTTPException(status_code=upstream.status_code, detail="上游视频结果尚未就绪或下载失败：" + upstream.text[:800])
    if "video/mp4" not in upstream.headers.get("content-type", "").lower():
        raise HTTPException(status_code=502, detail="上游视频结果不是 MP4")
    video_bytes = upstream.content
    if len(video_bytes) < 1024 or len(video_bytes) > 250 * 1024 * 1024 or len(video_bytes) < 12 or video_bytes[4:8] != b"ftyp":
        raise HTTPException(status_code=502, detail="上游视频结果 MP4 文件无效或大小异常")
    return Response(content=video_bytes, media_type="video/mp4", headers={"Cache-Control": "no-store"})


@app.get("/v1/voices")
def list_voices():
    """Return only voices exposed by the currently selected, ready engine."""
    status = health()
    if not status.get("ready") and status.get("status") != "configured_unverified":
        return {"voices": [], "ready": False, "error": status.get("error")}
    # Keep declared voice IDs discoverable so an explicitly enabled provider
    # can be smoke-tested, but never label an unverified upstream as ready.
    return {"voices": status.get("voice_catalog", []), "ready": status.get("ready") is True,
            "engine": status.get("engine"), "status": status.get("status"),
            "error": status.get("error")}


def _check_rate_limit(request: Request):
    forwarded = request.headers.get("x-forwarded-for", "")
    client_ip = (forwarded.split(",")[0].strip() if forwarded else "") or (request.client.host if request.client else "unknown")
    now = time.monotonic()
    bucket = _requests[client_ip]
    while bucket and now - bucket[0] >= 60:
        bucket.popleft()
    if len(bucket) >= RATE_LIMIT_PER_MINUTE:
        raise HTTPException(status_code=429, detail="请求过于频繁，请稍后再试")
    bucket.append(now)


async def _synthesize_edge_wav(text: str, voice_id: str) -> bytes:
    if edge_tts is None:
        raise RuntimeError("edge-tts 依赖未安装")

    # Edge's upstream websocket can occasionally return 502. Retry transient
    # failures with a fresh Communicate instance, but never return partial audio.
    last_error = None
    mp3_audio = b""
    for attempt in range(7):
        try:
            communicator = edge_tts.Communicate(text, EDGE_VOICES[voice_id]["voice"])
            chunks = []
            async for chunk in communicator.stream():
                if chunk.get("type") == "audio" and chunk.get("data"):
                    chunks.append(chunk["data"])
            mp3_audio = b"".join(chunks)
            if len(mp3_audio) < 1024:
                raise ValueError("在线语音服务未返回有效音频")
            break
        except Exception as exc:
            last_error = exc
            if attempt == 6:
                raise RuntimeError("在线中文语音连续请求失败（已重试7次）：" + type(exc).__name__) from exc
            # Serialize upstream sessions and use a longer backoff after HTTP 502/429.
            # This reduces repeated websocket pressure when the provider is throttling.
            await asyncio.sleep((2, 4, 8, 12, 20, 25)[attempt])

    converted = subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "mp3", "-i", "pipe:0",
         "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "wav", "pipe:1"],
        input=mp3_audio, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        timeout=120, check=False
    )
    if converted.returncode != 0 or len(converted.stdout) < 1024:
        detail = converted.stderr.decode("utf-8", errors="replace")[-500:]
        raise RuntimeError("MP3 转 WAV 失败：" + detail)

    waveform, sample_rate = sf.read(io.BytesIO(converted.stdout), dtype="float32", always_2d=True)
    if (waveform.shape[0] < sample_rate // 4 or not np.isfinite(waveform).all()
            or float(np.max(np.abs(waveform))) <= 1e-6):
        raise ValueError("在线语音服务返回了空音频或静音")

    # ffmpeg writing WAV to stdout cannot seek back to update RIFF sizes and
    # may leave 0xFFFFFFFF in the header (appearing as many hours of audio).
    # Re-encode with soundfile so the WAV header contains the real frame count.
    buffer = io.BytesIO()
    sf.write(buffer, waveform, sample_rate, format="WAV", subtype="PCM_16")
    wav_audio = buffer.getvalue()
    with sf.SoundFile(io.BytesIO(wav_audio)) as wav_file:
        duration = wav_file.frames / wav_file.samplerate
        if duration < 0.25 or duration > 90:
            raise ValueError(f"配音时长异常：{duration:.2f} 秒")
    return wav_audio


@app.post("/v1/tts")
def synthesize(payload: TTSRequest, request: Request):
    _check_rate_limit(request)
    text = payload.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="配音文案不能为空")
    if _remote_provider_calls_enabled() and all(os.getenv(name, "").strip() for name in ("SN_TTS_PROVIDER", "SN_TTS_BASE_URL", "SN_TTS_API_KEY", "SN_TTS_MODEL")):
        try:
            voice_map = json.loads(os.getenv("SN_TTS_VOICE_MAP", "{}"))
        except ValueError:
            raise HTTPException(status_code=500, detail="SN_TTS_VOICE_MAP 不是有效JSON")
        provider_voice = voice_map.get(payload.voice, payload.voice) if isinstance(voice_map, dict) else payload.voice
        return proxy_json_sync("tts", {
            "input": text, "voice": provider_voice, "response_format": "wav",
            "speed": 1.0
        }, timeout=240.0)
    if TTS_ENGINE == "edge":
        if payload.voice not in EDGE_VOICES:
            raise HTTPException(status_code=400, detail="不支持的中文音色")
        if not _edge_request_slots.acquire(timeout=15):
            raise HTTPException(status_code=503, detail="当前配音任务较多，请稍后重试")
        try:
            audio = asyncio.run(_synthesize_edge_wav(text, payload.voice))
            with sf.SoundFile(io.BytesIO(audio)) as audio_file:
                sample_rate = audio_file.samplerate
            return Response(content=audio, media_type="audio/wav",
                            headers={"Content-Disposition": 'inline; filename="xiaozhi-narration.wav"',
                                     "Cache-Control": "no-store",
                                     "X-Xiaozhi-TTS-Sample-Rate": str(sample_rate)})
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"在线中文配音暂不可用：{type(exc).__name__}: {exc}") from exc
        finally:
            _edge_request_slots.release()
    if TTS_ENGINE == "kokoro":
        if payload.voice not in KOKORO_VOICES:
            raise HTTPException(status_code=400, detail="不支持的中文音色")
        ready, error = _kokoro_status()
        if not ready:
            raise HTTPException(status_code=503, detail=error or "Kokoro 配音模型尚未就绪")
        try:
            with _inference_lock:
                response = httpx.post(
                    YOVOICE_API_URL + "/v1/generate",
                    headers={**_yovoice_headers(), "Content-Type": "application/json"},
                    json={"text": text, "modelId": KOKORO_MODEL_ID,
                          "voiceId": KOKORO_VOICES[payload.voice]["speaker"]},
                    timeout=300.0,
                )
            if response.status_code != 200:
                detail = "Kokoro 语音生成失败（HTTP " + str(response.status_code) + "）"
                try:
                    detail = response.json().get("error", {}).get("code") or detail
                except Exception:
                    pass
                raise HTTPException(status_code=503 if response.status_code == 409 else response.status_code,
                                    detail=detail)
            audio = response.content
            if len(audio) < 1024 or "wav" not in response.headers.get("content-type", "audio/wav").lower():
                raise ValueError("Kokoro 服务未返回有效 WAV 音频")
            waveform, sample_rate = sf.read(io.BytesIO(audio), dtype="float32", always_2d=True)
            if waveform.shape[0] < sample_rate // 4 or not np.isfinite(waveform).all():
                raise ValueError("Kokoro 返回的音频为空或包含无效数值")
            if float(np.max(np.abs(waveform))) <= 1e-6:
                raise ValueError("Kokoro 返回了静音音频")
            return Response(content=audio, media_type="audio/wav",
                            headers={"Content-Disposition": 'inline; filename="xiaozhi-narration.wav"',
                                     "Cache-Control": "no-store",
                                     "X-Xiaozhi-TTS-Sample-Rate": str(sample_rate)})
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Kokoro 配音生成失败：{type(exc).__name__}: {exc}") from exc

    hojo_voice = {"xiaozhi_zh_f_warm": "hojo_zh_f_01",
                  "xiaozhi_zh_f_clear": "hojo_zh_f_02"}.get(payload.voice, payload.voice)
    if hojo_voice not in HOJO_VOICES:
        raise HTTPException(status_code=400, detail="当前 Hojo 测试引擎只支持两种中文女声")
    if _model is None:
        raise HTTPException(status_code=503, detail=_model_error or "配音模型尚未就绪")
    try:
        with _inference_lock:
            waveform = np.asarray(_model.generate(text, voice=hojo_voice), dtype=np.float32)
        if waveform.ndim != 1 or waveform.size < SAMPLE_RATE // 4:
            raise ValueError("模型返回的音频为空或格式不正确")
        if not np.isfinite(waveform).all():
            raise ValueError("模型返回的音频包含无效数值")
        peak = float(np.max(np.abs(waveform)))
        if peak <= 1e-6:
            raise ValueError("模型返回了静音音频")
        if peak > 0.95:
            waveform = waveform * (0.95 / peak)
        buffer = io.BytesIO()
        sf.write(buffer, waveform, SAMPLE_RATE, format="WAV", subtype="PCM_16")
        audio = buffer.getvalue()
        if len(audio) < 1024:
            raise ValueError("生成的 WAV 文件过小")
        return Response(content=audio, media_type="audio/wav",
                        headers={"Content-Disposition": 'inline; filename="xiaozhi-narration.wav"',
                                 "Cache-Control": "no-store",
                                 "X-Xiaozhi-TTS-Sample-Rate": str(SAMPLE_RATE)})
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"配音生成失败：{type(exc).__name__}: {exc}") from exc
