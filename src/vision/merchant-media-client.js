import { getDedicatedAiServiceUrl } from '../ai-service-client.js';

const MAX_FILES = 12;
const MAX_TOTAL_FILES = 30;
const MAX_FILE_BYTES = 40 * 1024 * 1024;
const MAX_TOTAL_BYTES = 120 * 1024 * 1024;

async function prepareVisionUpload(file) {
  if (!String(file?.type || '').startsWith('image/') || file.size <= 6 * 1024 * 1024 ||
      typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob || !blob.size || blob.size >= file.size) return file;
    const safeName = String(file.name || 'merchant-image').replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], safeName, { type: 'image/jpeg', lastModified: 0 });
  } catch {
    return file;
  } finally {
    bitmap?.close?.();
  }
}

function cleanText(value, maxLength = 240) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

export async function analyzeMerchantMedia(files, {
  signal,
  fetchImpl = globalThis.fetch,
  config,
  industry = ''
} = {}) {
  const endpoint = getDedicatedAiServiceUrl('mediaVision', config);
  if (!endpoint) return null;
  const media = Array.from(files || []);
  if (!media.length || media.length > MAX_TOTAL_FILES) {
    throw new Error('SN 一次最多分析30个素材');
  }
  if (media.length > MAX_FILES) {
    const combined = [];
    for (let offset = 0; offset < media.length; offset += MAX_FILES) {
      const batch = await analyzeMerchantMedia(media.slice(offset, offset + MAX_FILES), {
        signal, fetchImpl, config, industry
      });
      if (!Array.isArray(batch)) return null;
      combined.push(...batch.map(item => ({ ...item, asset_index: item.asset_index + offset })));
    }
    return combined;
  }
  let totalBytes = 0;
  for (const file of media) {
    if (!file || typeof file.name !== 'string' || !Number.isFinite(file.size) || file.size <= 0) {
      throw new Error('素材列表包含无效文件');
    }
    if (file.size > MAX_FILE_BYTES) throw new Error('单个素材超过40MB，请先压缩后再分析');
    totalBytes += file.size;
  }
  if (totalBytes > MAX_TOTAL_BYTES) throw new Error('本次素材总大小超过120MB，请分批处理');

  const uploadMedia = await Promise.all(media.map(prepareVisionUpload));
  const form = new FormData();
  form.append('industry', cleanText(industry, 40));
  uploadMedia.forEach((file, index) => form.append('files', file, file.name || ('merchant-media-' + index)));
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: form,
    signal,
    cache: 'no-store',
    credentials: 'omit'
  });
  if (!response.ok) {
    let detail = '';
    try {
      const payload = await response.json();
      detail = payload.detail || payload.message || payload.error || '';
    } catch {}
    throw new Error(detail || ('商家素材理解失败（HTTP ' + response.status + '）'));
  }
  let payload;
  try { payload = await response.json(); } catch {
    throw new Error('素材理解服务返回的不是有效 JSON');
  }
  if (payload?.success !== true || !Array.isArray(payload.assets)) {
    throw new Error('素材理解服务返回的数据结构不正确');
  }
  const seen = new Set();
  const assets = payload.assets.map(item => {
    const index = Number(item?.asset_index);
    if (!Number.isInteger(index) || index < 0 || index >= media.length || seen.has(index)) {
      throw new Error('素材理解结果包含重复或越界的素材编号');
    }
    seen.add(index);
    const confidence = Number(item.confidence);
    return {
      asset_index: index,
      media_type: cleanText(item.media_type, 20),
      scene: cleanText(item.scene, 80),
      role: cleanText(item.role, 80),
      subject: cleanText(item.subject, 120),
      description: cleanText(item.description, 300),
      ocr_text: cleanText(item.ocr_text, 500),
      motion_hint: cleanText(item.motion_hint, 80),
      focus_x: Number.isFinite(Number(item.focus_x)) ? Math.min(1, Math.max(0, Number(item.focus_x))) : 0.5,
      focus_y: Number.isFinite(Number(item.focus_y)) ? Math.min(1, Math.max(0, Number(item.focus_y))) : 0.5,
      duration_seconds: Number.isFinite(Number(item.duration_seconds)) && Number(item.duration_seconds) > 0 ? Number(item.duration_seconds) : null,
      sampled_keyframes: Number.isInteger(item.sampled_keyframes) ? Math.max(0, item.sampled_keyframes) : null,
      confidence: Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : null
    };
  });
  if (assets.length !== media.length || seen.size !== media.length) {
    throw new Error('素材理解结果不完整，已保留本地编排，不会丢弃素材');
  }
  return assets.sort((a, b) => a.asset_index - b.asset_index);
}
