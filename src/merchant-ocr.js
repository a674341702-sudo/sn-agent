/**
 * Browser-side Chinese OCR for merchant signage.
 *
 * The official PaddleOCR.js SDK is loaded only when a storefront/sign shot is
 * processed. Images stay in the browser; model assets are fetched on first use.
 * If the CDN/model cannot load, callers should keep the normal camera-motion fallback.
 */
const PADDLE_OCR_ESM_URL = 'https://cdn.jsdelivr.net/npm/@paddleocr/paddleocr-js@0.4.2/+esm';
let enginePromise = null;

export function isSignageShotRole(role = '') {
  return /门头|店招|招牌|外观位置|门店亮相|开场吸引|氛围开场/.test(String(role || ''));
}

function normalizeOcrItems(items = [], minScore = 0.78) {
  return Array.from(items || []).map(item => {
    const points = Array.isArray(item?.poly) ? item.poly : [];
    const coords = points.map(point => Array.isArray(point)
      ? [Number(point[0]), Number(point[1])]
      : [Number(point?.x), Number(point?.y)])
      .filter(point => Number.isFinite(point[0]) && Number.isFinite(point[1]));
    if (coords.length < 4) return null;
    const score = Number(item.score);
    const text = String(item.text || '').trim();
    if (!text || !Number.isFinite(score) || score < minScore) return null;
    const xs = coords.map(point => point[0]);
    const ys = coords.map(point => point[1]);
    return {
      text,
      score,
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys)
    };
  }).filter(Boolean);
}

/**
 * Convert OCR line boxes into a left-to-right camera sweep.
 * This moves across detected text regions; it does not create per-glyph masks.
 */
export function getSignageScanKeyframes({
  items = [],
  imageWidth,
  imageHeight,
  frameWidth,
  frameHeight,
  startTime = 0,
  duration = 4,
  minScore = 0.78
} = {}) {
  const width = Number(imageWidth);
  const height = Number(imageHeight);
  const outputWidth = Number(frameWidth);
  const outputHeight = Number(frameHeight);
  const start = Number(startTime) || 0;
  const length = Math.max(0, Number(duration) || 0);
  if (![width, height, outputWidth, outputHeight].every(value => Number.isFinite(value) && value > 0)) return null;

  const lines = normalizeOcrItems(items, minScore);
  if (!lines.length) return null;
  const left = Math.min(...lines.map(line => line.left));
  const right = Math.max(...lines.map(line => line.right));
  const top = Math.min(...lines.map(line => line.top));
  const bottom = Math.max(...lines.map(line => line.bottom));
  const span = Math.max(1, right - left);
  const displayScale = Math.min(outputWidth / width, outputHeight / height);
  const displayWidth = width * displayScale;
  const displayHeight = height * displayScale;
  const cameraScale = 1.16;
  const firstFocus = Math.min(right, left + span * 0.24);
  const lastFocus = Math.max(left, right - span * 0.24);
  const focusY = (top + bottom) / 2;
  const xOffset = pixelX => (0.5 - pixelX / width) * displayWidth * cameraScale;
  const yOffset = (0.5 - focusY / height) * displayHeight * cameraScale;
  const pair = (from, to) => [
    { time: start, value: from, easing: 'easeInOut' },
    { time: start + length, value: to, easing: 'easeInOut' }
  ];

  return {
    scale: pair(cameraScale, cameraScale),
    x: pair(xOffset(firstFocus), xOffset(lastFocus)),
    y: pair(yOffset, yOffset),
    signageOcr: {
      text: lines.map(line => line.text),
      confidence: Math.min(...lines.map(line => line.score)),
      bounds: { left, right, top, bottom },
      imageWidth: width,
      imageHeight: height
    }
  };
}

export async function getImageDimensions(file, bitmapFactory = globalThis.createImageBitmap) {
  if (typeof bitmapFactory !== 'function') {
    throw new Error('当前浏览器不支持读取图片尺寸');
  }
  const bitmap = await bitmapFactory(file);
  try {
    const width = Number(bitmap?.width);
    const height = Number(bitmap?.height);
    if (!(width > 0 && height > 0)) throw new Error('无法读取照片尺寸');
    return { imageWidth: width, imageHeight: height };
  } finally {
    bitmap?.close?.();
  }
}

async function getOcrEngine() {
  if (!enginePromise) {
    enginePromise = (async () => {
      const sdk = await import(/* @vite-ignore */ PADDLE_OCR_ESM_URL);
      if (typeof sdk.PaddleOCR?.create !== 'function') {
        throw new Error('PaddleOCR.js SDK 未提供预期的浏览器接口');
      }
      return sdk.PaddleOCR.create({
        lang: 'ch',
        ocrVersion: 'PP-OCRv5',
        ortOptions: { backend: 'auto' }
      });
    })().catch(error => {
      enginePromise = null;
      throw error;
    });
  }
  return enginePromise;
}

/**
 * Recognize Chinese text in one uploaded image. No image is sent to a server.
 * First use downloads the browser SDK and the official OCR model files.
 */
export async function recognizeSignageText(file) {
  if (!file || typeof file !== 'object') throw new Error('缺少待识别的门头照片');
  const dimensions = await getImageDimensions(file);
  const engine = await getOcrEngine();
  const results = await engine.predict(file);
  const result = results?.[0];
  return {
    items: Array.from(result?.items || []),
    imageWidth: dimensions.imageWidth,
    imageHeight: dimensions.imageHeight,
    metrics: result?.metrics || null,
    runtime: result?.runtime || null
  };
}
