const crypto = require('node:crypto');
const { upscaleImageWithTencentTiia, submitHunyuanImageToVideo, describeHunyuanImageToVideo, downloadHunyuanVideo, getTencentVoiceCatalog, synthesizeTencentTts } = require('./tencent-media');
const { submitAtlasImageToVideo, describeAtlasImageToVideo, getAtlasVideoResult } = require('./atlas-video');
const { getVisionConfig, analyzeGeneratedClipQuality, analyzeReferenceVideoKeyframes } = require('./vision-analysis');

const allowedOrigins = new Set(
  String(process.env.CORS_ORIGINS || process.env.CORS_ORIGIN || "https://a674341702-sudo.github.io")
    .split(",").map(value => value.trim().replace(/\/$/, "")).filter(Boolean)
);
async function verifyCloudBaseAccessToken(token) {
  const accessToken = String(token || '').trim();
  if (!accessToken || accessToken.length > 8192) return null;
  const envId = String(process.env.CLOUDBASE_ENV_ID || '').trim();
  if (!envId) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch('https://' + envId + '.api.tcloudbasegateway.com/auth/v1/user/me', {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
      signal: controller.signal
    });
    if (!response.ok) return null;
    const profile = await response.json().catch(() => null);
    const user = profile?.data && typeof profile.data === 'object' ? profile.data : profile;
    const uid = String(user?.sub || user?.user_id || '').trim();
    return uid ? { uid } : null;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
// Best-effort per-instance throttling. Keep provider-side API quota limits enabled as the durable spend guard.
const requestWindows = new Map();
function allowRequest(ip) {
  const now = Date.now();
  const key = String(ip || "unknown").split(",")[0].trim().slice(0, 80);
  const entry = requestWindows.get(key) || { minute: [], day: [] };
  entry.minute = entry.minute.filter(time => now - time < 60_000);
  entry.day = entry.day.filter(time => now - time < 24 * 60 * 60_000);
  if (entry.minute.length >= 3 || entry.day.length >= 30) return false;
  entry.minute.push(now); entry.day.push(now);
  requestWindows.set(key, entry);
  if (requestWindows.size > 2000) {
    for (const [storedIp, value] of requestWindows) {
      if (!value.day.length || now - value.day[value.day.length - 1] > 24 * 60 * 60_000) requestWindows.delete(storedIp);
    }
  }
  return true;
}
const json = (statusCode, body, origin) => {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  };
  if (origin && allowedOrigins.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return { statusCode, headers, body: JSON.stringify(body) };
};

function readBody(event) {
  let body = event.body || {};
  if (event.isBase64Encoded && typeof body === "string") {
    try { body = Buffer.from(body, "base64").toString("utf8"); }
    catch (_) { return null; }
  }
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { return null; }
  }
  return body && typeof body === "object" ? body : null;
}

function extractModelText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map(item => {
      if (typeof item === "string") return item;
      if (!item || typeof item !== "object") return "";
      return typeof item.text === "string" ? item.text :
        typeof item.content === "string" ? extractModelText(item.content) :
        typeof item.output_text === "string" ? item.output_text : "";
    }).filter(Boolean).join("\n");
  }
  if (content && typeof content === "object") {
    return typeof content.text === "string" ? content.text :
      typeof content.content === "string" ? extractModelText(content.content) :
      typeof content.output_text === "string" ? content.output_text : "";
  }
  return "";
}

function extractResponseText(data) {
  const choice = data?.choices?.[0];
  const messageText = extractModelText(choice?.message?.content);
  if (messageText.trim()) return messageText;
  if (typeof choice?.text === "string" && choice.text.trim()) return choice.text;
  if (typeof data?.output_text === "string" && data.output_text.trim()) return data.output_text;
  if (Array.isArray(data?.output)) {
    const outputText = data.output.map(item => {
      if (typeof item?.text === "string") return item.text;
      return extractModelText(item?.content);
    }).filter(Boolean).join("\n");
    if (outputText.trim()) return outputText;
  }
  return extractModelText(data?.content);
}

function parseModelJson(content) {
  const raw = String(content || "").replace(/^\uFEFF/, "").trim()
    .replace(/^\x60\x60\x60(?:json)?\s*/i, "").replace(/\s*\x60\x60\x60$/, "");
  const start = raw.indexOf("{");
  if (start < 0) throw new Error("模型没有返回有效 JSON");
  let depth = 0, inString = false, escaped = false, end = -1;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) { end = i; break; }
  }
  if (end < 0) throw new Error("模型返回的 JSON 不完整");
  const parsed = JSON.parse(raw.slice(start, end + 1));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("模型返回的 JSON 结构无效");
  }
  return parsed;
}
function normalizeNarration(input, duration) {
  const limit = duration === 30 ? 130 : duration === 45 ? 190 : 250;
  const source = String(input || "").replace(/\s+/g, " ").trim();
  if ([...source].length <= limit) return source;
  const sentences = source.match(/[^。！？!?；;]+[。！？!?；;]?/g) || [source];
  let output = "";
  for (const sentence of sentences) {
    if ([...output + sentence].length <= limit) output += sentence;
    else break;
  }
  if (!output) output = [...source].slice(0, limit - 1).join("") + "。";
  return output.trim();
}

function fitNarrationText(input, limit) {
  const source = String(input || "").replace(/\s+/g, " ").trim();
  if ([...source].length <= limit) return source;
  const sentences = source.match(/[^。！？!?；;]+[。！？!?；;]?/g) || [source];
  let output = "";
  for (const sentence of sentences) {
    if ([...output + sentence].length <= limit) output += sentence;
    else break;
  }
  if (!output && limit > 1) output = [...source].slice(0, limit - 1).join("") + "。";
  return output.trim();
}

function normalizeShotNarrations(shots, duration) {
  const totalLimit = duration === 30 ? 130 : duration === 45 ? 190 : 250;
  let remainingChars = totalLimit;
  let remainingSeconds = duration;
  shots.forEach((shot, index) => {
    const seconds = Math.max(1, Number(shot.seconds) || 1);
    const budget = index === shots.length - 1
      ? remainingChars
      : Math.max(0, Math.round(remainingChars * seconds / Math.max(1, remainingSeconds)));
    shot.narration = fitNarrationText(shot.narration, budget);
    remainingChars -= [...shot.narration].length;
    remainingSeconds -= seconds;
  });
  return shots;
}

function normalizeShots(input, duration, mediaCount) {
  const source = input.filter(shot => shot && typeof shot === "object").slice(0, mediaCount);
  const used = new Set();
  const shots = source.map((shot, index) => {
    const rawAssetIndex = shot.assetIndex ?? shot.asset_index ?? shot.media_index ?? shot.image_index;
    const rawSeconds = shot.seconds ?? shot.duration_seconds ?? shot.duration;
    const rawTitle = shot.title || shot.name;
    const rawNarration = shot.narration || shot.voiceover || shot.voice_over || shot.voiceover_text;
    const rawShotSize = shot.shot_size || shot.shotSize;
    const rawStoryBeat = shot.story_beat || shot.storyBeat;
    const rawTransition = shot.transition_out || shot.transitionOut;
    let assetIndex = Number.isInteger(Number(rawAssetIndex)) &&
      Number(rawAssetIndex) >= 0 && Number(rawAssetIndex) < mediaCount
      ? Number(rawAssetIndex) : -1;
    if (index === 0) assetIndex = 0; // The first uploaded image is the storefront / opening shot.
    if (assetIndex < 0 || used.has(assetIndex)) {
      assetIndex = Array.from({ length: mediaCount }, (_, i) => i).find(i => !used.has(i));
    }
    used.add(assetIndex);
    return {
      title: String(rawTitle || "镜头 " + (index + 1)).slice(0, 60),
      role: String(shot.role || rawTitle || "商家展示").slice(0, 80),
      visual: String(shot.visual || shot.description || shot.scene || "展示商家真实素材").slice(0, 240),
      caption: String(shot.caption || shot.subtitle || "").slice(0, 100),
      narration: String(rawNarration || "").slice(0, 180),
      seconds: Math.max(1, Math.min(60, Number(rawSeconds) || 1)),
      duration_seconds: Math.max(1, Math.min(60, Number(rawSeconds) || 1)),
      assetIndex,
      asset_index: assetIndex,
      shot_size: ["wide", "medium", "close_up", "detail"].includes(rawShotSize) ? rawShotSize : "medium",
      story_beat: ["hook", "setup", "reveal", "detail", "proof", "experience", "atmosphere", "trust", "cta"].includes(rawStoryBeat) ? rawStoryBeat : (index === 0 ? "hook" : index === mediaCount - 1 ? "cta" : "detail"),
      transition_out: ["cut", "crossfade"].includes(rawTransition) ? rawTransition : "cut",
      motion: ["push_in","pull_out","pan_left_to_right","pan_right_to_left","tilt_up","tilt_down","cinematic_push_in","cinematic_pull_out","reveal_left_to_right","reveal_right_to_left","tilt_reveal_up","tilt_reveal_down"].includes(shot.motion) ? shot.motion : "",
      focus_x: Number.isFinite(Number(shot.focus_x ?? shot.focusX)) ? Math.max(0, Math.min(1, Number(shot.focus_x ?? shot.focusX))) : null,
      focus_y: Number.isFinite(Number(shot.focus_y ?? shot.focusY)) ? Math.max(0, Math.min(1, Number(shot.focus_y ?? shot.focusY))) : null
    };
  });
  for (let i = 0; i < mediaCount; i++) {
    if (!used.has(i)) shots.push({
      title: "场景展示 " + (i + 1),
      visual: "展示第 " + (i + 1) + " 张商家真实照片",
      caption: "",
      narration: "",
      seconds: 1,
      duration_seconds: 1,
      assetIndex: i,
      asset_index: i,
      role: "场景展示",
      shot_size: "medium",
      story_beat: i === 0 ? "hook" : i === mediaCount - 1 ? "cta" : "detail",
      motion: ""
    });
  }
  if (!shots.length) return [];
  const weights = shots.map(shot => Number.isFinite(shot.seconds) ? shot.seconds : 1);
  const weightTotal = weights.reduce((sum, value) => sum + value, 0) || shots.length;
  const remaining = Math.max(0, duration - shots.length);
  const exact = weights.map(value => remaining * value / weightTotal);
  const floors = exact.map(value => Math.floor(value));
  let leftover = remaining - floors.reduce((sum, value) => sum + value, 0);
  const order = exact.map((value, index) => ({ index, fraction: value - floors[index] }))
    .sort((a, b) => b.fraction - a.fraction);
  for (let i = 0; i < leftover; i++) floors[order[i].index]++;
  shots.forEach((shot, index) => { shot.seconds = 1 + floors[index]; });
  return shots;
}

function requestPath(event) {
  const context = event.requestContext || {};
  const http = context.http || {};
  let raw = String(event.path || event.rawPath || http.path || context.path || '/').split('?')[0];
  while (raw.length > 1 && raw.endsWith('/')) raw = raw.slice(0, -1);
  return raw || '/';
}

function videoJobTokenSecret(env = process.env) {
  return String(env.SN_VIDEO_JOB_TOKEN_SECRET || env.SN_TENCENT_SECRET_KEY || '').trim();
}
function signVideoJobToken(jobId, uid, env = process.env) {
  const secret = videoJobTokenSecret(env);
  if (!secret) throw new Error('视频任务安全密钥尚未配置');
  const payload = Buffer.from(JSON.stringify({
    job_id: String(jobId),
    uid: String(uid),
    expires_at: Date.now() + 24 * 60 * 60 * 1000
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return payload + '.' + signature;
}
function verifyVideoJobToken(token, uid, env = process.env) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const secret = videoJobTokenSecret(env);
  if (!secret) return null;
  const expected = crypto.createHmac('sha256', secret).update(parts[0]).digest();
  let actual;
  let payloadBuffer;
  try {
    actual = Buffer.from(parts[1], 'base64url');
    payloadBuffer = Buffer.from(parts[0], 'base64url');
  } catch { return null; }
  // Reject non-canonical base64url spellings. Different trailing pad bits can
  // decode to the same bytes and otherwise make a tampered token look valid.
  if (actual.toString('base64url') !== parts[1] ||
      payloadBuffer.toString('base64url') !== parts[0] ||
      actual.length !== expected.length ||
      !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const payload = JSON.parse(payloadBuffer.toString('utf8'));
    const jobId = String(payload.job_id || '');
    if (String(payload.uid || '') !== String(uid || '') ||
        !Number.isFinite(payload.expires_at) || payload.expires_at <= Date.now() ||
        !/^[A-Za-z0-9_.-]{6,128}$/.test(jobId)) return null;
    return jobId;
  } catch {
    return null;
  }
}

function headerValue(headers, name) {
  const target = name.toLowerCase();
  const key = Object.keys(headers || {}).find(item => item.toLowerCase() === target);
  return key ? String(headers[key] || '') : '';
}

async function authenticatedIdentity(event) {
  const parts = headerValue(event.headers, 'authorization').trim().split(' ');
  const token = parts.length >= 2 && parts[0].toLowerCase() === 'bearer' ? parts.slice(1).join(' ') : '';
  return verifyCloudBaseAccessToken(token);
}

// TIIA remains configured but disabled until its separate Tencent service activation is confirmed.
function providerConfiguration() {
  const tokenHubKey = process.env.SN_DIRECTOR_API_KEY || process.env.SN_AI_API_KEY || process.env.TOKENHUB_API_KEY;
  const tencentImageConfigured = Boolean(
    (process.env.SN_TENCENT_SECRET_ID || process.env.TCB_SECRET_ID) &&
    (process.env.SN_TENCENT_SECRET_KEY || process.env.TCB_SECRET_KEY)
  );
  const tencentImageEnabled = tencentImageConfigured &&
    String(process.env.SN_TENCENT_TIIA_ENABLED || '').toLowerCase() === 'true';
  const atlasVideoConfigured = Boolean(process.env.SN_ATLAS_API_KEY && process.env.SN_ATLAS_VIDEO_MODEL &&
    (process.env.SN_VIDEO_JOB_TOKEN_SECRET || process.env.SN_TENCENT_SECRET_KEY || process.env.TCB_SECRET_KEY));
  const requestedVideoProvider = String(process.env.SN_VIDEO_PROVIDER || '').trim().toLowerCase();
  const videoProvider = requestedVideoProvider || (atlasVideoConfigured ? 'atlas_cloud' : 'tencent_hunyuan');
  const atlasVideoEnabled = videoProvider === 'atlas_cloud' && atlasVideoConfigured;
  const tencentVideoEnabled = videoProvider === 'tencent_hunyuan' && tencentImageConfigured;
  return {
    director: Boolean(tokenHubKey),
    upscale: tencentImageEnabled,
    upscaleConfigured: tencentImageConfigured,
    atlasVideoConfigured,
    atlasVideoEnabled,
    videoProvider,
    imageToVideo: atlasVideoEnabled || tencentVideoEnabled,
    vision: Boolean(getVisionConfig(process.env)),
    tts: tencentImageConfigured
  };
}

exports.main = async (event = {}) => {
  const method = String(event.httpMethod || event.requestContext?.http?.method || event.method || "POST").toUpperCase();
  const path = requestPath(event);

  const headers = event.headers || {};
  const originKey = Object.keys(headers).find(key => key.toLowerCase() === "origin");
  const origin = originKey ? String(headers[originKey]) : "";
  if (origin && !allowedOrigins.has(origin)) return json(403, { error: "origin_not_allowed" });
  if (method === "OPTIONS") return json(204, {}, origin);

  if (method === 'GET' && path.endsWith('/v1/voices')) {
    return json(200, { success: true, voices: getTencentVoiceCatalog() }, origin);
  }

  if (method === 'POST' && path.endsWith('/v1/tts')) {
    // Native APK requests may omit Origin; the verified CloudBase user session below remains mandatory.
    const body = readBody(event);
    if (!body) return json(400, { error: 'invalid_json' }, origin);
    const identity = await authenticatedIdentity(event);
    if (!identity) return json(401, { error: 'unauthorized', message: 'CloudBase 登录态无效或已过期' }, origin);
    const ip = headerValue(headers, 'x-forwarded-for') || headerValue(headers, 'x-real-ip') || 'unknown';
    if (!allowRequest('ip:' + ip) || !allowRequest('user:' + identity.uid)) return json(429, { error: 'rate_limited' }, origin);
    try {
      const result = await synthesizeTencentTts({ text: body.text, voice: body.voice, env: process.env });
      return json(200, result, origin);
    } catch (error) {
      return json(502, { error: 'tts_generation_failed', message: String(error.message || error).slice(0, 220) }, origin);
    }
  }

  if (method === "GET" && path.endsWith('/v1/providers')) {
    const ready = providerConfiguration();
    return json(200, {
      success: true,
      providers: {
        director_llm: { configured: ready.director, enabled: ready.director, provider: '腾讯云 TokenHub', model: process.env.SN_DIRECTOR_MODEL || process.env.SN_AI_MODEL || 'hy4-flash' },
        upscale: { configured: ready.upscaleConfigured, enabled: ready.upscale, provider: '腾讯云图像处理', model: 'EnhanceImage', reason: ready.upscale ? '' : '腾讯云 TIIA EnhanceImage 尚未在控制台启用' },
        vision_analysis: { configured: ready.vision, enabled: ready.vision, provider: process.env.SN_VISION_PROVIDER || 'Tencent TokenHub Vision', model: process.env.SN_VISION_MODEL || null, reason: ready.vision ? '' : '尚未配置视觉模型 SN_VISION_MODEL' },
        image_to_video: {
          configured: ready.imageToVideo, enabled: ready.imageToVideo,
          provider: ready.videoProvider === 'atlas_cloud' ? 'Atlas Cloud' : '腾讯云混元生视频',
          model: ready.videoProvider === 'atlas_cloud' ? (process.env.SN_ATLAS_VIDEO_MODEL || '') : 'SubmitImageToVideoGeneralJob',
          available_models: ready.videoProvider === 'atlas_cloud'
            ? String(process.env.SN_ATLAS_VIDEO_MODELS || process.env.SN_ATLAS_VIDEO_MODEL || '').split(',').map(value => value.trim()).filter(Boolean).slice(0, 20)
            : ['SubmitImageToVideoGeneralJob']
        },
        tts: { configured: ready.tts, enabled: ready.tts, provider: '腾讯云语音合成', model: 'TextToVoice' }
      }
    }, origin);
  }

  if (method === "GET" && path.endsWith('/v1/capabilities')) {
    const ready = providerConfiguration();
    return json(200, {
      success: true,
      image_to_video: ready.imageToVideo,
      image_to_video_engine: ready.imageToVideo
        ? (ready.videoProvider === 'atlas_cloud' ? 'Atlas Cloud 多模型异步视频 API' : '腾讯云混元生视频 API') : null,
      image_to_video_provider: ready.imageToVideo ? ready.videoProvider : null,
      video_model_catalog: ready.videoProvider === 'atlas_cloud'
        ? String(process.env.SN_ATLAS_VIDEO_MODELS || process.env.SN_ATLAS_VIDEO_MODEL || '').split(',').map(value => value.trim()).filter(Boolean).slice(0, 20)
        : [],
      video_vision: ready.vision,
      video_vision_reason: ready.vision ? '视觉模型已配置，仍需真实素材验收' : '尚未配置 SN_VISION_MODEL 或视觉模型密钥',
      image_to_video_reason: ready.imageToVideo
        ? (ready.videoProvider === 'atlas_cloud'
          ? 'Atlas Cloud 模型已配置；生成能力仍需真实任务验证'
          : '腾讯云凭证已配置，但不代表混元实时资源可用；以实际任务提交与查询结果为准')
        : '尚未配置已启用的视频生成引擎',
      provider_slots: {
        vision_analysis: {
          configured: ready.vision, enabled: ready.vision,
          status: ready.vision ? 'configured_unverified' : 'not_configured',
          provider: process.env.SN_VISION_PROVIDER || 'Tencent TokenHub Vision',
          model: process.env.SN_VISION_MODEL || null,
          reason: ready.vision ? '视觉模型已配置；请通过真实素材验证结果' : '尚未配置视觉模型'
        },
        image_to_video: {
          configured: ready.imageToVideo,
          enabled: ready.imageToVideo,
          status: ready.imageToVideo ? 'configured_unverified' : 'not_configured',
          provider: ready.videoProvider === 'atlas_cloud' ? 'Atlas Cloud' : '腾讯云混元生视频',
          model: ready.videoProvider === 'atlas_cloud' ? (process.env.SN_ATLAS_VIDEO_MODEL || null) : 'SubmitImageToVideoGeneralJob',
          reason: ready.imageToVideo
            ? (ready.videoProvider === 'atlas_cloud' ? 'Atlas Cloud 已配置；仍需真实任务验收' : '腾讯云凭证已配置；实时资源容量与任务权限须以实际任务结果为准')
            : '尚未配置已启用的视频生成引擎'
        }
      }
    }, origin);
  }

  if (method === "GET" && (path === '/' || path.endsWith('/health') || path.endsWith('/sn-agent-ai'))) return json(200, {
    success: true,
    service: "sn-agent-cloudbase-ai",
    status: "ready",
    engine: '腾讯云 TTS TextToVoice',
    authentication: "cloudbase-user-session",
    modelConfigured: Boolean(process.env.SN_DIRECTOR_API_KEY || process.env.SN_AI_API_KEY || process.env.TOKENHUB_API_KEY)
  }, origin);

  if (method === 'POST' && path.endsWith('/v1/images/upscale')) {
    if (!providerConfiguration().upscale) {
      return json(503, { error: 'image_upscale_not_enabled', message: '腾讯云 TIIA EnhanceImage 尚未在控制台启用，已保留原图继续制作' }, origin);
    }
    // Native APK requests may omit Origin; the verified CloudBase user session below remains mandatory.
    const body = readBody(event);
    if (!body) return json(400, { error: 'invalid_json' }, origin);
    const identity = await authenticatedIdentity(event);
    if (!identity) return json(401, { error: 'unauthorized', message: 'CloudBase 登录态无效或已过期' }, origin);
    const ip = headerValue(headers, 'x-forwarded-for') || headerValue(headers, 'x-real-ip') || 'unknown';
    if (!allowRequest('ip:' + ip) || !allowRequest('user:' + identity.uid)) return json(429, { error: 'rate_limited' }, origin);
    try {
      const result = await upscaleImageWithTencentTiia({
        dataUrl: body.image_data_url || body.data_url,
        env: process.env
      });
      return json(200, { success: true, data_url: result.dataUrl, task_id: result.task_id }, origin);
    } catch (error) {
      return json(502, { error: 'image_upscale_failed', message: String(error.message || error).slice(0, 220) }, origin);
    }
  }

  if (method === 'POST' && path.endsWith('/v1/video/vision')) {
    const body = readBody(event);
    if (!body) return json(400, { error: 'invalid_json' }, origin);
    if (JSON.stringify(body).length > 12000000) return json(413, { error: 'vision_payload_too_large', message: '视觉分析素材总量超过12MB' }, origin);
    const identity = await authenticatedIdentity(event);
    if (!identity) return json(401, { error: 'unauthorized', message: 'CloudBase 登录态无效或已过期' }, origin);
    const ip = headerValue(headers, 'x-forwarded-for') || headerValue(headers, 'x-real-ip') || 'unknown';
    if (!allowRequest('ip:' + ip) || !allowRequest('user:' + identity.uid)) return json(429, { error: 'rate_limited' }, origin);
    if (!providerConfiguration().vision) {
      return json(503, { error: 'vision_not_configured', message: '尚未配置视觉模型；请在服务端设置 SN_VISION_MODEL 和视觉模型密钥' }, origin);
    }
    try {
      const task = String(body.task || '');
      const result = task === 'generated_clip_quality'
        ? await analyzeGeneratedClipQuality({
            sourceImageDataUrl: body.source_image_data_url,
            keyframes: body.keyframes,
            timestamps: body.timestamps_seconds,
            durationSeconds: body.duration_seconds,
            shotContext: body.shot_context,
            env: process.env
          })
        : task === 'reference_video'
          ? await analyzeReferenceVideoKeyframes({
              keyframes: body.keyframes,
              timestamps: body.timestamps_seconds,
              durationSeconds: body.duration_seconds,
              env: process.env
            })
          : null;
      if (!result) return json(400, { error: 'unsupported_vision_task', message: '不支持的视频视觉分析任务' }, origin);
      return json(200, result, origin);
    } catch (error) {
      return json(error.statusCode || 502, {
        error: 'video_vision_failed',
        message: String(error.message || error).slice(0, 220)
      }, origin);
    }
  }

  if (method === 'POST' && path.endsWith('/v1/video/generate')) {
    // Native APK requests may omit Origin; the verified CloudBase user session below remains mandatory.
    const body = readBody(event);
    if (!body) return json(400, { error: 'invalid_json' }, origin);
    const identity = await authenticatedIdentity(event);
    if (!identity) return json(401, { error: 'unauthorized', message: 'CloudBase 登录态无效或已过期' }, origin);
    const ip = headerValue(headers, 'x-forwarded-for') || headerValue(headers, 'x-real-ip') || 'unknown';
    if (!allowRequest('ip:' + ip) || !allowRequest('user:' + identity.uid)) return json(429, { error: 'rate_limited' }, origin);
    try {
      const ready = providerConfiguration();
      if (!ready.imageToVideo) return json(503, { error: 'image_to_video_not_configured', message: '尚未配置可用的视频生成引擎' }, origin);
      const result = ready.videoProvider === 'atlas_cloud'
        ? await submitAtlasImageToVideo({
            dataUrl: body.image_data_url || body.data_url,
            prompt: body.prompt,
            model: body.model,
            orientation: body.orientation || 'portrait',
            env: process.env
          })
        : await submitHunyuanImageToVideo({
            dataUrl: body.image_data_url || body.data_url,
            prompt: body.prompt,
            env: process.env
          });
      const tokenTaskId = ready.videoProvider === 'atlas_cloud' ? 'atlas__' + result.task_id : result.task_id;
      const jobToken = signVideoJobToken(tokenTaskId, identity.uid);
      return json(202, {
        success: true,
        job_id: jobToken,
        status: 'queued',
        provider: result.provider,
        request_id: result.request_id
      }, origin);
    } catch (error) {
      return json(502, { error: 'image_to_video_submit_failed', message: String(error.message || error).slice(0, 220) }, origin);
    }
  }

  const jobPrefix = '/v1/video/jobs/';
  const jobPosition = path.lastIndexOf(jobPrefix);
  const jobTail = jobPosition >= 0 ? path.slice(jobPosition + jobPrefix.length) : '';
  const resultRequested = jobTail.endsWith('/result');
  const jobId = resultRequested ? jobTail.slice(0, -7) : jobTail;
  const validJobPath = /^[A-Za-z0-9_.-]{6,256}$/.test(jobId);
  if (method === 'GET' && jobPosition >= 0 && validJobPath) {
    const identity = await authenticatedIdentity(event);
    if (!identity) return json(401, { error: 'unauthorized', message: 'CloudBase 登录态无效或已过期' }, origin);
    const providerJobId = verifyVideoJobToken(jobId, identity.uid);
    if (!providerJobId) return json(404, { error: 'video_job_not_found', message: '视频任务不存在、已过期或无权访问' }, origin);
    try {
      const isAtlasJob = providerJobId.startsWith('atlas__');
      const rawProviderJobId = isAtlasJob ? providerJobId.slice('atlas__'.length) : providerJobId;
      if (resultRequested) {
        if (isAtlasJob) {
          const result = await getAtlasVideoResult({ jobId: rawProviderJobId, env: process.env });
          return json(200, result, origin);
        }
        const status = await describeHunyuanImageToVideo({ jobId: rawProviderJobId, env: process.env });
        if (status.status !== 'succeeded') {
          return json(status.status === 'failed' ? 502 : 409, {
            error: status.status === 'failed' ? 'video_generation_failed' : 'video_not_ready',
            status: status.status,
            message: status.error?.message || '视频仍在生成中'
          }, origin);
        }
        const videoUrl = status.videos?.[0]?.url;
        if (!videoUrl) return json(502, { error: 'video_result_missing' }, origin);
        const result = await downloadHunyuanVideo({ url: videoUrl });
        return json(200, { success: true, video_url: result.video_url }, origin);
      }
      const result = isAtlasJob
        ? await describeAtlasImageToVideo({ jobId: rawProviderJobId, env: process.env })
        : await describeHunyuanImageToVideo({ jobId: rawProviderJobId, env: process.env });
      return json(200, result, origin);
    } catch (error) {
      return json(502, { error: 'image_to_video_query_failed', message: String(error.message || error).slice(0, 220) }, origin);
    }
  }

  if (method !== "POST") return json(405, { error: "method_not_allowed" }, origin);
  if (!(path === "/" || path.endsWith("/sn-agent-ai") || path.endsWith("/v1/director/generate")) ) return json(404, { error: "route_not_found" }, origin);
  // Native APK requests may omit Origin; the verified CloudBase user session below remains mandatory.
  const body = readBody(event);
  if (!body) return json(400, { error: "invalid_json", message: "请求内容不是有效 JSON" }, origin);
  const shop = String(body.shop || "").slice(0, 80);
  const industry = String(body.industry || "其他门店").slice(0, 40);
  const selling = String(body.selling || "").slice(0, 500);
  const audience = String(body.audience || "").slice(0, 300);
  const action = String(body.action || "").slice(0, 200);
  const requirements = String(body.requirements || "").slice(0, 1500);
  const creativeDirection = String(body.creativeDirection || "").slice(0, 6000);
  const duration = [30, 45, 60].includes(Number(body.duration)) ? Number(body.duration) : 30;
  const media = Array.isArray(body.media) ? body.media.slice(0, 30) : [];
  if (media.length < 1 || media.length > 30) return json(400, { error: "media_count_invalid", message: "请上传 1–30 张商家照片或素材" }, origin);
  let totalMediaSize = 0;
  for (let i = 0; i < media.length; i++) {
    const dataUrl = String((media[i] || {}).dataUrl || "");
    if (!/^data:image\/(jpeg|png|webp);base64,/i.test(dataUrl) || dataUrl.length > 1800000) {
      return json(400, { error: "invalid_media", index: i, message: "图片帧格式不支持或超过大小限制" }, origin);
    }
    totalMediaSize += dataUrl.length;
  }
  if (totalMediaSize > 14000000) return json(413, { error: "payload_too_large", message: "素材总量过大，请减少上传素材数量" }, origin);
  const authorizationKey = Object.keys(headers).find(key => key.toLowerCase() === "authorization");
  const authorization = authorizationKey ? String(headers[authorizationKey] || '') : '';
  const bearer = /^Bearer\s+(.+)$/i.exec(authorization);
  const identity = await verifyCloudBaseAccessToken(bearer?.[1] || '');
  if (!identity) return json(401, { error: "unauthorized", message: "CloudBase 登录态无效或已过期，请刷新页面后重试" }, origin);
  const ipKey = Object.keys(headers).find(key => ["x-forwarded-for", "x-real-ip", "x-client-ip"].includes(key.toLowerCase()));
  const clientIp = ipKey ? String(headers[ipKey]) : "unknown";
  if (!allowRequest("ip:" + clientIp) || !allowRequest("user:" + identity.uid)) {
    return json(429, { error: "rate_limited", message: "请求过于频繁，请稍后再试" }, origin);
  }
  const apiKey = process.env.SN_DIRECTOR_API_KEY || process.env.SN_AI_API_KEY || process.env.TOKENHUB_API_KEY;
  if (!apiKey) return json(503, { error: "ai_not_configured", message: "尚未配置模型服务 API Key；自托管模型可设置 SN_AI_BASE_URL 与 SN_AI_API_KEY" }, origin);
  const baseUrl = process.env.SN_DIRECTOR_BASE_URL || process.env.SN_AI_BASE_URL || process.env.TOKENHUB_BASE_URL || "https://tokenhub.tencentmaas.com/v1";
  const model = process.env.SN_DIRECTOR_MODEL || process.env.SN_AI_MODEL || process.env.TOKENHUB_MODEL || "hy4-flash";
  const provider = process.env.SN_DIRECTOR_PROVIDER || process.env.SN_AI_PROVIDER || ((process.env.SN_DIRECTOR_BASE_URL || process.env.SN_AI_BASE_URL) ? "Self-hosted OpenAI-compatible model" : "Tencent Cloud TokenHub");
  const content = [{
    type: "text",
    text: "你是专业的中国本地商家短视频导演。只根据商家文字和真实素材生成可执行的竖屏短视频脚本。不得臆造价格、销量、资质、效果、地址、顾客评价或不存在的商品。素材无法确认的内容写“需商家确认”。\n" +
      "商家名称：" + shop + "\n行业：" + industry + "\n主推产品/卖点：" + selling + "\n目标客户：" + audience + "\n行动引导：" + action + "\n时长：" + duration + "秒\n必须遵守：" + requirements + "\n" +
      "导演执行标准：" + (creativeDirection ? creativeDirection + "\n" : "") +
      "请逐张观察全部图片/视频抽帧，识别门头、环境、产品、菜品、客房、服务等真实内容。第一张素材固定作为开场门头/店铺亮相，第一镜头 assetIndex 必须为 0；其余素材根据场景逻辑安排，形成开场介绍、环境展示、核心产品或空间、特色细节、结尾引导的连贯宣传故事。行业顺序参考：酒店民宿优先“门头/外观→大堂或公共环境→客房整体→床品/卫浴/设施细节→预订引导”；餐饮美食优先“门头→用餐环境→招牌菜→食材或制作细节→到店引导”。其他行业按真实素材内容编排；若缺少某类素材就跳过，不得虚构。每张素材恰好使用一次，不得遗漏或重复；不得把酒店客房放在门头开场之前。不要为素材编造内容。输出严格 JSON，不要 Markdown，结构：{ \"script\":\"完整中文旁白文案\", \"shots\":[{\"title\":\"镜头标题\",\"visual\":\"对应素材画面与运镜\",\"caption\":\"屏幕短字幕\",\"narration\":\"本镜头单独朗读的中文旁白\",\"seconds\":整数秒,\"assetIndex\":0}] }。每个镜头还必须输出 shot_size、story_beat、motion、transition_out、focus_x、focus_y；shot_size只能是wide/medium/close_up/detail，story_beat使用hook/setup/reveal/detail/proof/experience/atmosphere/trust/cta，motion必须使用支持的运镜枚举，transition_out只能是cut或crossfade。每个镜头都必须有 narration 字段，按本镜头时长写适量口语旁白；所有镜头 narration 按顺序拼接后应与 script 内容一致，不要在不同镜头重复同一句。shots数量必须为" + media.length + "个，每张素材恰好对应一个镜头；所有镜头秒数之和必须等于" + duration + "秒。旁白长度应匹配视频时长：30秒约90至130个汉字，45秒约130至190个汉字，60秒约180至250个汉字；先讲门店，再讲环境，再讲核心产品/客房/服务，最后自然引导到店或咨询。assetIndex必须是0到" + (media.length - 1) + "之间不重复的整数。字幕短而自然，旁白口语化，禁止营销夸张词。"
  }];
  for (let i = 0; i < media.length; i++) {
    content.push({ type: "text", text: "素材 " + i + "（" + String(media[i].name || "上传素材").slice(0, 80) + "）：" });
    content.push({ type: "image_url", image_url: { url: media[i].dataUrl, detail: "low" } });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 50000);
  try {
    const response = await fetch(baseUrl.replace(/\/$/, "") + "/chat/completions", {
      method: "POST",
      headers: { "Authorization": "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content }],
        temperature: 0.6,
        max_tokens: 7000,
        enable_thinking: false
      }),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = data.error?.message || data.message || "AI 模型服务请求失败";
      return json(response.status === 429 ? 429 : 502, { error: "model_request_failed", message: String(message).slice(0, 240) }, origin);
    }
    const modelText = extractResponseText(data);
    if (!modelText.trim()) {
      const responseShape = {
        topLevelKeys: Object.keys(data || {}).slice(0, 20),
        hasChoices: Array.isArray(data?.choices) && data.choices.length > 0,
        hasOutput: Array.isArray(data?.output) && data.output.length > 0,
        finishReason: String(data?.choices?.[0]?.finish_reason || "").slice(0, 40)
      };
      return json(502, { error: "model_empty_content", message: "腾讯云模型响应中没有可解析的文本内容", diagnostics: responseShape }, origin);
    }
    const result = parseModelJson(modelText);
    const modelShots = Array.isArray(result?.shots) ? result.shots
      : Array.isArray(result?.storyboard) ? result.storyboard
      : Array.isArray(result?.scenes) ? result.scenes : null;
    const sourceScript = [result?.script, result?.voiceover, result?.narration]
      .find(value => typeof value === "string" && value.trim());
    if (!modelShots) {
      return json(502, { error: "invalid_model_result", message: "模型输出缺少脚本分镜数组（shots/storyboard/scenes）" }, origin);
    }
    const shots = normalizeShotNarrations(normalizeShots(modelShots, duration, media.length), duration);
    if (!shots.length) return json(502, { error: "invalid_model_result", message: "模型没有返回可用镜头" }, origin);
    const hasCompleteShotNarration = shots.every(shot => String(shot.narration || "").trim());
    if (!sourceScript && !hasCompleteShotNarration) {
      return json(502, { error: "invalid_model_result", message: "模型输出缺少可用旁白文案" }, origin);
    }
    const script = hasCompleteShotNarration
      ? shots.map(shot => shot.narration).join("")
      : normalizeNarration(sourceScript, duration);
    return json(200, {
      success: true,
      provider,
      model,
      script,
      shots,
      storyboard: shots.map(shot => ({
        asset_index: shot.assetIndex,
        role: shot.role,
        caption: shot.caption,
        narration: shot.narration,
        shot_size: shot.shot_size,
        story_beat: shot.story_beat,
        motion: shot.motion,
        transition_out: shot.transition_out,
        focus_x: shot.focus_x,
        focus_y: shot.focus_y,
        duration_seconds: shot.seconds,
        tip: shot.visual
      }))
    }, origin);
  } catch (error) {
    return json(502, { error: "ai_provider_error", message: error.name === "AbortError" ? "模型响应超时，请稍后重试" : String(error.message || error).slice(0, 240) }, origin);
  } finally {
    clearTimeout(timer);
  }
};
