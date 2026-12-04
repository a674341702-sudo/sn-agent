"""Provider-neutral configuration registry for SN's server-side AI adapters.

Only provider IDs and readiness metadata are exposed by HTTP endpoints. API keys
and authorization headers must remain in server environment variables.
"""
import os
from typing import Dict, Any

PROVIDER_SLOTS = {
    "director_llm": {
        "label": "AI导演 / 文案 / 分镜",
        "provider_env": "SN_DIRECTOR_PROVIDER",
        "base_url_env": "SN_DIRECTOR_BASE_URL",
        "api_key_env": "SN_DIRECTOR_API_KEY",
        "model_env": "SN_DIRECTOR_MODEL",
        "protocol": "openai-compatible-chat",
        "capability": "director",
        "api_path_env": "SN_DIRECTOR_API_PATH",
    },
    "image_generation": {
        "label": "图片生成 / 商品视觉增强",
        "provider_env": "SN_IMAGE_PROVIDER",
        "base_url_env": "SN_IMAGE_BASE_URL",
        "api_key_env": "SN_IMAGE_API_KEY",
        "model_env": "SN_IMAGE_MODEL",
        "protocol": "openai-compatible-image-generation",
        "capability": "image_generation",
        "api_path_env": "SN_IMAGE_API_PATH",
    },
    "vision_analysis": {
        "label": "商家照片理解 / 参考视频关键帧视觉分析",
        "provider_env": "SN_VISION_PROVIDER",
        "base_url_env": "SN_VISION_BASE_URL",
        "api_key_env": "SN_VISION_API_KEY",
        "model_env": "SN_VISION_MODEL",
        "protocol": "openai-compatible-vision-chat",
        "capability": "vision_analysis",
        "api_path_env": "SN_VISION_API_PATH",
    },
    "image_to_video": {
        "label": "图生视频 / 文生视频",
        "provider_env": "SN_VIDEO_PROVIDER",
        "base_url_env": "SN_VIDEO_BASE_URL",
        "api_key_env": "SN_VIDEO_API_KEY",
        "model_env": "SN_VIDEO_MODEL",
        "protocol": "sn-async-video-job",
        "capability": "image_to_video",
        "api_path_env": "SN_VIDEO_API_PATH",
    },
    "tts": {
        "label": "中文AI配音",
        "provider_env": "SN_TTS_PROVIDER",
        "base_url_env": "SN_TTS_BASE_URL",
        "api_key_env": "SN_TTS_API_KEY",
        "model_env": "SN_TTS_MODEL",
        "protocol": "openai-compatible-audio",
        "capability": "tts",
        "api_path_env": "SN_TTS_API_PATH",
    },
    "asr": {
        "label": "语音识别 / 字幕对齐",
        "provider_env": "SN_ASR_PROVIDER",
        "base_url_env": "SN_ASR_BASE_URL",
        "api_key_env": "SN_ASR_API_KEY",
        "model_env": "SN_ASR_MODEL",
        "protocol": "openai-compatible-transcription",
        "capability": "asr",
        "api_path_env": "SN_ASR_API_PATH",
    },
    "music": {
        "label": "背景音乐 / 音效生成",
        "provider_env": "SN_MUSIC_PROVIDER",
        "base_url_env": "SN_MUSIC_BASE_URL",
        "api_key_env": "SN_MUSIC_API_KEY",
        "model_env": "SN_MUSIC_MODEL",
        "protocol": "audio-generation",
        "capability": "music",
        "api_path_env": "SN_MUSIC_API_PATH",
    },
    "upscale": {
        "label": "画质增强 / 降噪 / 抠图",
        "provider_env": "SN_UPSCALE_PROVIDER",
        "base_url_env": "SN_UPSCALE_BASE_URL",
        "api_key_env": "SN_UPSCALE_API_KEY",
        "model_env": "SN_UPSCALE_MODEL",
        "protocol": "sn-multipart-image-processing",
        "capability": "upscale",
        "api_path_env": "SN_UPSCALE_API_PATH",
    },
}


def _clean(value: str) -> str:
    return str(value or "").strip()


def get_provider_registry(environ=None) -> Dict[str, Any]:
    env = os.environ if environ is None else environ
    providers = {}
    for slot, spec in PROVIDER_SLOTS.items():
        provider = _clean(env.get(spec["provider_env"]))
        base_url = _clean(env.get(spec["base_url_env"]))
        api_key = _clean(env.get(spec["api_key_env"]))
        model = _clean(env.get(spec["model_env"]))
        configured = bool(provider and base_url and api_key and model)
        providers[slot] = {
            "id": slot,
            "label": spec["label"],
            "provider": provider or None,
            "base_url_configured": bool(base_url),
            "api_key_configured": bool(api_key),
            "model": model or None,
            "api_path_env": spec["api_path_env"],
            "protocol": spec["protocol"],
            "configured": configured,
            "status": "configured_adapter_ready_unverified" if configured else "awaiting_credentials",
            "required_environment": [
                spec["provider_env"], spec["base_url_env"],
                spec["api_key_env"], spec["model_env"],
            ],
        }
    return {
        "success": True,
        "registry_version": 1,
        "security": {
            "secrets_exposed": False,
            "credentials_location": "server_environment_only",
        },
        "providers": providers,
    }


def get_capabilities(environ=None, tts_ready=False) -> Dict[str, Any]:
    registry = get_provider_registry(environ)
    configured = registry["providers"]
    return {
        "success": True,
        "provider_registry_version": 1,
        "director": configured["director_llm"]["configured"],
        "image_generation": configured["image_generation"]["configured"],
        "vision_analysis": configured["vision_analysis"]["configured"],
        "image_to_video": configured["image_to_video"]["configured"],
        "tts": bool(tts_ready),
        "asr": configured["asr"]["configured"],
        "music": configured["music"]["configured"],
        "upscale": configured["upscale"]["configured"],
        "reference_video_visual_analysis": configured["vision_analysis"]["configured"],
        "image_to_video_engine": configured["image_to_video"]["provider"] if configured["image_to_video"]["configured"] else None,
        "image_to_video_reason": "已配置SN异步视频适配器；仍需用真实供应商任务完成端到端验收" if configured["image_to_video"]["configured"] else "尚未配置视频供应商",
        "reference_video_analysis": True,
        "reference_video_analysis_engine": "PySceneDetect",
        "configured_provider_slots": [
            slot for slot, value in configured.items() if value["configured"]
        ],
        "provider_slots": {
            slot: {
                "configured": value["configured"],
                "status": value["status"],
                "provider": value["provider"],
                "model": value["model"],
            }
            for slot, value in configured.items()
        },
    }
