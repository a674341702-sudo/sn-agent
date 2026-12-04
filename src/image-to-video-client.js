import { getAiServiceUrl } from './ai-service-client.js';

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_PROMPT_LENGTH = 2000;

function isImageBlob(file) {
  return file && typeof file.size === 'number' &&
    ['image/jpeg', 'image/png', 'image/webp'].includes(String(file.type || '').toLowerCase());
}

/**
 * Check the deployed service before exposing image-to-video generation.
 * This call never starts a GPU job.
 */
export async function getImageToVideoCapabilities({
  fetchImpl = globalThis.fetch,
  config,
  signal
} = {}) {
  const endpoint = getAiServiceUrl('capabilities', config);
  if (!endpoint) return { configured: false, available: false, engine: null };
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持网络请求');
  const response = await fetchImpl(endpoint, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
    cache: 'no-store',
    credentials: 'omit'
  });
  let payload = null;
  try { payload = await response.json(); } catch {}
  if (!response.ok) {
    throw new Error(payload?.detail?.message || payload?.detail || payload?.message || ('AI 能力检查失败（HTTP ' + response.status + '）'));
  }
  return {
    configured: true,
    available: payload?.success === true && payload?.image_to_video === true &&
      payload?.image_to_video_engine === 'wan2.2-ti2v-5b',
    engine: typeof payload?.image_to_video_engine === 'string' ? payload.image_to_video_engine : null,
    reason: typeof payload?.image_to_video_reason === 'string' ? payload.image_to_video_reason : null,
    providerConfigured: payload?.provider_slots?.image_to_video?.configured === true,
    providerStatus: typeof payload?.provider_slots?.image_to_video?.status === 'string'
      ? payload.provider_slots.image_to_video.status : 'unknown',
    provider: typeof payload?.provider_slots?.image_to_video?.provider === 'string'
      ? payload.provider_slots.image_to_video.provider : null,
    model: typeof payload?.provider_slots?.image_to_video?.model === 'string'
      ? payload.provider_slots.image_to_video.model : null,
    vramGb: Number.isFinite(Number(payload?.image_to_video_vram_gb))
      ? Number(payload.image_to_video_vram_gb) : null
  };
}

/**
 * Generate one short hero-shot clip. The caller must explicitly opt in and
 * pass a positive capability check; no automatic paid/hosted fallback exists.
 */
export async function generateImageToVideoClip({
  image,
  prompt,
  orientation = 'portrait',
  enabled = false,
  capabilities,
  fetchImpl = globalThis.fetch,
  config,
  signal
} = {}) {
  if (enabled !== true) throw new Error('图片转视频尚未由用户明确启用');
  if (capabilities?.available !== true || capabilities?.engine !== 'wan2.2-ti2v-5b') {
    throw new Error('当前 AI 服务没有报告 Wan 2.2 图片转视频能力');
  }
  if (!isImageBlob(image)) throw new Error('图片转视频只支持 JPG、PNG 或 WebP 图片');
  if (image.size <= 0 || image.size > MAX_IMAGE_BYTES) throw new Error('图片为空或超过20MB，请先压缩');
  const cleanPrompt = String(prompt || '').trim();
  if (cleanPrompt.length < 8 || cleanPrompt.length > MAX_PROMPT_LENGTH) {
    throw new Error('动态镜头提示词长度必须为8到2000个字符');
  }
  if (!['portrait', 'landscape'].includes(orientation)) throw new Error('视频方向只支持竖屏或横屏');
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持网络请求');
  const endpoint = getAiServiceUrl('imageToVideo', config);
  if (!endpoint) throw new Error('统一 AI 服务尚未配置');

  const form = new FormData();
  form.append('image', image, image.name || 'merchant-source.jpg');
  form.append('prompt', cleanPrompt);
  form.append('orientation', orientation);
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { Accept: 'video/mp4' },
    body: form,
    signal,
    cache: 'no-store',
    credentials: 'omit'
  });
  if (!response.ok) {
    let detail = '';
    try {
      const payload = await response.json();
      detail = payload?.detail?.message || payload?.detail || payload?.message || payload?.error || '';
    } catch {}
    throw new Error(detail || ('图片转视频失败（HTTP ' + response.status + '）'));
  }
  const contentType = (response.headers?.get?.('content-type') || '').toLowerCase();
  if (!contentType.includes('video/mp4')) throw new Error('图片转视频服务没有返回 MP4 视频');
  const blob = await response.blob();
  if (!blob || blob.size < 1024 || blob.size > 250 * 1024 * 1024) {
    throw new Error('图片转视频返回文件大小异常，已停止导入');
  }
  return new File([blob], 'sn-ai-hero-shot.mp4', { type: 'video/mp4', lastModified: Date.now() });
}
