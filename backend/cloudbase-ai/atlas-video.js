'use strict';

const ATLAS_BASE = 'https://api.atlascloud.ai';

function atlasConfig(env = process.env) {
  const apiKey = String(env.SN_ATLAS_API_KEY || '').trim();
  const defaultModel = String(env.SN_ATLAS_VIDEO_MODEL || '').trim();
  const models = String(env.SN_ATLAS_VIDEO_MODELS || defaultModel)
    .split(',').map(value => value.trim()).filter(Boolean);
  if (!apiKey || !defaultModel) throw new Error('Atlas Cloud 视频服务尚未配置 API Key 或默认模型');
  if (!models.includes(defaultModel)) models.unshift(defaultModel);
  return { apiKey, defaultModel, models: [...new Set(models)].slice(0, 20) };
}

function parseImageDataUrl(value) {
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(String(value || ''));
  if (!match) throw new Error('Atlas Cloud 图生视频只接受 JPG、PNG 或 WebP Base64 图片');
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > 20 * 1024 * 1024) throw new Error('Atlas Cloud 输入图片为空或超过20MB');
  return { buffer, mime: 'image/' + match[1].toLowerCase() };
}

function atlasJobId(value) {
  const id = String(value || '').trim();
  if (!/^[A-Za-z0-9_.-]{1,128}$/.test(id)) throw new Error('Atlas Cloud 没有返回有效任务编号');
  return id;
}

async function atlasRequest(path, { apiKey, method = 'GET', body, signal, fetchImpl = globalThis.fetch } = {}) {
  const response = await fetchImpl(ATLAS_BASE + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + apiKey,
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: signal || AbortSignal.timeout(60000),
    redirect: 'error'
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = payload?.error?.message || payload?.message || payload?.detail || response.status;
    throw new Error('Atlas Cloud 请求失败：' + String(detail).slice(0, 220));
  }
  if (!payload || typeof payload !== 'object') throw new Error('Atlas Cloud 返回了无效 JSON');
  return payload;
}

async function submitAtlasImageToVideo({ dataUrl, prompt, model, orientation = 'portrait', env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const config = atlasConfig(env);
  const image = parseImageDataUrl(dataUrl);
  const text = String(prompt || '').trim().slice(0, 2000);
  if (text.length < 8) throw new Error('Atlas Cloud 视频提示词至少需要8个字符');
  if (!['portrait', 'landscape'].includes(orientation)) throw new Error('视频方向只支持竖屏或横屏');
  const selectedModel = String(model || config.defaultModel).trim();
  if (!config.models.includes(selectedModel)) throw new Error('所选视频模型不在服务端允许列表中');

  const form = new FormData();
  form.append('file', new Blob([image.buffer], { type: image.mime }), 'sn-source.' + image.mime.split('/')[1]);
  const uploadResponse = await fetchImpl(ATLAS_BASE + '/api/v1/model/uploadMedia', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + config.apiKey, Accept: 'application/json' },
    body: form,
    signal: AbortSignal.timeout(120000),
    redirect: 'error'
  });
  const upload = await uploadResponse.json().catch(() => null);
  if (!uploadResponse.ok) {
    const detail = upload?.error?.message || upload?.message || upload?.detail || uploadResponse.status;
    throw new Error('Atlas Cloud 素材上传失败：' + String(detail).slice(0, 200));
  }
  const imageUrl = String(upload?.url || upload?.data?.url || '').trim();
  let parsedUrl;
  try { parsedUrl = new URL(imageUrl); } catch { throw new Error('Atlas Cloud 没有返回有效的素材地址'); }
  if (parsedUrl.protocol !== 'https:' || parsedUrl.username || parsedUrl.password) {
    throw new Error('Atlas Cloud 素材地址必须是安全 HTTPS 地址');
  }

  const result = await atlasRequest('/api/v1/model/generateVideo', {
    apiKey: config.apiKey, method: 'POST', fetchImpl,
    body: { model: selectedModel, prompt: text, image_url: imageUrl }
  });
  const rawId = result?.data?.id || result?.id || result?.prediction_id;
  const taskId = atlasJobId(rawId);
  return { success: true, task_id: taskId, provider: 'Atlas Cloud', model: selectedModel };
}

async function describeAtlasImageToVideo({ jobId, env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const config = atlasConfig(env);
  const id = atlasJobId(jobId);
  const payload = await atlasRequest('/api/v1/model/prediction/' + encodeURIComponent(id), {
    apiKey: config.apiKey, fetchImpl
  });
  const data = payload.data || payload;
  const rawStatus = String(data.status || 'processing').toLowerCase();
  const outputs = Array.isArray(data.outputs) ? data.outputs : [];
  const first = outputs[0];
  const videoUrl = typeof first === 'string' ? first : String(first?.url || first?.video_url || '');
  const completed = rawStatus === 'completed' || rawStatus === 'succeeded';
  const status = completed && videoUrl ? 'succeeded'
    : rawStatus === 'failed' || rawStatus === 'timeout' || rawStatus === 'error' ? 'failed'
    : 'running';
  const error = data.error?.message || data.error || null;
  return {
    success: true, status, provider: 'Atlas Cloud', model: String(data.model || config.defaultModel),
    error: error ? { message: String(error).slice(0, 240) } : null,
    videos: videoUrl ? [{ url: videoUrl }] : []
  };
}

async function getAtlasVideoResult({ jobId, env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const result = await describeAtlasImageToVideo({ jobId, env, fetchImpl });
  if (result.status !== 'succeeded') throw new Error(result.error?.message || 'Atlas Cloud 视频仍在生成中');
  const videoUrl = String(result.videos?.[0]?.url || '').trim();
  let parsed;
  try { parsed = new URL(videoUrl); } catch { throw new Error('Atlas Cloud 已完成任务但没有返回有效视频地址'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password ||
      !(parsed.hostname === 'atlascloud.ai' || parsed.hostname.endsWith('.atlascloud.ai'))) {
    throw new Error('Atlas Cloud 视频结果地址不属于受信任的 Atlas Cloud CDN');
  }
  return { success: true, video_url: parsed.toString(), provider: 'Atlas Cloud' };
}

module.exports = {
  atlasConfig, parseImageDataUrl, submitAtlasImageToVideo,
  describeAtlasImageToVideo, getAtlasVideoResult
};
