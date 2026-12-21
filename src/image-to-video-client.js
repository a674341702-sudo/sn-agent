import { getAiServiceUrl } from './ai-service-client.js';
import { getCloudBaseAccessToken } from './cloudbase-storage-client.js';
import { imageBlobToDataUrl } from './image-data-url.js';
import { downloadTencentVideoBlob } from './android-media-saver.js';

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_PROMPT_LENGTH = 200;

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
      payload?.provider_slots?.image_to_video?.enabled === true,
    engine: typeof payload?.image_to_video_engine === 'string' ? payload.image_to_video_engine : null,
    reason: typeof payload?.image_to_video_reason === 'string' ? payload.image_to_video_reason : null,
    providerConfigured: payload?.provider_slots?.image_to_video?.configured === true,
    providerEnabled: payload?.provider_slots?.image_to_video?.enabled === true,
    providerStatus: typeof payload?.provider_slots?.image_to_video?.status === 'string'
      ? payload.provider_slots.image_to_video.status : 'unknown',
    provider: typeof payload?.provider_slots?.image_to_video?.provider === 'string'
      ? payload.provider_slots.image_to_video.provider : null,
    model: typeof payload?.provider_slots?.image_to_video?.model === 'string'
      ? payload.provider_slots.image_to_video.model : null,
    models: Array.isArray(payload?.video_model_catalog) ? payload.video_model_catalog.filter(value => typeof value === 'string').slice(0, 20) : [],
    provider: typeof payload?.image_to_video_provider === 'string' ? payload.image_to_video_provider : null,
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
  model = '',
  enabled = false,
  capabilities,
  fetchImpl = globalThis.fetch,
  config,
  signal,
  pollIntervalMs = 4000,
  maxWaitMs = 15 * 60 * 1000,
  getAccessToken = getCloudBaseAccessToken
} = {}) {
  if (enabled !== true) throw new Error('图片转视频尚未由用户明确启用');
  if (capabilities?.available !== true || capabilities?.providerConfigured !== true || capabilities?.providerEnabled !== true) {
    throw new Error('腾讯云混元图生视频能力尚未启用');
  }
  if (!isImageBlob(image)) throw new Error('图片转视频只支持 JPG、PNG 或 WebP 图片');
  
  if (image.size <= 0 || image.size > MAX_IMAGE_BYTES) throw new Error('腾讯混元图生视频输入图片不能超过20MB');
  const cleanPrompt = String(prompt || '').trim();
  if (cleanPrompt.length < 8) throw new Error('动态镜头提示词至少需要8个字符');
  if (!['portrait', 'landscape'].includes(orientation)) throw new Error('视频方向只支持竖屏或横屏');
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持网络请求');
  const endpoint = getAiServiceUrl('imageToVideo', config);
  if (!endpoint) throw new Error('腾讯云统一 AI 服务尚未配置');
  const accessToken = await getAccessToken();
  const dataUrl = await imageBlobToDataUrl(image, { forceJpeg: String(image.type || '').toLowerCase() === 'image/webp' });
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + accessToken
    },
    body: JSON.stringify({
      image_data_url: dataUrl,
      prompt: [...cleanPrompt].slice(0, 200).join(''),
      orientation,
      ...(String(model || '').trim() ? { model: String(model).trim().slice(0, 160) } : {}),
      resolution: '480p'
    }),
    signal,
    cache: 'no-store',
    credentials: 'omit'
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !(payload?.job_id || payload?.task_id)) {
    throw new Error(payload?.message || payload?.error || ('腾讯混元图生视频提交失败（HTTP ' + response.status + '）'));
  }
  const jobId = String(payload.job_id || payload.task_id).trim();
  if (!/^[a-zA-Z0-9_.-]{6,256}$/.test(jobId)) throw new Error('腾讯混元没有返回有效任务编号');

  const statusUrl = getAiServiceUrl('videoJob', config).replace('{job_id}', encodeURIComponent(jobId));
  const resultUrl = getAiServiceUrl('videoResult', config).replace('{job_id}', encodeURIComponent(jobId));
  const startedAt = Date.now();
  let completed = false;
  while (Date.now() - startedAt < maxWaitMs) {
    if (signal?.aborted) throw new Error('图生视频任务已取消');
    await new Promise(resolve => setTimeout(resolve, Math.max(1000, pollIntervalMs)));
    const statusResponse = await fetchImpl(statusUrl, {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + accessToken },
      signal,
      cache: 'no-store',
      credentials: 'omit'
    });
    const status = await statusResponse.json().catch(() => null);
    if (!statusResponse.ok) throw new Error(status?.message || ('查询腾讯混元视频任务失败（HTTP ' + statusResponse.status + '）'));
    if (status?.status === 'failed') {
      const detail = typeof status.error === 'string' ? status.error : status.error?.message || status.message;
      throw new Error(detail || '腾讯混元视频生成失败');
    }
    if (status?.status === 'completed' || status?.status === 'succeeded' || status?.status === 'DONE') {
      completed = true;
      break;
    }
  }
  if (!completed) throw new Error('腾讯混元图生视频任务等待超时，可稍后重新生成');

  const resultResponse = await fetchImpl(resultUrl, {
    method: 'GET',
    headers: { Accept: 'application/json', Authorization: 'Bearer ' + accessToken },
    signal,
    cache: 'no-store',
    credentials: 'omit'
  });
  const result = await resultResponse.json().catch(() => null);
  if (!resultResponse.ok || typeof result?.video_url !== 'string' ||
      !result.video_url.startsWith('https://')) {
    throw new Error(result?.message || result?.error || ('下载腾讯混元视频结果失败（HTTP ' + resultResponse.status + '）'));
  }
  // Android uses a native streaming downloader to avoid COS CORS restrictions
  // in WebView. Other platforms keep the normal fetch path.
  const downloaded = await downloadTencentVideoBlob(result.video_url, { fetchImpl, signal });
  const contentType = String(downloaded?.contentType || '').toLowerCase();
  if (contentType && !contentType.includes('video/mp4') && !contentType.includes('application/octet-stream')) {
    throw new Error('腾讯混元返回的文件不是 MP4 视频');
  }
  const blob = downloaded?.blob;
  if (!blob || blob.size < 1024 || blob.size > 80 * 1024 * 1024) {
    throw new Error('腾讯混元视频文件大小异常，已停止导入');
  }
  const signature = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  if (signature.length < 8 || signature[4] !== 0x66 || signature[5] !== 0x74 ||
      signature[6] !== 0x79 || signature[7] !== 0x70) {
    throw new Error('腾讯混元返回的文件不是有效 MP4，已停止导入');
  }
  return new File([blob], 'sn-ai-hero-shot.mp4', { type: 'video/mp4', lastModified: Date.now() });
}
