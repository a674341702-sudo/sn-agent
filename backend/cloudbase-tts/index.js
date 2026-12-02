const allowedOrigin = String(process.env.CORS_ORIGIN || "https://a674341702-sudo.github.io").replace(/\/$/, "");
const recentCalls = [];
const FEMALE_VOICE = "Microsoft Server Speech Text to Speech Voice (zh-CN, XiaoxiaoNeural)";

const json = (statusCode, body, origin) => {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  };
  if (origin && origin === allowedOrigin) headers["Access-Control-Allow-Origin"] = allowedOrigin;
  return { statusCode, headers, body: JSON.stringify(body) };
};

async function synthesize(text) {
  // Open-source adapter: https://github.com/wingdna/edge-tts
  // Uses Microsoft's online Edge neural voice service; no Tencent credentials or paid API key.
  const { EdgeTTS } = await import("edge-tts-universal");
  const tts = new EdgeTTS(text, FEMALE_VOICE, {
    rate: "+0%",
    volume: "+0%",
    pitch: "+0Hz"
  });
  const result = await tts.synthesize();
  if (!result?.audio) throw new Error("Edge TTS 没有返回音频");
  const audio = Buffer.from(await result.audio.arrayBuffer());
  if (!audio.length) throw new Error("Edge TTS 返回了空音频");
  if (audio.length > 12 * 1024 * 1024) throw new Error("生成的语音超过 12MB 限制");
  return audio;
}

exports.main = async (event) => {
  const method = String(event.httpMethod || event.requestContext?.http?.method || "POST").toUpperCase();
  const headers = event.headers || {};
  const origin = headers.origin || headers.Origin || "";
  if (origin && origin !== allowedOrigin) return json(403, { error: "origin_not_allowed" }, origin);
  if (method === "OPTIONS") return json(204, {}, origin);
  if (method !== "POST") return json(405, { error: "method_not_allowed" }, origin);

  let body = event.body || {};
  if (typeof body === "string") {
    try { body = JSON.parse(body); }
    catch (_) { return json(400, { error: "invalid_json" }, origin); }
  }

  const text = String(body.text || "").trim();
  if (!text) return json(400, { error: "text_required" }, origin);
  if ([...text].length > 1200) return json(400, { error: "text_too_long", limit: 1200 }, origin);

  if (process.env.TTS_PUBLIC_PREVIEW !== "true") {
    const authorization = headers.authorization || headers.Authorization || "";
    if (!process.env.TTS_API_TOKEN || process.env.TTS_API_TOKEN.length < 32) {
      return json(503, { error: "tts_token_not_configured", message: "请在云函数配置至少32位随机 TTS_API_TOKEN" }, origin);
    }
    if (authorization !== "Bearer " + process.env.TTS_API_TOKEN) {
      return json(401, { error: "unauthorized" }, origin);
    }
  }

  const now = Date.now();
  while (recentCalls.length && now - recentCalls[0] > 60000) recentCalls.shift();
  if (recentCalls.length >= 12) return json(429, { error: "rate_limited", retryAfterSeconds: 60 }, origin);
  recentCalls.push(now);

  try {
    const audio = await synthesize(text);
    return json(200, {
      audioBase64: audio.toString("base64"),
      mimeType: "audio/mpeg",
      provider: "EdgeTTS",
      voice: "zh-CN-XiaoxiaoNeural"
    }, origin);
  } catch (error) {
    const message = String(error?.message || error).replace(/[\r\n]+/g, " ").slice(0, 220);
    return json(502, {
      error: "edge_tts_failed",
      message: message || "Edge TTS 合成失败，请稍后重试"
    }, origin);
  }
};
