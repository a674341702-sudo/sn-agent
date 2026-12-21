import { getAiServiceUrl } from '../ai-service-client.js';
import { getCloudBaseAccessToken } from '../cloudbase-storage-client.js';

const MAX_FRAME_BYTES = 1024 * 1024;
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const MAX_UPLOAD_SOURCE_BYTES = 8 * 1024 * 1024;

function waitForMedia(video, eventName, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => cleanup(new Error('读取生成视频画面超时')), timeoutMs);
    const done = () => cleanup();
    const fail = () => cleanup(new Error('生成视频解码失败'));
    function cleanup(error) {
      clearTimeout(timer);
      video.removeEventListener(eventName, done);
      video.removeEventListener('error', fail);
      error ? reject(error) : resolve();
    }
    video.addEventListener(eventName, done, { once: true });
    video.addEventListener('error', fail, { once: true });
  });
}

async function captureGeneratedFrames(videoBlob, {
  documentImpl = globalThis.document,
  urlImpl = globalThis.URL
} = {}) {
  if (!documentImpl?.createElement || !urlImpl?.createObjectURL) throw new Error('当前环境不支持视频关键帧采样');
  const objectUrl = urlImpl.createObjectURL(videoBlob);
  const video = documentImpl.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  try {
    const metadataReady = waitForMedia(video, 'loadedmetadata');
    video.src = objectUrl;
    await metadataReady;
    const duration = Number(video.duration);
    if (!Number.isFinite(duration) || duration <= 0 || duration > 180) throw new Error('生成视频时长异常');
    const canvas = documentImpl.createElement('canvas');
    const scale = Math.min(1, 512 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('无法创建视频质检画布');
    const timestamps = [0.12, 0.38, 0.64, 0.88].map(value => Math.max(0, Math.min(duration - 0.04, duration * value)));
    const frames = [];
    for (const timestamp of timestamps) {
      if (Math.abs(video.currentTime - timestamp) > 0.04) {
        const seekReady = waitForMedia(video, 'seeked');
        video.currentTime = timestamp;
        await seekReady;
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.72));
      if (!blob || blob.size < 1024 || blob.size > MAX_FRAME_BYTES) throw new Error('视频质检关键帧大小异常');
      frames.push(blob);
    }
    return { frames, timestamps, duration };
  } finally {
    video.pause?.();
    video.removeAttribute('src');
    video.load?.();
    urlImpl.revokeObjectURL(objectUrl);
  }
}

async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  const encode = globalThis.btoa || globalThis.window?.btoa;
  if (typeof encode !== 'function') throw new Error('当前环境不支持图片编码');
  return 'data:' + (blob.type || 'image/jpeg') + ';base64,' + encode.call(globalThis, binary);
}

async function compactSourceImage(sourceImage) {
  if (!(sourceImage instanceof Blob) || sourceImage.size <= 0 || sourceImage.size > MAX_SOURCE_BYTES) {
    throw new Error('质检原图为空或超过8MB');
  }
  if (!globalThis.createImageBitmap || !globalThis.document?.createElement) {
    if (sourceImage.size > MAX_UPLOAD_SOURCE_BYTES) throw new Error('原始照片超过8MB，当前环境无法安全压缩供质检');
    return sourceImage;
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(sourceImage);
    const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) return sourceImage;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.78));
    const compacted = result && result.size > 1024 && result.size < sourceImage.size ? result : sourceImage;
    if (compacted.size > MAX_UPLOAD_SOURCE_BYTES) throw new Error('质检原图压缩后仍超过8MB');
    return compacted;
  } finally {
    bitmap?.close?.();
  }
}

/**
 * Compare a generated clip against the exact merchant source image.
 * This is a visual audit only; it never starts a generation task.
 */
export async function auditGeneratedVideoClip(sourceImage, videoBlob, shot = {}, {
  signal,
  fetchImpl = globalThis.fetch,
  config,
  getAccessToken = getCloudBaseAccessToken,
  captureFrames = captureGeneratedFrames
} = {}) {
  const endpoint = getAiServiceUrl('videoVision', config);
  if (!endpoint) return { configured: false, quality: null, reason: '视觉质检服务尚未配置' };
  if (!(videoBlob instanceof Blob) || !String(videoBlob.type || '').startsWith('video/')) {
    throw new Error('成片视觉质检只接受视频文件');
  }
  const source = await compactSourceImage(sourceImage);
  const sample = await captureFrames(videoBlob);
  if (!Array.isArray(sample?.frames) || sample.frames.length < 2 || sample.frames.length > 4 ||
      sample.frames.length !== sample.timestamps?.length) {
    throw new Error('生成视频质检关键帧数量不正确');
  }
  const frameDataUrls = [];
  for (const frame of sample.frames) {
    if (!(frame instanceof Blob) || frame.size < 1024 || frame.size > MAX_FRAME_BYTES) {
      throw new Error('生成视频质检关键帧大小异常');
    }
    frameDataUrls.push(await blobToDataUrl(frame));
  }
  const requestBody = {
    task: 'generated_clip_quality',
    source_image_data_url: await blobToDataUrl(source),
    keyframes: frameDataUrls,
    timestamps_seconds: sample.timestamps.map(Number),
    duration_seconds: Math.min(180, Math.max(0, Number(sample.duration) || 0)),
    shot_context: {
      role: String(shot.role || shot.title || '').slice(0, 80),
      story_beat: String(shot.story_beat || '').slice(0, 40),
      visual: String(shot.visual || shot.tip || shot.visual_description || '').slice(0, 240),
      motion: String(shot.motion || '').slice(0, 60)
    }
  };
  const serializedBody = JSON.stringify(requestBody);
  if (serializedBody.length > 12 * 1024 * 1024) throw new Error('视觉质检图片总量超过12MB');
  const accessToken = await getAccessToken();
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + accessToken
    },
    body: serializedBody,
    signal,
    cache: 'no-store',
    credentials: 'omit'
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(payload?.detail?.message || payload?.detail || payload?.message || ('成片视觉质检失败（HTTP ' + response.status + '）'));
  }
  const quality = payload?.quality;
  if (payload?.success !== true || !quality || !Number.isFinite(Number(quality.score)) || !Array.isArray(quality.issues)) {
    throw new Error('视觉质检服务没有返回完整评分');
  }
  return {
    configured: true,
    engine: String(payload.engine || '视觉模型'),
    quality: {
      score: Math.max(0, Math.min(100, Math.round(Number(quality.score)))),
      pass: quality.pass === true && Number(quality.score) >= 75,
      identity_preserved: quality.identity_preserved === true,
      motion_natural: quality.motion_natural === true,
      background_consistent: quality.background_consistent === true,
      issues: quality.issues.slice(0, 8).map(item => String(item).trim().slice(0, 160)).filter(Boolean),
      retry_prompt: String(quality.retry_prompt || '').trim().slice(0, 160)
    }
  };
}

export { captureGeneratedFrames };
