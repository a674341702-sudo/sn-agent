import { Capacitor, registerPlugin } from '@capacitor/core';

const MediaSaver = registerPlugin('MediaSaver');

export function isAndroidMediaSaverAvailable() {
  return Boolean(Capacitor?.isNativePlatform?.() && Capacitor?.getPlatform?.() === 'android');
}

/**
 * Download Tencent COS video bytes without relying on Android WebView CORS.
 * The native plugin streams to app cache; JS reads the local file URL as a Blob
 * and always removes the temporary native file afterwards.
 */
export async function downloadTencentVideoBlob(url, { fetchImpl = globalThis.fetch, signal } = {}) {
  if (typeof url !== 'string' || !url.startsWith('https://')) throw new Error('腾讯云视频地址无效');
  if (isAndroidMediaSaverAvailable()) {
    const downloaded = await MediaSaver.downloadVideoToCache({ url });
    const path = downloaded?.path;
    if (typeof path !== 'string' || !path) throw new Error('安卓没有返回视频临时文件');
    try {
      const localUrl = Capacitor.convertFileSrc(path);
      const response = await fetchImpl(localUrl, {
        method: 'GET', cache: 'no-store', credentials: 'omit', signal
      });
      if (!response.ok) throw new Error('读取手机临时视频失败（HTTP ' + response.status + '）');
      const blob = await response.blob();
      return { blob, contentType: downloaded.contentType || 'video/mp4' };
    } finally {
      try { await MediaSaver.deleteCachedVideo({ path }); } catch (error) {
        console.warn('[SN视频] 临时视频缓存清理失败：', error);
      }
    }
  }
  const response = await fetchImpl(url, {
    method: 'GET', credentials: 'omit', signal, cache: 'no-store'
  });
  if (!response.ok) throw new Error('下载腾讯混元视频失败（HTTP ' + response.status + '），请稍后重试');
  return {
    blob: await response.blob(),
    contentType: String(response.headers?.get?.('content-type') || '')
  };
}

function toBase64(bytes) {
  let binary = '';
  const block = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += block) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + block, bytes.length)));
  }
  return btoa(binary);
}

/**
 * Stream a Blob to the native Android MediaStore in bounded chunks. This avoids
 * converting an entire MP4 into one enormous base64 string across the bridge.
 */
export async function saveBlobToAndroidMediaStore(blob, filename, onProgress = null) {
  if (!isAndroidMediaSaverAvailable()) return null;
  if (!(blob instanceof Blob) || blob.size === 0) throw new Error('视频文件为空，无法保存');
  const started = await MediaSaver.startVideoSave({ filename });
  const sessionId = started?.sessionId;
  if (!sessionId) throw new Error('手机没有建立视频保存会话');
  const chunkSize = 768 * 1024;
  let complete = false;
  try {
    for (let offset = 0; offset < blob.size; offset += chunkSize) {
      const bytes = new Uint8Array(await blob.slice(offset, Math.min(offset + chunkSize, blob.size)).arrayBuffer());
      await MediaSaver.appendVideoSaveChunk({ sessionId, base64: toBase64(bytes) });
      if (onProgress) onProgress(Math.min(99, Math.round(((offset + bytes.length) / blob.size) * 100)));
    }
    const result = await MediaSaver.finishVideoSave({ sessionId, filename });
    complete = true;
    if (!result?.uri) throw new Error('手机未返回已保存的视频地址');
    if (onProgress) onProgress(100);
    return result;
  } finally {
    if (!complete) {
      try { await MediaSaver.abortVideoSave({ sessionId }); } catch {}
    }
  }
}
