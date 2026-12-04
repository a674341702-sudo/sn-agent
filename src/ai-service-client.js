const SERVICE_PATHS = Object.freeze({
  health: '/health',
  capabilities: '/v1/capabilities',
  providers: '/v1/providers',
  director: '/v1/director/generate',
  mediaAnalysis: '/v1/media/analyze',
  mediaVision: '/v1/media/vision',
  videoVision: '/v1/video/vision',
  videoAnalysis: '/v1/video/analyze',
  voices: '/v1/voices',
  tts: '/v1/tts',
  music: '/v1/music/generate',
  imageToVideo: '/v1/video/generate',
  videoJob: '/v1/video/jobs/{job_id}',
  videoResult: '/v1/video/jobs/{job_id}/result',
  directorModel: '/v1/director/generate',
  imageGeneration: '/v1/images/generate',
  imageUpscale: '/v1/images/upscale',
  asr: '/v1/audio/transcriptions'
});

export function getAiServiceBaseUrl(config = globalThis.XIAOZHI_CONFIG) {
  const configured = config?.aiEndpoint || config?.ttsEndpoint;
  if (typeof configured !== 'string' || !configured.trim()) return '';
  const endpoint = configured.trim().replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new Error('统一 AI 服务地址配置不正确');
  }
  if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    throw new Error('统一 AI 服务必须使用 HTTPS');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('统一 AI 服务地址不能包含账号、密码、查询参数或片段');
  }
  return endpoint;
}

export function getDedicatedAiServiceUrl(service, config = globalThis.XIAOZHI_CONFIG) {
  const settings = config || {};
  const key = ({
    director: 'directorEndpoint',
    mediaAnalysis: 'mediaAnalysisEndpoint',
    mediaVision: 'mediaAnalysisEndpoint',
    videoVision: 'videoAnalysisEndpoint',
    videoAnalysis: 'videoAnalysisEndpoint',
    voices: 'ttsEndpoint',
    tts: 'ttsEndpoint',
    music: 'musicEndpoint'
  })[service];
  if (!key || typeof settings[key] !== 'string' || !settings[key].trim()) return '';
  const base = getAiServiceBaseUrl({ aiEndpoint: settings[key] });
  return base ? base + SERVICE_PATHS[service] : '';
}

export function getAiServiceUrl(service, config) {
  const path = SERVICE_PATHS[service];
  if (!path) throw new Error('未知的 AI 服务能力：' + String(service));
  const settings = config || globalThis.XIAOZHI_CONFIG || {};
  const serviceEndpoint = ({
    director: settings.directorEndpoint,
    mediaAnalysis: settings.mediaAnalysisEndpoint,
    mediaVision: settings.mediaAnalysisEndpoint,
    videoVision: settings.videoAnalysisEndpoint,
    videoAnalysis: settings.videoAnalysisEndpoint,
    voices: settings.ttsEndpoint,
    tts: settings.ttsEndpoint,
    music: settings.musicEndpoint
  })[service];
  // Keep speech synthesis isolated from GPU/video inference. A legacy
  // ttsEndpoint must never be treated as the image-to-video backend.
  const isSpeechService = service === 'voices' || service === 'tts';
  const base = serviceEndpoint
    ? getAiServiceBaseUrl({ aiEndpoint: serviceEndpoint })
    : isSpeechService
      ? getAiServiceBaseUrl({ aiEndpoint: settings.ttsEndpoint || settings.aiEndpoint })
      : getAiServiceBaseUrl({ aiEndpoint: settings.aiEndpoint });
  return base ? base + path : '';
}

export function getAiServiceContract() {
  return Object.freeze(Object.keys(SERVICE_PATHS));
}

export async function requestAiServiceJson(service, {
  method = 'POST',
  body,
  signal,
  fetchImpl = globalThis.fetch,
  config
} = {}) {
  const url = getAiServiceUrl(service, config);
  if (!url) throw new Error('统一 AI 服务尚未配置');
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持网络请求');
  const response = await fetchImpl(url, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal,
    cache: 'no-store',
    credentials: 'omit'
  });
  let payload = null;
  try { payload = await response.json(); } catch {}
  if (!response.ok) {
    const detail = payload?.detail || payload?.message || payload?.error;
    throw new Error(detail || ('AI 服务请求失败（HTTP ' + response.status + '）'));
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('AI 服务返回的数据格式不正确');
  }
  return payload;
}

/** Read safe provider readiness metadata. No secret values are returned. */
export function getAiProviderRegistry(options = {}) {
  return requestAiServiceJson('providers', { method: 'GET', ...options });
}

/** Read executable capabilities; configuration alone never implies availability. */
export function getAiCapabilities(options = {}) {
  return requestAiServiceJson('capabilities', { method: 'GET', ...options });
}
