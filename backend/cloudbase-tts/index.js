const { tts } = require("tencentcloud-sdk-nodejs-tts");
const TtsClient = tts.v20190823.Client;

const allowedOrigin = String(process.env.CORS_ORIGIN || "https://a674341702-sudo.github.io").replace(/\/$/, "");
const recentCalls = [];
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

exports.main = async (event) => {
  const method = String(event.httpMethod || event.requestContext?.http?.method || "POST").toUpperCase();
  const headers = event.headers || {};
  const origin = headers.origin || headers.Origin || "";
  if (origin && origin !== allowedOrigin) return json(403, { error: "origin_not_allowed" });
  if (method === "OPTIONS") return json(204, {}, origin);
  if (method !== "POST") return json(405, { error: "method_not_allowed" }, origin);
  let body = event.body || {};
  if (typeof body === "string") {
    try { body = JSON.parse(body); }
    catch (_) { return json(400, { error: "invalid_json" }, origin); }
  }
  const text = String(body.text || "").trim();
  const voiceType = Number(body.voiceType || 101027);
  const allowedVoiceTypes = new Set([101027, 101026, 101055, 101030, 101054, 101004]);
  if (!allowedVoiceTypes.has(voiceType)) return json(400, { error: "unsupported_voice" }, origin);
  if (!text) return json(400, { error: "text_required" }, origin);
  if ([...text].length > 150) return json(400, { error: "text_too_long", limit: 150 }, origin);
  // Temporary public-preview mode for the private prototype. Disable before public merchant launch.
  if (process.env.TTS_PUBLIC_PREVIEW !== "true") {
    const authorization = headers.authorization || headers.Authorization || "";
    if (!process.env.TTS_API_TOKEN || process.env.TTS_API_TOKEN.length < 32) {
      return json(503, { error: "tts_token_not_configured", message: "请配置至少32位随机 TTS_API_TOKEN" }, origin);
    }
    if (authorization !== "Bearer " + process.env.TTS_API_TOKEN) {
      return json(401, { error: "unauthorized" }, origin);
    }
  }
  const now = Date.now();
  while (recentCalls.length && now - recentCalls[0] > 60000) recentCalls.shift();
  if (recentCalls.length >= 12) return json(429, { error: "rate_limited", retryAfterSeconds: 60 }, origin);
  recentCalls.push(now);
  if (!process.env.TENCENTCLOUD_SECRET_ID || !process.env.TENCENTCLOUD_SECRET_KEY) {
    return json(503, { error: "tts_not_configured", message: "请在云函数环境变量中配置腾讯云密钥" }, origin);
  }
  try {
    const client = new TtsClient({
      credential: { secretId: process.env.TENCENTCLOUD_SECRET_ID, secretKey: process.env.TENCENTCLOUD_SECRET_KEY },
      region: process.env.TENCENTCLOUD_REGION || "ap-guangzhou",
      profile: { httpProfile: { reqMethod: "POST", reqTimeout: 25000 } }
    });
    const result = await client.TextToVoice({
      Text: text,
      SessionId: "sn-" + Date.now() + "-" + Math.random().toString(16).slice(2),
      ProjectId: 0,
      ModelType: 1,
      VoiceType: voiceType,
      PrimaryLanguage: 1,
      SampleRate: 24000,
      Codec: "mp3",
      Speed: 0,
      Volume: 0
    });
    const audio = result.Response?.Audio;
    if (!audio) return json(502, { error: "empty_audio", requestId: result.Response?.RequestId }, origin);
    return json(200, { audioBase64: audio, mimeType: "audio/mpeg", requestId: result.Response?.RequestId }, origin);
  } catch (error) {
    return json(502, { error: "tts_provider_error", message: String(error.message || error).slice(0, 240) }, origin);
  }
};
