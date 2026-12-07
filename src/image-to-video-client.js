import { getAiServiceUrl } from './ai-service-client.js';
import { getCloudBaseAccessToken } from './cloudbase-storage-client.js';

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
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
    vramGb: Number.isFinite(Number(payload?.image_to_video_vram_gb))
      ? Number(payload.image_to_video_vram_gb) : null
  };
}

/**
 * Generate one short hero-shot clip. The caller must explicitly opt in and
 * pass a positive capability check; no automatic paid/hosted fallback exists.
 */
async function imageFileToDataUrl(file) {
  if (typeof FileReader === 'function') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取图生视频素材失败'));
      reader.onload = () => typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('图生视频素材格式不正确'));
      reader.readAsDataURL(file);
    });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  if (typeof btoa !== 'function') throw new Error('当前设备不支持图片 Base64 编码');
  return 'data:' + file.type + ';base64,' + btoa(binary);
}

/**
 * Submit one first-frame clip to Tencent Hunyuan Video and retrieve its MP4.
 * The CloudBase gateway keeps Tencent credentials server-side.
 */
export async function generateImageToVideoClip({
  image,
  prompt,
  orientation = 'portrait',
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
  if (!['image/jpeg', 'image/png'].includes(String(image.type || '').toLowerCase())) throw new Error('腾讯混元 hy-video-v1.5 图生视频目前只接受 JPG 或 PNG，已保留本地运镜方案');
  if (image.size <= 0 || image.size > MAX_IMAGE_BYTES) throw new Error('腾讯混元图生视频输入图片不能超过8MB');
  const cleanPrompt = String(prompt || '').trim();
  if (cleanPrompt.length < 8) throw new Error('动态镜头提示词至少需要8个字符');
  if (!['portrait', 'landscape'].includes(orientation)) throw new Error('视频方向只支持竖屏或横屏');
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持网络请求');
  const endpoint = getAiServiceUrl('imageToVideo', config);
  if (!endpoint) throw new Error('腾讯云统一 AI 服务尚未配置');
  const accessToken = await getAccessToken();
  const dataUrl = await imageFileToDataUrl(image);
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
      resolution: '480p'
    }),
    signal,
    cache: 'no-store',
    credentials: 'omit'
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.job_id) {
    throw new Error(payload?.message || payload?.error || ('腾讯混元图生视频提交失败（HTTP ' + response.status + '）'));
  }
  const jobId = String(payload.job_id).trim();
  if (!/^[a-zA-Z0-9_-]{6,100}$/.test(jobId)) throw new Error('腾讯混元没有返回有效任务编号');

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
    if (status?.status === 'failed') throw new Error(status.error || '腾讯混元视频生成失败');
    if (status?.status === 'completed') {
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
  if (!resultResponse.ok || typeof result?.video_data_url !== 'string' ||
      !result.video_data_url.startsWith('data:video/mp4;base64,')) {
    throw new Error(result?.message || result?.error || ('下载腾讯混元视频结果失败（HTTP ' + resultResponse.status + '）'));
  }
  const decoded = await fetchImpl(result.video_data_url, { method: 'GET', credentials: 'omit' });
  if (!decoded.ok) throw new Error('腾讯混元视频数据解码失败');
  const blob = await decoded.blob();
  if (!blob || blob.size < 1024 || blob.size > 12 * 1024 * 1024) {
    throw new Error('腾讯混元视频文件大小异常，已停止导入');
  }
  return new File([blob], 'sn-ai-hero-shot.mp4', { type: 'video/mp4', lastModified: Date.now() });
}
