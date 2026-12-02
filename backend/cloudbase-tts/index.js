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


function pcm16ToWav(pcm, sampleRate) {
  if (!Buffer.isBuffer(pcm) || pcm.length < 2 || pcm.length % 2 !== 0) {
    throw new Error("CosyVoice returned invalid PCM audio");
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function synthesizeWithCosyVoice(text, voiceType) {
  const baseUrl = String(process.env.COSYVOICE_API_URL || "").replace(/\/$/, "");
  if (!baseUrl) return null;
  const timeoutMs = Math.max(5000, Math.min(55000, Number(process.env.COSYVOICE_TIMEOUT_MS) || 45000));
  const sampleRate = Math.max(8000, Math.min(48000, Number(process.env.COSYVOICE_SAMPLE_RATE) || 22050));
  let speakerMap = {};
  try { speakerMap = JSON.parse(process.env.COSYVOICE_SPEAKER_MAP || "{}"); } catch (_) {}
  const speaker = String(speakerMap[String(voiceType)] || process.env.COSYVOICE_SPEAKER_ID || "中文女").slice(0, 80);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const form = new URLSearchParams({ tts_text: text, spk_id: speaker });
    const headers = { "Content-Type": "application/x-www-form-urlencoded" };
    if (process.env.COSYVOICE_API_TOKEN) headers.Authorization = "Bearer " + process.env.COSYVOICE_API_TOKEN;
    const response = await fetch(baseUrl + "/inference_sft", {
      method: "POST",
      headers,
      body: form.toString(),
      signal: controller.signal
    });
    if (!response.ok) {
      const message = await response.text().catch(() => "");
      throw new Error("CosyVoice HTTP " + response.status + (message ? ": " + message.slice(0, 160) : ""));
    }
    const pcm = Buffer.from(await response.arrayBuffer());
    if (pcm.length > 12 * 1024 * 1024) throw new Error("CosyVoice audio exceeds the 12 MB response limit");
    const wav = pcm16ToWav(pcm, sampleRate);
    return {
      audioBase64: wav.toString("base64"),
      mimeType: "audio/wav",
      provider: "CosyVoice",
      sampleRate
    };
  } catch (error) {
    if (error.name === "AbortError") throw new Error("CosyVoice synthesis timed out; increase the CloudBase function timeout and check the GPU service");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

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
  if (!process.env.COSYVOICE_API_URL && (!process.env.TTS_SECRET_ID || !process.env.TTS_SECRET_KEY)) {
    return json(503, { error: "tts_not_configured", message: "请配置 CosyVoice 服务地址，或配置腾讯云 TTS 密钥" }, origin);
  }
  try {
    if (process.env.COSYVOICE_API_URL) {
      const result = await synthesizeWithCosyVoice(text, voiceType);
      return json(200, { ...result, requestId: "cosyvoice-" + Date.now() }, origin);
    }
    // Tencent credentials are tokens; strip accidental pasted whitespace/newlines
    // so they cannot introduce control characters into the TC3 Authorization header.
    const secretId = String(process.env.TTS_SECRET_ID || "").replace(/\s+/g, "");
    const secretKey = String(process.env.TTS_SECRET_KEY || "").replace(/\s+/g, "");
    if (!secretId || !secretKey) {
      return json(503, { error: "tts_not_configured", message: "腾讯云 TTS 密钥未配置完整" }, origin);
    }
    const client = new TtsClient({
      credential: { secretId, secretKey },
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
      SampleRate: 16000,
      Codec: "mp3",
      Speed: 0,
      Volume: 0
    });
    const audio = result.Response?.Audio;
    if (!audio) return json(502, { error: "empty_audio", requestId: result.Response?.RequestId }, origin);
    return json(200, { audioBase64: audio, mimeType: "audio/mpeg", requestId: result.Response?.RequestId }, origin);
  } catch (error) {
    const rawMessage = String(error.message || error);
    // Never return TC3 Authorization values or signatures to the browser.
    const safeMessage = /not a legal HTTP header value/i.test(rawMessage)
      ? "腾讯云请求头格式异常，已隐藏签名信息；请检查密钥配置中的不可见字符"
      : rawMessage.slice(0, 180);
    return json(502, { error: "tts_provider_error", message: safeMessage }, origin);
  }
};
