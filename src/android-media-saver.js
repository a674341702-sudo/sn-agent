import { Capacitor, registerPlugin } from '@capacitor/core';

const MediaSaver = registerPlugin('MediaSaver');

export function isAndroidMediaSaverAvailable() {
  return Boolean(Capacitor?.isNativePlatform?.() && Capacitor?.getPlatform?.() === 'android');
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
