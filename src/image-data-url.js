const DEFAULT_MAX_BYTES = 3.5 * 1024 * 1024;

async function blobToDataUrl(blob) {
  if (typeof FileReader === 'function') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取图片失败'));
      reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('图片数据格式无效'));
      reader.readAsDataURL(blob);
    });
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let base64 = '';
  if (typeof Buffer !== 'undefined') {
    base64 = Buffer.from(bytes).toString('base64');
  } else if (typeof btoa === 'function') {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    base64 = btoa(binary);
  } else {
    throw new Error('当前设备不支持图片 Base64 编码');
  }
  return 'data:' + (blob.type || 'image/jpeg') + ';base64,' + base64;
}

async function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file); } catch (_) {}
  }
  if (typeof Image !== 'function' || typeof URL?.createObjectURL !== 'function') {
    throw new Error('当前设备不支持图片压缩，请选择较小的 JPG 或 PNG 图片');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('无法读取待处理图片'));
      image.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * CloudBase HTTP request events are limited to 6MB. Compress oversized source
 * photos before Base64 encoding so the JSON request stays safely below it.
 */
export async function imageBlobToDataUrl(file, { maxBytes = DEFAULT_MAX_BYTES, maxDimension = 1920, forceJpeg = false } = {}) {
  if (!(file instanceof Blob) || !file.size || !String(file.type || '').startsWith('image/')) {
    throw new Error('请先选择有效图片');
  }
  if (file.size <= maxBytes && forceJpeg !== true) return blobToDataUrl(file);

  const image = await decodeImage(file);
  try {
    let width = Number(image.width || image.naturalWidth);
    let height = Number(image.height || image.naturalHeight);
    if (!width || !height) throw new Error('图片尺寸无法识别');
    const initialScale = Math.min(1, maxDimension / Math.max(width, height));
    width = Math.max(1, Math.round(width * initialScale));
    height = Math.max(1, Math.round(height * initialScale));
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('当前设备无法压缩图片');
    for (let attempt = 0; attempt < 8; attempt++) {
      canvas.width = width;
      canvas.height = height;
      context.drawImage(image, 0, 0, width, height);
      const quality = Math.max(0.58, 0.88 - attempt * 0.05);
      const compressed = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (compressed && compressed.size <= maxBytes) return blobToDataUrl(compressed);
      width = Math.max(640, Math.round(width * 0.82));
      height = Math.max(640, Math.round(height * 0.82));
    }
    throw new Error('图片压缩后仍超过上传限制，请选择更小的图片');
  } finally {
    try { image.close?.(); } catch (_) {}
  }
}
