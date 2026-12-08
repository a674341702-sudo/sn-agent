/**
 * Keep Android photo fallback reads below a bounded memory budget.
 * Large originals are downscaled before Base64 conversion so WebView does not
 * hold a second full-resolution copy of a multi-megabyte camera image.
 */
export const MAX_MOBILE_DATA_URL_FILE_SIZE = 12 * 1024 * 1024;
export const MAX_MOBILE_DATA_URL_EDGE = 2560;

export function shouldReadMobileImageAsDataUrl(file) {
  const size = Number(file?.size);
  return Number.isFinite(size) && size >= 0 && size <= MAX_MOBILE_DATA_URL_FILE_SIZE;
}

function canvasToJpegBlob(canvas, quality) {
  if (typeof canvas.convertToBlob === 'function') {
    return canvas.convertToBlob({ type: 'image/jpeg', quality });
  }
  if (typeof canvas.toBlob === 'function') {
    return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
  }
  return Promise.resolve(null);
}

/** Return a small original or reduced JPEG; null means use original blob URL. */
export async function prepareMobileImageForDataUrl(file, options = {}) {
  if (shouldReadMobileImageAsDataUrl(file)) return file;
  const maxEdge = Math.max(512, Math.min(4096, Number(options.maxEdge) || MAX_MOBILE_DATA_URL_EDGE));
  if (typeof globalThis.createImageBitmap !== 'function') return null;
  let bitmap;
  try {
    bitmap = await globalThis.createImageBitmap(file);
    const width = Number(bitmap.width);
    const height = Number(bitmap.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return null;
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    if (scale >= 1) return null;
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));
    let canvas;
    if (typeof globalThis.OffscreenCanvas === 'function') {
      canvas = new globalThis.OffscreenCanvas(targetWidth, targetHeight);
    } else if (globalThis.document?.createElement) {
      canvas = globalThis.document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    } else {
      return null;
    }
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
    const reduced = await canvasToJpegBlob(canvas, 0.86);
    if (!reduced || reduced.size < 1 || reduced.size > MAX_MOBILE_DATA_URL_FILE_SIZE) return null;
    return reduced;
  } catch {
    return null;
  } finally {
    try { bitmap?.close?.(); } catch {}
  }
}
