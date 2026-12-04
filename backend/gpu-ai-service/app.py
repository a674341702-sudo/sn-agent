import asyncio
import base64
import json
import os
import subprocess
import tempfile
import threading
from pathlib import Path
from datetime import date
from urllib.parse import urlparse

import httpx
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

APP_VERSION = "0.1.0"
MAX_MEDIA_FILES = 12
MAX_IMAGE_BYTES = 40 * 1024 * 1024
MAX_TOTAL_BYTES = 120 * 1024 * 1024
MAX_REFERENCE_FRAMES = 5
MAX_REFERENCE_FRAME_BYTES = 1024 * 1024
MAX_I2V_IMAGE_BYTES = 20 * 1024 * 1024
_wan_job_lock = threading.Lock()

app = FastAPI(title="SN Free-first AI Service", version=APP_VERSION)
origins = [item.strip() for item in os.getenv("CORS_ALLOWED_ORIGINS", "").split(",") if item.strip()]
if origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["content-type"],
    )

_quota_lock = threading.Lock()
_quota_date = date.today()
_quota_calls = 0
_pai_quota_calls = 0


def model_settings():
    # PAI Token is a metered remote provider. It is intentionally unavailable
    # unless BOTH explicit paid-call switches are enabled on the server.
    if os.getenv("PAI_TOKEN_ENABLED", "false").lower() == "true":
        paid_opt_in = os.getenv("PAI_TOKEN_ALLOW_PAID_CALLS", "false").lower() == "true"
        try:
            daily_limit = max(0, int(os.getenv("PAI_TOKEN_MAX_DAILY_CALLS", "0")))
        except ValueError as exc:
            raise HTTPException(status_code=503, detail="PAI_TOKEN_MAX_DAILY_CALLS 必须是非负整数") from exc
        if not paid_opt_in or daily_limit < 1:
            return None
        base_url = os.getenv(
            "PAI_TOKEN_BASE_URL",
            "https://cn-beijing.pai-token.aliyuncs.com/v1",
        ).strip().rstrip("/")
        parsed = urlparse(base_url)
        if (
            parsed.scheme != "https"
            or parsed.hostname != "cn-beijing.pai-token.aliyuncs.com"
            or parsed.path.rstrip("/") != "/v1"
            or parsed.username or parsed.password or parsed.port
            or parsed.query or parsed.fragment
        ):
            raise HTTPException(
                status_code=503,
                detail="PAI_TOKEN_BASE_URL 必须使用阿里云华北2（北京）官方 HTTPS /v1 地址",
            )
        api_key = os.getenv("PAI_TOKEN_API_KEY", "").strip()
        if not api_key:
            raise HTTPException(status_code=503, detail="PAI_TOKEN_API_KEY 尚未配置；请只在后端环境变量中设置")
        return {
            "provider": "pai-token",
            "base_url": base_url,
            "model": os.getenv("PAI_TOKEN_MODEL", "qwen3.7-flash").strip() or "qwen3.7-flash",
            "api_key": api_key,
        }

    base_url = os.getenv("MODEL_BASE_URL", "").strip().rstrip("/")
    if not base_url:
        return None
    parsed = urlparse(base_url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise HTTPException(status_code=503, detail="MODEL_BASE_URL 配置无效")
    local_hosts = {"localhost", "127.0.0.1", "::1"}
    remote_allowed = os.getenv("ALLOW_REMOTE_MODEL_ENDPOINT", "false").lower() == "true"
    if parsed.hostname not in local_hosts and not remote_allowed:
        raise HTTPException(status_code=503, detail="默认仅允许本机模型端点；远程端点必须显式设置 ALLOW_REMOTE_MODEL_ENDPOINT=true")
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise HTTPException(status_code=503, detail="模型服务地址不能包含账号、密码、查询参数或片段")
    return {
        "provider": "local",
        "base_url": base_url,
        "model": os.getenv("MODEL_NAME", "Qwen2.5-VL-3B-Instruct"),
        "api_key": os.getenv("MODEL_API_KEY", "").strip(),
    }


def wan_i2v_settings():
    """Return local Wan settings only when explicitly enabled and weights are present."""
    if os.getenv("WAN_I2V_ENABLED", "false").lower() != "true":
        return None
    repo_dir = Path(os.getenv("WAN_REPO_DIR", "")).expanduser()
    checkpoint_dir = Path(os.getenv("WAN_CHECKPOINT_DIR", "")).expanduser()
    if not repo_dir.is_dir() or not (repo_dir / "generate.py").is_file():
        raise HTTPException(status_code=503, detail="Wan 2.2 代码目录未配置或缺少 generate.py")
    if not checkpoint_dir.is_dir() or not any(checkpoint_dir.iterdir()):
        raise HTTPException(status_code=503, detail="Wan 2.2 TI2V-5B 模型权重目录未配置")
    return {"repo_dir": str(repo_dir.resolve()), "checkpoint_dir": str(checkpoint_dir.resolve())}


def check_wan_gpu():
    try:
        import torch
    except ImportError as exc:
        raise HTTPException(status_code=503, detail="当前环境未安装 PyTorch/CUDA，Wan 图片转视频不可用") from exc
    if not torch.cuda.is_available():
        raise HTTPException(status_code=503, detail="未检测到可用 CUDA GPU，Wan 图片转视频不可用")
    memory_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
    minimum_gb = float(os.getenv("WAN_MIN_VRAM_GB", "23"))
    if memory_gb < minimum_gb:
        raise HTTPException(status_code=503, detail=f"当前 GPU 显存约 {memory_gb:.1f}GB，低于 Wan 2.2 5B 配置要求")
    return memory_gb

def wan_i2v_readiness():
    """Report true inference readiness, not just the presence of a config flag."""
    try:
        settings = wan_i2v_settings()
        if not settings:
            return {"available": False, "reason": "Wan 2.2 尚未启用", "vram_gb": None}
        memory_gb = check_wan_gpu()
        return {"available": True, "reason": None, "vram_gb": round(memory_gb, 1)}
    except HTTPException as exc:
        detail = exc.detail
        if isinstance(detail, dict):
            detail = detail.get("message") or detail.get("code") or "Wan 2.2 尚未就绪"
        return {"available": False, "reason": str(detail), "vram_gb": None}


async def run_wan_i2v(image_bytes, content_type, prompt, orientation):
    settings = wan_i2v_settings()
    if not settings:
        raise HTTPException(
            status_code=503,
            detail={"code": "i2v_not_configured", "message": "Wan 2.2 本地图片转视频尚未启用；不会调用收费云服务"},
        )
    check_wan_gpu()
    if not _wan_job_lock.acquire(blocking=False):
        raise HTTPException(status_code=429, detail="当前已有视频生成任务，请等待完成后再试")
    try:
        with tempfile.TemporaryDirectory(prefix="sn-wan-i2v-") as temp_dir:
            root = Path(temp_dir)
            suffix = ".png" if content_type == "image/png" else ".webp" if content_type == "image/webp" else ".jpg"
            input_path = root / ("input" + suffix)
            output_path = root / "generated.mp4"
            input_path.write_bytes(image_bytes)
            size = "704*1280" if orientation == "portrait" else "1280*704"
            command = [
                os.getenv("PYTHON_EXECUTABLE", "python"),
                str(Path(settings["repo_dir"]) / "generate.py"),
                "--task", "ti2v-5B",
                "--size", size,
                "--frame_num", "121",
                "--ckpt_dir", settings["checkpoint_dir"],
                "--offload_model", "True",
                "--convert_model_dtype",
                "--t5_cpu",
                "--image", str(input_path),
                "--prompt", prompt,
                "--save_file", str(output_path),
            ]
            child_env = os.environ.copy()
            child_env["PYTORCH_CUDA_ALLOC_CONF"] = "expandable_segments:True"
            try:
                result = await asyncio.to_thread(
                    subprocess.run,
                    command,
                    cwd=settings["repo_dir"],
                    capture_output=True,
                    text=True,
                    timeout=int(os.getenv("WAN_GENERATION_TIMEOUT_SECONDS", "1200")),
                    check=False,
                    env=child_env,
                )
            except subprocess.TimeoutExpired as exc:
                raise HTTPException(status_code=504, detail="Wan 2.2 生成超时；请降低并发或稍后重试") from exc
            if result.returncode != 0:
                detail = (result.stderr or result.stdout or "Wan 2.2 推理失败")[-1800:]
                raise HTTPException(status_code=502, detail="Wan 2.2 推理失败：" + detail)
            if not output_path.is_file() or output_path.stat().st_size < 1024:
                raise HTTPException(status_code=502, detail="Wan 2.2 没有生成有效 MP4 文件")
            video_bytes = output_path.read_bytes()
            return Response(
                content=video_bytes,
                media_type="video/mp4",
                headers={
                    "Content-Disposition": 'attachment; filename="sn-ai-shot.mp4"',
                    "Cache-Control": "no-store",
                    "X-SN-Video-Engine": "wan2.2-ti2v-5b",
                },
            )
    finally:
        _wan_job_lock.release()


def consume_model_call(provider="local"):
    global _quota_date, _quota_calls, _pai_quota_calls
    today = date.today()
    with _quota_lock:
        if _quota_date != today:
            _quota_date = today
            _quota_calls = 0
            _pai_quota_calls = 0
        if provider == "pai-token":
            try:
                limit = max(0, int(os.getenv("PAI_TOKEN_MAX_DAILY_CALLS", "0")))
            except ValueError as exc:
                raise HTTPException(status_code=503, detail="PAI_TOKEN_MAX_DAILY_CALLS 必须是非负整数") from exc
            if os.getenv("PAI_TOKEN_ALLOW_PAID_CALLS", "false").lower() != "true" or limit < 1:
                raise HTTPException(
                    status_code=403,
                    detail={"code": "paid_model_calls_disabled", "message": "PAI Token 是按量计费服务；付费调用开关或每日调用上限未明确启用，当前不会发送请求"},
                )
            if _pai_quota_calls >= limit:
                raise HTTPException(
                    status_code=429,
                    detail={"code": "pai_daily_call_limit", "message": "已达到管理员设置的 PAI Token 每日调用次数上限"},
                )
            _pai_quota_calls += 1
            return
        limit = max(1, int(os.getenv("MAX_DAILY_MODEL_CALLS", "30")))
        if _quota_calls >= limit:
            raise HTTPException(
                status_code=429,
                detail={"code": "local_quota_exceeded", "message": "今日本地模型调用上限已用完"},
            )
        _quota_calls += 1


async def call_model(messages, max_tokens=1400):
    settings = model_settings()
    if not settings:
        raise HTTPException(
            status_code=503,
            detail={"code": "model_not_configured", "message": "模型未配置或远程付费调用未明确启用；PAI Token 默认关闭，不会自动产生调用费用"},
        )
    consume_model_call(settings.get("provider", "local"))
    headers = {"Accept": "application/json"}
    if settings["api_key"]:
        headers["Authorization"] = "Bearer " + settings["api_key"]
    payload = {
        "model": settings["model"],
        "messages": messages,
        "temperature": 0.35,
        "max_tokens": max_tokens,
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(90.0, connect=8.0)) as client:
            response = await client.post(settings["base_url"] + "/chat/completions", headers=headers, json=payload)
            response.raise_for_status()
            result = response.json()
    except httpx.TimeoutException as exc:
        raise HTTPException(status_code=504, detail="本机模型推理超时，请减少素材或稍后重试") from exc
    except httpx.HTTPStatusError as exc:
        raise HTTPException(status_code=502, detail="本机模型服务返回 HTTP " + str(exc.response.status_code)) from exc
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(status_code=502, detail="无法连接本机模型服务") from exc
    try:
        content = result["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as exc:
        raise HTTPException(status_code=502, detail="模型响应结构不正确") from exc
    if isinstance(content, list):
        content = "".join(part.get("text", "") for part in content if isinstance(part, dict))
    if not isinstance(content, str) or not content.strip():
        raise HTTPException(status_code=502, detail="模型没有返回有效内容")
    return content.strip()


def parse_model_json(content):
    text = content.strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[-1]
        if text.endswith("```"):
            text = text[:-3]
        text = text.strip()
    try:
        value = json.loads(text)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=502, detail="模型没有按 JSON 格式返回结果") from exc
    if not isinstance(value, dict):
        raise HTTPException(status_code=502, detail="模型 JSON 结果必须是对象")
    return value


def image_data_url(content, content_type):
    mime = content_type if content_type.startswith("image/") else "image/jpeg"
    return "data:" + mime + ";base64," + base64.b64encode(content).decode("ascii")


def extract_video_keyframes(video_bytes):
    """Extract up to three small frames in a temporary directory; never persist uploads."""
    with tempfile.TemporaryDirectory(prefix="sn-video-") as temp_dir:
        root = Path(temp_dir)
        source = root / "source-video"
        source.write_bytes(video_bytes)
        try:
            probe = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration",
                 "-of", "default=noprint_wrappers=1:nokey=1", str(source)],
                capture_output=True, text=True, timeout=8, check=True,
            )
            duration = float(probe.stdout.strip())
        except FileNotFoundError as exc:
            raise HTTPException(status_code=503, detail="视频分析组件尚未安装 ffmpeg/ffprobe") from exc
        except (subprocess.SubprocessError, ValueError) as exc:
            raise HTTPException(status_code=422, detail="无法读取视频时长或视频编码不受支持") from exc
        if duration <= 0 or duration > 600:
            raise HTTPException(status_code=422, detail="视频时长必须大于0且不超过10分钟")
        frames = []
        for index, ratio in enumerate((0.15, 0.5, 0.85)):
            timestamp = min(max(0.0, duration - 0.08), duration * ratio)
            output = root / ("frame-" + str(index) + ".jpg")
            try:
                subprocess.run(
                    ["ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", str(timestamp),
                     "-i", str(source), "-frames:v", "1", "-vf", "scale='min(640,iw)':-2",
                     "-q:v", "6", "-y", str(output)],
                    capture_output=True, timeout=10, check=True,
                )
            except (FileNotFoundError, subprocess.SubprocessError) as exc:
                raise HTTPException(status_code=422, detail="提取视频关键帧失败，请尝试 MP4（H.264）格式") from exc
            if not output.exists() or output.stat().st_size < 256:
                continue
            frames.append({"timestamp": timestamp, "data": output.read_bytes()})
        if not frames:
            raise HTTPException(status_code=422, detail="视频没有可读取的画面")
        return duration, frames


async def analyze_video_asset(video_bytes):
    duration, frames = extract_video_keyframes(video_bytes)
    content = [{"type": "text", "text":
        "你正在分析商家上传的视频素材。根据按时间顺序给出的关键帧，输出严格 JSON："
        "scene（整体场景）、role（适合宣传片的镜头角色）、subject（主体）、description（只写可见事实）、"
        "ocr_text（能确认的画面文字）、motion_hint（仅能从关键帧推断时写可能的运镜，否则写静态/未知）、"
        "focus_x、focus_y（主体中心归一化坐标0到1，左上为0,0；若无法判断填0.5,0.5）、confidence（0到1）。不得编造画面外信息。视频时长：" + str(round(duration, 2)) + "秒。"
    }]
    for frame in frames:
        content.append({"type": "text", "text": "视频时间点：" + str(round(frame["timestamp"], 2)) + "秒"})
        content.append({"type": "image_url", "image_url": {"url": image_data_url(frame["data"], "image/jpeg")}})
    raw = await call_model([
        {"role": "system", "content": "你是谨慎的商家视频理解助手。只描述抽样关键帧能支持的结论，不把少量帧误称为完整视频理解。"},
        {"role": "user", "content": content},
    ], max_tokens=650)
    return parse_model_json(raw), duration, len(frames)


class ProductionRequest(BaseModel):
    brief: dict = Field(default_factory=dict)
    assets: list[dict] = Field(min_length=1, max_length=MAX_MEDIA_FILES)
    visual_analysis: list[dict] = Field(default_factory=list)
    target_seconds: int = Field(default=30, ge=10, le=60)


@app.get("/health")
async def health():
    settings = model_settings()
    configured = settings is not None
    provider = settings.get("provider") if settings else None
    billing_mode = "pai_token_metered_opt_in" if provider == "pai-token" else "local_model_only"
    if os.getenv("PAI_TOKEN_ENABLED", "false").lower() == "true" and provider != "pai-token":
        billing_mode = "pai_token_disabled"
    return {
        "success": True,
        "service": "sn-free-first-ai-service",
        "status": "ready" if configured else "model_not_configured",
        "model_configured": configured,
        "model_provider": provider,
        "model_name": settings.get("model") if settings else None,
        "billing_mode": billing_mode,
        "paid_remote_calls_enabled": provider == "pai-token",
    }


@app.get("/v1/capabilities")
async def capabilities():
    settings = model_settings()
    configured = settings is not None
    provider = settings.get("provider") if settings else None
    billing_mode = "pai_token_metered_opt_in" if provider == "pai-token" else "local_model_only"
    if os.getenv("PAI_TOKEN_ENABLED", "false").lower() == "true" and provider != "pai-token":
        billing_mode = "pai_token_disabled"
    wan_status = wan_i2v_readiness()
    wan_enabled = wan_status["available"]
    return {
        "success": True,
        "director": configured,
        "media_analysis": configured,
        "video_analysis": configured,
        "image_to_video": wan_enabled,
        "image_to_video_engine": "wan2.2-ti2v-5b" if wan_enabled else None,
        "image_to_video_reason": wan_status["reason"],
        "image_to_video_vram_gb": wan_status["vram_gb"],
        "music_generation": False,
        "provider_slots": {
            "director_llm": provider_status(configured, provider, settings.get("model") if settings else None, "模型未配置"),
            "media_vision": provider_status(configured, provider, settings.get("model") if settings else None, "视觉模型未配置"),
            "video_vision": provider_status(configured, provider, settings.get("model") if settings else None, "视频视觉模型未配置"),
            "image_to_video": provider_status(wan_enabled, "wan2.2-ti2v-5b" if wan_enabled else None, "TI2V-5B" if wan_enabled else None, wan_status["reason"]),
            "tts": provider_status(False, reason="TTS 适配器尚未接入"),
            "music": provider_status(False, reason="商用授权配乐供应商尚未接入"),
            "image_generation": provider_status(False, reason="图片生成适配器尚未接入"),
            "asr": provider_status(False, reason="ASR 适配器尚未接入"),
            "image_upscale": provider_status(False, reason="图片增强适配器尚未接入"),
        },
        "model_provider": provider,
        "model_name": settings.get("model") if settings else None,
        "billing_mode": billing_mode,
        "paid_remote_calls_enabled": provider == "pai-token",
        "remote_fallback": False,
    }




def safe_model_settings():
    """Return provider readiness without exposing credentials or breaking status endpoints."""
    try:
        return model_settings()
    except HTTPException:
        return None


def provider_status(configured, provider=None, model=None, reason=None):
    return {
        "configured": bool(configured),
        "available": bool(configured),
        "status": "configured" if configured else "not_configured",
        "provider": provider if configured else None,
        "model": model if configured else None,
        "reason": reason if not configured else None,
    }


@app.get("/v1/providers")
async def providers():
    settings = safe_model_settings()
    model_ready = settings is not None
    wan = wan_i2v_readiness()
    return {
        "success": True,
        "providers": {
            "director_llm": provider_status(model_ready, settings.get("provider") if settings else None, settings.get("model") if settings else None, "模型未配置或付费调用未明确启用"),
            "media_vision": provider_status(model_ready, settings.get("provider") if settings else None, settings.get("model") if settings else None, "视觉模型未配置"),
            "video_vision": provider_status(model_ready, settings.get("provider") if settings else None, settings.get("model") if settings else None, "视频视觉模型未配置"),
            "tts": provider_status(False, reason="当前统一网关尚未接入可验证的 TTS 适配器"),
            "music": provider_status(False, reason="当前没有已验证且明确商用授权的配乐供应商"),
            "image_to_video": provider_status(wan["available"], "wan2.2-ti2v-5b" if wan["available"] else None, "TI2V-5B" if wan["available"] else None, wan["reason"]),
            "image_generation": provider_status(False, reason="图片生成适配器尚未接入"),
            "asr": provider_status(False, reason="语音识别适配器尚未接入"),
            "image_upscale": provider_status(False, reason="图片增强适配器尚未接入"),
        },
        "billing": {
            "paid_remote_calls_enabled": bool(settings and settings.get("provider") == "pai-token"),
            "automatic_paid_fallback": False,
        },
    }


@app.get("/v1/voices")
async def voices():
    return {
        "success": True,
        "configured": False,
        "voices": [],
        "message": "统一网关尚未接入可验证的中文语音合成供应商；请使用已验证的本机/系统语音能力。",
    }


def capability_not_configured(code, message):
    raise HTTPException(status_code=501, detail={"code": code, "message": message})


@app.post("/v1/tts")
async def synthesize_speech_not_configured():
    capability_not_configured("tts_provider_not_configured", "统一网关尚未接入可验证的中文 TTS 适配器；不会伪造音频或自动调用收费服务。")


@app.get("/v1/video/jobs/{job_id}")
async def image_to_video_job_not_configured(job_id: str):
    capability_not_configured("video_job_not_supported", "当前图生视频引擎为同步 MP4 返回模式，不创建云端异步任务。")


@app.get("/v1/video/jobs/{job_id}/result")
async def image_to_video_result_not_configured(job_id: str):
    capability_not_configured("video_job_result_not_supported", "当前图生视频引擎为同步 MP4 返回模式，没有异步任务结果可下载。")


@app.post("/v1/images/generate")
async def image_generation_not_configured():
    capability_not_configured("image_generation_not_configured", "图片生成供应商尚未接入；为避免生成虚构商家素材，当前不提供此能力。")


@app.post("/v1/audio/transcriptions")
async def audio_transcription_not_configured():
    capability_not_configured("asr_not_configured", "语音识别供应商尚未接入。")


@app.post("/v1/images/upscale")
async def image_upscale_not_configured():
    capability_not_configured("image_upscale_not_configured", "图片增强供应商尚未接入。")


@app.post("/v1/director/generate")
@app.post("/v1/production/plan")
async def production_plan(request: ProductionRequest):
    brief = request.brief
    assets = request.assets
    prompt = (
        "你是中国本地商家的短视频导演。只使用用户提供的商家事实和素材分析，不得虚构价格、地址、服务或设施。"
        "请输出严格 JSON 对象，字段为 content:{narration:string,captions:string[]} 和 storyboard:数组。content.narration 必须等于所有 storyboard narration 按镜头顺序连接后的完整旁白。"
        "storyboard 必须每个上传素材恰好出现一次，asset_index 从0开始且不重复；每项包含 asset_index、role、caption、narration、tip、motion、shot_size、story_beat、transition_out、focus_x、focus_y、duration_seconds。shot_size 只能是 wide、medium、close_up、detail；story_beat 只能是 hook、setup、reveal、detail、proof、cta。每个镜头 narration 必须是一句与该镜头画面和 caption 对应的独立中文口播，不要把整段旁白重复到每个镜头；每段长度应适合该镜头 duration_seconds，正常语速下不要超时。所有镜头 narration 合起来应形成完整自然的宣传故事。motion 只能是 push_in、pull_out、pan_left_to_right、pan_right_to_left、tilt_up、tilt_down、cinematic_push_in、cinematic_pull_out、reveal_left_to_right、reveal_right_to_left、tilt_reveal_up、tilt_reveal_down 之一；transition_out 只能是 cut 或 crossfade。focus_x/focus_y是主体中心归一化坐标0到1，应优先沿用对应素材 visual_analysis 的焦点。"
        "镜头运动必须围绕主体构图：招牌保持文字在安全区域，菜品/商品以主体为中心缓慢推进，客房空间优先横向扫视并保留空间层次；不要让主体被推到画面边缘。相邻镜头景别有变化，运动方向尽量顺接。"
        "剪辑要有专业节奏：多数镜头使用干净利落的 cut；只有空间氛围、场景转换或需要柔和衔接时才使用短 crossfade，不能每张图都溶解。相邻镜头的运动方向尽量形成视觉呼应，避免连续重复同一种推拉。"
        "镜头顺序要形成短剧式微叙事：hook 用最有吸引力的真实画面提出悬念或利益点；setup 交代场景；reveal 展示核心空间/产品；detail 用特写强化质感；proof 只展示素材能证明的真实细节；cta 以简短明确的到店引导收束。每个镜头必须有独立叙事任务，不能只换一种说法重复介绍。shot_size 根据素材选择 wide/medium/close_up/detail；story_beat 根据全片故事进程选择 hook/setup/reveal/detail/proof/cta。"
        "只能根据 visual_analysis 决定场景角色，不确定时使用中性角色，不得编造照片里没有的内容。"
        "duration_seconds 按镜头重要性和叙事节奏分配，所有镜头时长之和应接近 target_seconds；开场抓眼球但不要过长，产品/服务特写给足展示时间，环境全景适当舒展，结尾引导简洁有力。duration_seconds 建议1.5到12秒。narration 用自然口语中文，长度适合目标时长；caption 短而清楚。"
    )
    user_data = {
        "brief": brief,
        "assets": assets,
        "visual_analysis": request.visual_analysis,
        "target_seconds": request.target_seconds,
        "required_asset_count": len(assets),
    }
    raw = await call_model([
        {"role": "system", "content": prompt},
        {"role": "user", "content": json.dumps(user_data, ensure_ascii=False)},
    ], max_tokens=2200)
    result = parse_model_json(raw)
    content = result.get("content")
    storyboard = result.get("storyboard")
    if not isinstance(content, dict) or not isinstance(content.get("narration"), str) or not isinstance(content.get("captions"), list):
        raise HTTPException(status_code=502, detail="导演模型没有返回完整旁白和字幕")
    if not isinstance(storyboard, list) or len(storyboard) != len(assets):
        raise HTTPException(status_code=502, detail="导演分镜数量与上传素材不一致")
    analysis_by_index = {item.get("asset_index"): item for item in request.visual_analysis if isinstance(item, dict) and isinstance(item.get("asset_index"), int)}
    normalized = []
    seen = set()
    for shot in storyboard:
        if not isinstance(shot, dict):
            raise HTTPException(status_code=502, detail="导演分镜格式不正确")
        index = shot.get("asset_index")
        if not isinstance(index, int) or index < 0 or index >= len(assets) or index in seen:
            raise HTTPException(status_code=502, detail="导演分镜素材编号重复或越界")
        seen.add(index)
        analysis = analysis_by_index.get(index, {})
        def focus_coordinate(value, fallback):
            try:
                number = float(value)
                return max(0.0, min(1.0, number))
            except (TypeError, ValueError):
                return fallback
        narration_line = str(shot.get("narration", "")).strip()
        if not narration_line:
            raise HTTPException(status_code=502, detail="导演分镜缺少逐镜头中文口播，已阻止生成错位配音")
        if len(narration_line) > 600:
            raise HTTPException(status_code=502, detail="单个镜头口播超过600字，已阻止生成超长配音")
        caption_line = str(shot.get("caption", "")).strip()[:120]
        if not caption_line:
            raise HTTPException(status_code=502, detail="导演分镜缺少对应字幕，已阻止生成不完整方案")
        normalized.append({
            "asset_index": index,
            "role": str(shot.get("role", "门店展示"))[:80],
            "shot_size": shot.get("shot_size") if shot.get("shot_size") in {"wide", "medium", "close_up", "detail"} else "medium",
            "story_beat": shot.get("story_beat") if shot.get("story_beat") in {"hook", "setup", "reveal", "detail", "proof", "cta"} else "setup",
            "caption": caption_line,
            "narration": narration_line,
            "tip": str(shot.get("tip", ""))[:180],
            "motion": shot.get("motion") if shot.get("motion") in {"push_in", "pull_out", "pan_left_to_right", "pan_right_to_left", "tilt_up", "tilt_down", "cinematic_push_in", "cinematic_pull_out", "reveal_left_to_right", "reveal_right_to_left", "tilt_reveal_up", "tilt_reveal_down"} else "",
            "transition_out": shot.get("transition_out") if shot.get("transition_out") in {"cut", "crossfade"} else "cut",
            "focus_x": focus_coordinate(shot.get("focus_x"), focus_coordinate(analysis.get("focus_x"), 0.5)),
            "focus_y": focus_coordinate(shot.get("focus_y"), focus_coordinate(analysis.get("focus_y"), 0.5)),
            "duration_seconds": max(1.5, min(12.0, float(shot.get("duration_seconds")))) if isinstance(shot.get("duration_seconds"), (int, float)) and float(shot.get("duration_seconds")) > 0 else None,
        })
    if len(seen) != len(assets):
        raise HTTPException(status_code=502, detail="导演分镜没有覆盖全部素材")
    # The shot-level narration is the source of truth. Rebuild the full script
    # from the exact ordered lines so the frontend can safely generate one voice
    # segment per shot without falling back to a mismatched full-length voice.
    ordered_narration = "".join(shot["narration"] for shot in normalized)
    if not ordered_narration or len(ordered_narration) > 1200:
        raise HTTPException(status_code=502, detail="导演逐镜头口播为空或总长度超过1200字")
    ordered_captions = [shot["caption"][:80] for shot in normalized]
    return {
        "success": True,
        "content": {"narration": ordered_narration, "captions": ordered_captions},
        "storyboard": normalized,
    }


@app.post("/v1/media/vision")
@app.post("/v1/media/analyze")
async def analyze_media(files: list[UploadFile] = File(...)):
    if not files or len(files) > MAX_MEDIA_FILES:
        raise HTTPException(status_code=400, detail="一次最多分析12个素材")
    total = 0
    output = []
    for index, upload in enumerate(files):
        data = await upload.read(MAX_IMAGE_BYTES + 1)
        if not data or len(data) > MAX_IMAGE_BYTES:
            raise HTTPException(status_code=413, detail="单个素材为空或超过40MB")
        total += len(data)
        if total > MAX_TOTAL_BYTES:
            raise HTTPException(status_code=413, detail="本次素材总大小超过120MB")
        content_type = upload.content_type or ""
        if content_type.startswith("video/") or upload.filename.lower().endswith((".mp4", ".mov", ".webm", ".m4v")):
            item, video_duration, frame_count = await analyze_video_asset(data)
            confidence = item.get("confidence")
            try:
                confidence = max(0.0, min(1.0, float(confidence)))
            except (TypeError, ValueError):
                confidence = None
            output.append({
                "asset_index": index,
                "media_type": "video",
                "scene": str(item.get("scene", ""))[:80],
                "role": str(item.get("role", "视频镜头"))[:80],
                "subject": str(item.get("subject", ""))[:120],
                "description": str(item.get("description", ""))[:300],
                "ocr_text": str(item.get("ocr_text", ""))[:500],
                "motion_hint": str(item.get("motion_hint", ""))[:80],
                "focus_x": max(0.0, min(1.0, float(item.get("focus_x", 0.5)))) if isinstance(item.get("focus_x", 0.5), (int, float)) else 0.5,
                "focus_y": max(0.0, min(1.0, float(item.get("focus_y", 0.5)))) if isinstance(item.get("focus_y", 0.5), (int, float)) else 0.5,
                "confidence": confidence,
                "duration_seconds": round(video_duration, 2),
                "sampled_keyframes": frame_count,
            })
            continue
        if not content_type.startswith("image/"):
            raise HTTPException(status_code=415, detail="素材只支持图片或常见视频格式")
        user_content = [
            {"type": "text", "text": "观察这张商家素材照片。只描述可见事实。输出 JSON：scene, role, subject, description, ocr_text, motion_hint, focus_x, focus_y, confidence(0到1)。focus_x/focus_y是最重要可见主体中心点的归一化坐标（0到1，左上为0,0）；无明确主体时填0.5,0.5。若不确定，降低 confidence，不要猜测。"},
            {"type": "image_url", "image_url": {"url": image_data_url(data, content_type)}},
        ]
        raw = await call_model([
            {"role": "system", "content": "你是谨慎的商业图片理解助手。只报告图像中可见的内容，不臆测商家不存在的设施、价格或服务。"},
            {"role": "user", "content": user_content},
        ], max_tokens=500)
        item = parse_model_json(raw)
        confidence = item.get("confidence")
        try:
            confidence = max(0.0, min(1.0, float(confidence)))
        except (TypeError, ValueError):
            confidence = None
        output.append({
            "asset_index": index,
            "media_type": "image",
            "scene": str(item.get("scene", ""))[:80],
            "role": str(item.get("role", ""))[:80],
            "subject": str(item.get("subject", ""))[:120],
            "description": str(item.get("description", ""))[:300],
            "ocr_text": str(item.get("ocr_text", ""))[:500],
            "motion_hint": str(item.get("motion_hint", ""))[:80],
            "focus_x": max(0.0, min(1.0, float(item.get("focus_x", 0.5)))) if isinstance(item.get("focus_x", 0.5), (int, float)) else 0.5,
            "focus_y": max(0.0, min(1.0, float(item.get("focus_y", 0.5)))) if isinstance(item.get("focus_y", 0.5), (int, float)) else 0.5,
            "confidence": confidence,
        })
    return {"success": True, "assets": output}


@app.post("/v1/video/vision")
@app.post("/v1/video/analyze")
async def analyze_video(
    keyframes: list[UploadFile] = File(...),
    timestamps_seconds: str = Form(...),
    duration_seconds: float = Form(0),
):
    if not keyframes or len(keyframes) > MAX_REFERENCE_FRAMES:
        raise HTTPException(status_code=400, detail="参考视频最多分析5张关键帧")
    try:
        timestamps = json.loads(timestamps_seconds)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail="关键帧时间戳不是有效 JSON") from exc
    if not isinstance(timestamps, list) or len(timestamps) != len(keyframes):
        raise HTTPException(status_code=400, detail="关键帧数量与时间戳数量不一致")
    duration = min(600.0, max(0.0, float(duration_seconds or 0)))
    content = [{"type": "text", "text": (
        "分析以下参考视频关键帧，只提取抽象的镜头节奏、场景、景别、运镜和字幕节奏。"
        "不要复述或复制原视频具体文案，不要建议复用原画面。请严格输出 JSON：segments 数组，"
        "每项包含 start_seconds,end_seconds,scene,shot_size,camera_motion,caption_rhythm,notes。"
        "时间段应根据给定关键帧时间估计，必须在视频时长内。"
    )}]
    for index, upload in enumerate(keyframes):
        data = await upload.read(MAX_REFERENCE_FRAME_BYTES + 1)
        if not data or len(data) > MAX_REFERENCE_FRAME_BYTES:
            raise HTTPException(status_code=413, detail="单张关键帧为空或超过1MB")
        timestamp = float(timestamps[index])
        if timestamp < 0 or timestamp > duration + 1:
            raise HTTPException(status_code=400, detail="关键帧时间戳超出视频时长")
        content.append({"type": "text", "text": "关键帧时间：" + str(round(timestamp, 2)) + "秒"})
        content.append({"type": "image_url", "image_url": {"url": image_data_url(data, upload.content_type or "image/jpeg")}})
    raw = await call_model([
        {"role": "system", "content": "你是视频分镜分析助手，只提取可迁移的抽象拍摄方法，尊重版权，不复制原视频内容。"},
        {"role": "user", "content": content},
    ], max_tokens=1200)
    result = parse_model_json(raw)
    segments = result.get("segments")
    if not isinstance(segments, list) or not segments:
        raise HTTPException(status_code=502, detail="视频模型没有返回有效分镜段落")
    clean_segments = []
    for item in segments[:20]:
        start = float(item.get("start_seconds", -1))
        end = float(item.get("end_seconds", -1))
        if start < 0 or end <= start or start > duration or end > duration + 1:
            raise HTTPException(status_code=502, detail="视频模型返回了无效时间段")
        clean_segments.append({
            "start_seconds": start,
            "end_seconds": min(duration, end),
            "scene": str(item.get("scene", ""))[:120],
            "shot_size": str(item.get("shot_size", ""))[:60],
            "camera_motion": str(item.get("camera_motion", ""))[:80],
            "caption_rhythm": str(item.get("caption_rhythm", ""))[:100],
            "notes": str(item.get("notes", ""))[:200],
        })
    return {"success": True, "segments": clean_segments}


@app.post("/v1/video/generate")
async def generate_image_to_video(
    image: UploadFile = File(...),
    prompt: str = Form(...),
    orientation: str = Form("portrait"),
):
    content_type = (image.content_type or "").lower()
    if content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=415, detail="图片转视频只支持 JPG、PNG 或 WebP 图片")
    image_bytes = await image.read(MAX_I2V_IMAGE_BYTES + 1)
    if not image_bytes or len(image_bytes) > MAX_I2V_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="输入图片为空或超过20MB")
    clean_prompt = prompt.strip()
    if len(clean_prompt) < 8 or len(clean_prompt) > 2000:
        raise HTTPException(status_code=400, detail="动态镜头提示词长度必须为8到2000个字符")
    if orientation not in {"portrait", "landscape"}:
        raise HTTPException(status_code=400, detail="orientation 只支持 portrait 或 landscape")
    return await run_wan_i2v(image_bytes, content_type, clean_prompt, orientation)


@app.post("/v1/music/generate")
async def generate_music_not_configured():
    raise HTTPException(
        status_code=501,
        detail={"code": "music_provider_not_configured", "message": "远程原创配乐模型尚未配置；请使用本机原创配乐，不会切换收费服务"},
    )
