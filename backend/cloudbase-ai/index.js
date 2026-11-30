const json = (statusCode, body) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": process.env.CORS_ORIGIN || "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  },
  body: JSON.stringify(body)
});

function readBody(event) {
  let body = event.body || {};
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { return null; }
  }
  return body;
}

function parseModelJson(content) {
  const raw = String(content || "").trim().replace(/^\`\`\`(?:json)?\\s*/i, "").replace(/\\s*\`\`\`$/, "");
  const start = raw.indexOf("{"), end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("模型没有返回有效 JSON");
  return JSON.parse(raw.slice(start, end + 1));
}

exports.main = async (event) => {
  const method = String(event.httpMethod || event.requestContext?.http?.method || "POST").toUpperCase();
  if (method === "OPTIONS") return json(204, {});
  if (method !== "POST") return json(405, { error: "method_not_allowed" });
  const headers = event.headers || {};
  const auth = headers.authorization || headers.Authorization || "";
  if (!process.env.SN_AI_TOKEN || auth !== "Bearer " + process.env.SN_AI_TOKEN) {
    return json(401, { error: "unauthorized" });
  }
  const body = readBody(event);
  if (!body) return json(400, { error: "invalid_json" });
  const shop = String(body.shop || "").slice(0, 80);
  const industry = String(body.industry || "其他门店").slice(0, 40);
  const selling = String(body.selling || "").slice(0, 500);
  const audience = String(body.audience || "").slice(0, 300);
  const action = String(body.action || "").slice(0, 200);
  const requirements = String(body.requirements || "").slice(0, 1500);
  const duration = [15, 30, 45, 60].includes(Number(body.duration)) ? Number(body.duration) : 30;
  const media = Array.isArray(body.media) ? body.media.slice(0, 6) : [];
  if (!media.length) return json(400, { error: "media_required", message: "请至少上传一张照片或一个视频片段" });
  const content = [{
    type: "text",
    text: "你是专业的中国本地商家短视频导演。只根据商家文字和真实素材生成可执行的竖屏短视频脚本。不得臆造价格、销量、资质、效果、地址、顾客评价或不存在的商品。素材无法确认的内容写“需商家确认”。\n" +
      "商家名称：" + shop + "\n行业：" + industry + "\n主推产品/卖点：" + selling + "\n目标客户：" + audience + "\n行动引导：" + action + "\n时长：" + duration + "秒\n必须遵守：" + requirements + "\n" +
      "请逐张观察随后的图片/视频抽帧，描述看得见的主体、场景、构图和可用于短视频的镜头。按视频节奏安排开场钩子、主体展示、细节证明、结尾引导。不要为素材编造内容。输出严格 JSON，不要 Markdown，结构：{ \"script\":\"完整中文旁白/字幕文案\", \"shots\":[{\"title\":\"镜头标题\",\"visual\":\"对应素材画面与运镜\",\"caption\":\"短字幕\",\"seconds\":整数秒,\"assetIndex\":0}] }。shots总时长必须等于" + duration + "秒；15秒视频3镜头，其他时长4至6镜头；assetIndex只能使用0到" + (media.length - 1) + "的整数。字幕短而自然，旁白口语化，禁止营销夸张词。"
  }];
  for (let i = 0; i < media.length; i++) {
    const item = media[i] || {};
    const dataUrl = String(item.dataUrl || "");
    if (!/^data:image\/(jpeg|png|webp);base64,/i.test(dataUrl) || dataUrl.length > 1800000) {
      return json(400, { error: "invalid_media", index: i, message: "图片帧格式不支持或超过大小限制" });
    }
    content.push({ type: "text", text: "素材 " + i + "（" + String(item.name || "上传素材").slice(0, 80) + "）：" });
    content.push({ type: "image_url", image_url: { url: dataUrl, detail: "low" } });
  }
  const apiKey = process.env.TOKENHUB_API_KEY;
  if (!apiKey) return json(503, { error: "ai_not_configured", message: "云函数尚未配置 TokenHub API Key" });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 50000);
  try {
    const response = await fetch((process.env.TOKENHUB_BASE_URL || "https://tokenhub.tencentmaas.com/v1").replace(/\/$/, "") + "/chat/completions", {
      method: "POST",
      headers: { "Authorization": "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.TOKENHUB_MODEL || "hy4-flash",
        messages: [{ role: "user", content }],
        temperature: 0.6,
        max_tokens: 2600,
        thinking: { type: "disabled" }
      }),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data.error?.message || data.message || "TokenHub 请求失败";
      return json(response.status === 429 ? 429 : 502, { error: "model_request_failed", message: String(message).slice(0, 240) });
    }
    const text = data.choices?.[0]?.message?.content;
    const result = parseModelJson(typeof text === "string" ? text : Array.isArray(text) ? text.map(x => x.text || "").join("\\n") : "");
    if (!result || typeof result.script !== "string" || !Array.isArray(result.shots) || !result.shots.length) {
      return json(502, { error: "invalid_model_result", message: "模型输出缺少脚本或分镜" });
    }
    const shots = result.shots.slice(0, 8).map((shot, index) => ({
      title: String(shot.title || "镜头 " + (index + 1)).slice(0, 60),
      visual: String(shot.visual || "使用上传的真实素材").slice(0, 240),
      caption: String(shot.caption || "").slice(0, 100),
      seconds: Math.max(1, Math.min(60, Math.round(Number(shot.seconds) || 1))),
      assetIndex: shot.assetIndex !== null && shot.assetIndex !== undefined && Number.isInteger(Number(shot.assetIndex)) && Number(shot.assetIndex) >= 0 && Number(shot.assetIndex) < media.length ? Number(shot.assetIndex) : null
    }));
    const total = shots.reduce((sum, shot) => sum + shot.seconds, 0);
    if (Math.abs(total - duration) > 2) {
      const scale = duration / total;
      let used = 0;
      shots.forEach((shot, index) => {
        shot.seconds = index === shots.length - 1 ? duration - used : Math.max(1, Math.round(shot.seconds * scale));
        used += shot.seconds;
      });
    }
    return json(200, { success: true, provider: "Tencent Cloud TokenHub", model: process.env.TOKENHUB_MODEL || "hy4-flash", script: result.script.slice(0, 3000), shots });
  } catch (error) {
    return json(502, { error: "ai_provider_error", message: error.name === "AbortError" ? "模型响应超时，请稍后重试" : String(error.message || error).slice(0, 240) });
  } finally {
    clearTimeout(timer);
  }
};
