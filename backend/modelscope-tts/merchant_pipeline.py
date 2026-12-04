"""Merchant one-click production helpers.

These endpoints provide deterministic, fact-safe copy and shot planning.
They do not claim to perform image understanding or LLM inference.
"""
from typing import List, Optional
import re

from fastapi import APIRouter
from pydantic import BaseModel, Field

router = APIRouter(prefix="/v1", tags=["merchant-production"])


class MerchantBrief(BaseModel):
    shop: str = Field(default="", max_length=80)
    industry: str = Field(default="其他门店", max_length=40)
    product: str = Field(default="", max_length=240)
    address: str = Field(default="", max_length=120)
    offer: str = Field(default="", max_length=160)
    selling_points: List[str] = Field(default_factory=list, max_length=8)
    requirements: List[str] = Field(default_factory=list, max_length=12)
    cta: str = Field(default="欢迎到店了解", max_length=80)
    tone: str = Field(default="自然亲切", max_length=30)


class MediaItem(BaseModel):
    name: str = Field(min_length=1, max_length=240)
    media_type: str = Field(default="image", max_length=20)
    size: int = Field(default=0, ge=0)
    width: Optional[int] = Field(default=None, ge=0)
    height: Optional[int] = Field(default=None, ge=0)
    duration: Optional[float] = Field(default=None, ge=0)


class MediaAnalysisRequest(BaseModel):
    industry: str = Field(default="其他门店", max_length=40)
    assets: List[MediaItem] = Field(min_length=1, max_length=30)


class StoryboardRequest(MediaAnalysisRequest):
    target_seconds: int = Field(default=30, ge=10, le=90)


def _clean(value: str) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def _facts(brief: MerchantBrief):
    values = []
    for value in [brief.product, *brief.selling_points, brief.offer, brief.address]:
        value = _clean(value)
        if value and value not in values:
            values.append(value)
    return values


@router.post("/content/generate")
def generate_content(brief: MerchantBrief):
    """Create a safe first-draft using only facts supplied by the merchant."""
    shop = _clean(brief.shop) or "本店"
    product = _clean(brief.product)
    points = [_clean(item) for item in brief.selling_points if _clean(item)]
    offer = _clean(brief.offer)
    address = _clean(brief.address)
    cta = _clean(brief.cta) or "欢迎到店了解"
    lines = [f"想了解{product or brief.industry}？来看看{shop}。"]
    if points:
        lines.append("这里主打" + "、".join(points[:3]) + "。")
    elif product:
        lines.append("本次为你介绍：" + product + "。")
    if offer:
        lines.append("商家提供的信息：" + offer + "。")
    lines.append(cta + "。")
    narration = "\n".join(lines)
    captions = [line.rstrip("。") for line in lines]
    return {
        "success": True,
        "mode": "rule_based_draft",
        "provider_configured": False,
        "title": f"{shop}宣传视频",
        "narration": narration,
        "captions": captions,
        "used_facts": _facts(brief),
        "missing_facts": [name for name, value in [
            ("主打产品或服务", product), ("具体卖点", "、".join(points)),
            ("优惠信息", offer), ("门店地址", address)
        ] if not value],
        "safety_note": "仅使用商家主动填写的信息；没有填写的价格、优惠、资质、地址和效果不会自动编造。",
        "ai_note": "当前为本地规则草稿，不是大语言模型生成。"
    }


def _role_for_asset(asset: MediaItem):
    name = asset.name.lower()
    rules = [
        (r"门头|招牌|店面|门脸|front|sign", "门店门头"),
        (r"菜|餐|美食|饮品|咖啡|food|dish|menu", "主打产品"),
        (r"房间|客房|卧室|大厅|酒店|民宿|room|hotel", "环境空间"),
        (r"员工|团队|服务|技师|staff|team", "服务过程"),
        (r"细节|特写|包装|材质|detail|close", "产品细节"),
        (r"活动|优惠|促销|活动现场|event", "活动展示"),
    ]
    for pattern, role in rules:
        if re.search(pattern, name):
            return role, 0.72
    return "综合展示", 0.25


@router.post("/media/analyze")
def analyze_media(payload: MediaAnalysisRequest):
    items = []
    for index, asset in enumerate(payload.assets):
        role, confidence = _role_for_asset(asset)
        items.append({
            "index": index, "name": asset.name, "media_type": asset.media_type,
            "suggested_role": role, "confidence": confidence,
            "duration": asset.duration, "width": asset.width, "height": asset.height
        })
    return {
        "success": True,
        "analysis_mode": "filename_and_metadata_heuristic",
        "vision_model_configured": False,
        "assets": items,
        "note": "当前只分析文件名和媒体元数据，不会声称已经看懂照片内容；真实图片视觉识别模型尚未配置。"
    }


@router.post("/storyboard/generate")
def generate_storyboard(payload: StoryboardRequest):
    roles = [_role_for_asset(asset)[0] for asset in payload.assets]
    preferred = ["门店门头", "环境空间", "主打产品", "服务过程", "产品细节", "活动展示", "综合展示"]
    ordered = sorted(enumerate(payload.assets), key=lambda pair: (
        preferred.index(roles[pair[0]]) if roles[pair[0]] in preferred else len(preferred),
        pair[0]
    ))
    per_shot = max(2.0, payload.target_seconds / max(1, len(ordered)))
    shots = []
    cursor = 0.0
    for order, (source_index, asset) in enumerate(ordered):
        duration = min(per_shot, payload.target_seconds - cursor)
        if duration <= 0:
            break
        role = roles[source_index]
        motion = "缓慢推近" if order % 2 == 0 else "轻微横向平移"
        shots.append({
            "order": order, "source_index": source_index, "asset_name": asset.name,
            "role": role, "start": round(cursor, 2), "duration": round(duration, 2),
            "motion": motion, "caption_hint": role
        })
        cursor += duration
    return {
        "success": True, "mode": "rule_based_storyboard",
        "industry": payload.industry, "target_seconds": payload.target_seconds,
        "shots": shots,
        "vision_model_configured": False,
        "note": "当前根据文件名规则和行业镜头顺序生成分镜；尚未进行照片内容视觉识别。"
    }


@router.get("/music/plan")
def get_music_plan(industry: str = "其他门店"):
    value = _clean(industry)
    if any(word in value for word in ["餐饮", "美食", "咖啡"]):
        style, tempo, mood = "明亮轻快", 108, "清新、有活力"
    elif any(word in value for word in ["酒店", "民宿"]):
        style, tempo, mood = "舒缓轻奢", 78, "安静、放松"
    elif any(word in value for word in ["美容", "美发", "美甲"]):
        style, tempo, mood = "柔和优雅", 86, "柔和、精致"
    elif any(word in value for word in ["商品", "零售", "服装"]):
        style, tempo, mood = "活力时尚", 112, "轻快、有节奏"
    else:
        style, tempo, mood = "均衡轻音乐", 92, "自然、舒适"
    return {
        "success": True, "industry": value, "style": style,
        "tempo_bpm": tempo, "mood": mood,
        "generation_mode": "browser_synthesized_original_audio",
        "ai_music_model_configured": False,
        "note": "返回配乐编排参数；实际WAV由现有浏览器端原创音乐合成器生成，不是AI作曲模型。"
    }


class ProductionPlanRequest(BaseModel):
    brief: MerchantBrief
    assets: List[MediaItem] = Field(min_length=1, max_length=30)
    target_seconds: int = Field(default=30, ge=10, le=90)


@router.post("/production/plan")
def generate_production_plan(payload: ProductionPlanRequest):
    """Return a single coordinated plan for copy, shots and the local music renderer."""
    content = generate_content(payload.brief)
    storyboard = generate_storyboard(StoryboardRequest(
        industry=payload.brief.industry,
        assets=payload.assets,
        target_seconds=payload.target_seconds
    ))
    music = get_music_plan(payload.brief.industry)
    return {
        "success": True,
        "pipeline": ["content", "storyboard", "music_plan", "tts", "local_video_render"],
        "content": content,
        "storyboard": storyboard,
        "music": music,
        "tts_endpoint": "/v1/tts",
        "render_mode": "browser_local_ffmpeg",
        "ai_vision_configured": False,
        "ai_copy_provider_configured": False,
        "note": "这是可执行的规则化制作计划；尚未配置大语言模型和视觉识别模型，不能把规则推断当成AI识图或AI创作。"
    }
