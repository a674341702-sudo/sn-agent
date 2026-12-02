const { randomUUID } = require("node:crypto");
const allowedOrigin = String(process.env.CORS_ORIGIN || "https://a674341702-sudo.github.io").replace(/\/$/, "");
const recentCalls = [];
const ALLOWED_VOICES = new Set([101027, 101026, 101055, 101030, 101054, 101004]);
let ttsClient;

const json = (statusCode, body, origin) => {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin",
    ...(origin === allowedOrigin ? {
      "Access-Control-Allow-Origin": allowedOrigin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization"
    } : {})
  };
  return { statusCode, headers, body: JSON.stringify(body) };
};

function getTtsClient() {
  const secretId = String(process.env.TENCENTCLOUD_SECRET_ID || process.env.TENCENT_SECRET_ID || process.env.TTS_SECRET_ID || "").trim();
  const secretKey = String(process.env.TENCENTCLOUD_SECRET_KEY || process.env.TENCENT_SECRET_KEY || process.env.TTS_SECRET_KEY || "").trim();
  if (!secretId || !secretKey) throw new Error("腾讯云 TTS 尚未配置 SecretId / SecretKey");
  if (!ttsClient) {
    const tencentcloud = require("tencentcloud-sdk-nodejs-tts");
    const TtsClient = tencentcloud.tts.v20190823.Client;
    ttsClient = new TtsClient({
      credential: { secretId, secretKey },
      region: process.env.TENCENTCLOUD_REGION || "ap-shanghai",
      profile: { httpProfile: { endpoint: "tts.tencentcloudapi.com", reqTimeout: 15000 } }
    });
  }
  return ttsClient;
}

async function synthesize(text, requestedVoice) {
  const voiceType = ALLOWED_VOICES.has(Number(requestedVoice))
    ? Number(requestedVoice)
    : Number(process.env.TENCENT_TTS_VOICE_TYPE || 101027);
  const client = getTtsClient();
  const result = await client.TextToVoice({
    Text: text,
    SessionId: randomUUID(),
    VoiceType: ALLOWED_VOICES.has(voiceType) ? voiceType : 101027,
    PrimaryLanguage: 1,
    SampleRate: 16000,
    Codec: "mp3",
    Volume: 0,
    Speed: 0
  });
  const response = result?.Response || result?.response || result;
  const audioBase64 = response?.Audio || response?.audio;
  if (!audioBase64 || typeof audioBase64 !== "string") {
    const apiError = response?.Error || response?.error || result?.Error || result?.error;
    const detail = apiError?.Message || apiError?.message || apiError?.Code || apiError?.code;
    const requestId = response?.RequestId || response?.requestId || result?.RequestId || "";
    const shape = {
      topLevelKeys: Object.keys(result || {}),
      responseKeys: Object.keys(response || {}),
      requestId,
      apiError: detail || null
    };
    throw new Error("TTS_RESPONSE_DIAGNOSTIC:" + JSON.stringify(shape));
  }
  const audio = Buffer.from(audioBase64, "base64");
  if (audio.length < 1024) throw new Error("腾讯云返回的音频为空或不完整");
  if (audio.length > 12 * 1024 * 1024) throw new Error("生成的语音超过 12MB 限制");
  return { audio, voiceType, requestId: response?.RequestId || response?.requestId || result?.RequestId || "" };
}

exports.main = async (event) => {
  const method = String(event.httpMethod || event.requestContext?.http?.method || "POST").toUpperCase();
  const headers = event.headers || {};
  const origin = headers.origin || headers.Origin || "";
  if (origin && origin !== allowedOrigin) return json(403, { error: "origin_not_allowed" }, origin);
  if (method === "OPTIONS") return { statusCode: 204, headers: {
    "Cache-Control": "no-store",
    "Vary": "Origin",
    ...(origin === allowedOrigin ? {
      "Access-Control-Allow-Origin": allowedOrigin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "600"
    } : {})
  }, body: "" };
  if (method !== "POST") return json(405, { error: "method_not_allowed" }, origin);

  let body = event.body || {};
  if (typeof body === "string") {
    try { body = JSON.parse(body); }
    catch (_) { return json(400, { error: "invalid_json" }, origin); }
  }
  const text = String(body.text || "").trim();
  if (!text) return json(400, { error: "text_required" }, origin);
  if ([...text].length > 145) return json(400, { error: "text_too_long", limit: 145, message: "单次腾讯云基础合成最多约150个汉字，请拆分后重试" }, origin);

  if (process.env.TTS_PUBLIC_PREVIEW !== "true") {
    const authorization = headers.authorization || headers.Authorization || "";
    if (!process.env.TTS_API_TOKEN || process.env.TTS_API_TOKEN.length < 32) {
      return json(503, { error: "tts_token_not_configured", message: "请在云函数配置至少32位随机 TTS_API_TOKEN" }, origin);
    }
    if (authorization !== "Bearer " + process.env.TTS_API_TOKEN) return json(401, { error: "unauthorized" }, origin);
  }

  const now = Date.now();
  while (recentCalls.length && now - recentCalls[0] > 60000) recentCalls.shift();
  if (recentCalls.length >= 12) return json(429, { error: "rate_limited", retryAfterSeconds: 60 }, origin);
  recentCalls.push(now);

  try {
    const { audio, voiceType, requestId } = await synthesize(text, body.voiceType);
    return json(200, {
      audioBase64: audio.toString("base64"),
      mimeType: "audio/mpeg",
      provider: "TencentCloudTTS",
      voiceType,
      requestId
    }, origin);
  } catch (error) {
    const rawMessage = String(error?.message || error).replace(/[\r\n]+/g, " ").slice(0, 500);
    const message = rawMessage
      .replace(/TC3-HMAC-SHA256[^\s]*/g, "[腾讯云签名已隐藏]")
      .replace(/AKID[0-9A-Za-z]+/g, "[SecretId已隐藏]");
    return json(502, { error: "tencent_tts_failed", message: message || "腾讯云语音合成失败" }, origin);
  }
};
