/**
 * DOM-free depth-map helpers for the experimental 2.5D photo renderer.
 *
 * It prepares stable depth masks and camera-relative offsets for the shared
 * preview/offline renderer. The separate depth-estimator module supplies maps.
 * A single photo still cannot reveal occluded or unseen parts of a room.
 */

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function finiteValues(values) {
  if (!values || typeof values.length !== 'number') return [];
  const result = [];
  for (let i = 0; i < values.length; i++) {
    const value = Number(values[i]);
    if (Number.isFinite(value)) result.push(value);
  }
  return result;
}

function quantile(sorted, fraction) {
  if (!sorted.length) return 0;
  const position = clamp(fraction, 0, 1) * (sorted.length - 1);
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const mix = position - lower;
  return sorted[lower] * (1 - mix) + sorted[upper] * mix;
}

/**
 * Return robust one-third/two-third depth boundaries.
 * The supplied depth convention is preserved: smaller values are farther away
 * only when the caller sets nearIsHigh=true (the default).
 */
function histogramQuantile(histogram, count, fraction) {
  const position = clamp(fraction, 0, 1) * (count - 1);
  const lowerRank = Math.floor(position);
  const upperRank = Math.ceil(position);
  const valueAt = rank => {
    let cumulative = 0;
    for (let value = 0; value < histogram.length; value++) {
      cumulative += histogram[value];
      if (cumulative > rank) return value;
    }
    return histogram.length - 1;
  };
  const lower = valueAt(lowerRank);
  const upper = valueAt(upperRank);
  return lower + (upper - lower) * (position - lowerRank);
}

export function getDepthLayerBands(depthValues, { nearIsHigh = true } = {}) {
  let count = 0;
  let min = Infinity;
  let max = -Infinity;
  let low;
  let high;

  if (depthValues instanceof Uint8Array || depthValues instanceof Uint8ClampedArray) {
    // The browser depth pipeline returns an 8-bit grayscale RawImage. A fixed
    // 256-bin histogram avoids sorting hundreds of thousands of JS numbers.
    const histogram = new Uint32Array(256);
    for (let i = 0; i < depthValues.length; i++) {
      const value = depthValues[i];
      histogram[value]++;
    }
    count = depthValues.length;
    min = 0;
    max = 255;
    while (min < 255 && histogram[min] === 0) min++;
    while (max > 0 && histogram[max] === 0) max--;
    low = histogramQuantile(histogram, count, 1 / 3);
    high = histogramQuantile(histogram, count, 2 / 3);
  } else {
    const values = finiteValues(depthValues).sort((a, b) => a - b);
    count = values.length;
    if (count >= 3) {
      low = quantile(values, 1 / 3);
      high = quantile(values, 2 / 3);
      min = values[0];
      max = values[count - 1];
    }
  }

  if (count < 3) {
    return { valid: false, count, farMax: 0, nearMin: 1, nearIsHigh };
  }

  const range = max - min;
  if (!(range > 1e-8)) {
    return { valid: false, count, farMax: 0, nearMin: 1, nearIsHigh };
  }

  const normalize = value => (value - min) / range;
  const first = normalize(low);
  const second = normalize(high);
  return {
    valid: true,
    count,
    farMax: nearIsHigh ? first : 1 - second,
    nearMin: nearIsHigh ? second : 1 - first,
    nearIsHigh
  };
}

/**
 * Camera translation is opposite to apparent object motion.
 * Near layers move most, far layers least, creating a restrained parallax cue.
 */
export function getDepthParallaxOffsets(progress, maxShift, direction = 'horizontal') {
  const t = clamp(Number.isFinite(Number(progress)) ? Number(progress) : 0, 0, 1);
  // Ease the camera in and out so the parallax does not start or stop abruptly.
  const eased = t * t * (3 - 2 * t);
  const rawShift = Math.max(0, Number(maxShift) || 0) * (eased * 2 - 1);
  const shift = Object.is(rawShift, -0) ? 0 : rawShift;
  const vectors = {
    horizontal: [1, 0],
    'horizontal-reverse': [-1, 0],
    vertical: [0, 1],
    'vertical-reverse': [0, -1],
    diagonal: [Math.SQRT1_2, Math.SQRT1_2],
    'diagonal-reverse': [Math.SQRT1_2, -Math.SQRT1_2]
  };
  const [axisX, axisY] = vectors[direction] || vectors.horizontal;
  const make = factor => {
    const x = -shift * factor * axisX;
    const y = -shift * factor * axisY;
    return { x: Object.is(x, -0) ? 0 : x, y: Object.is(y, -0) ? 0 : y };
  };
  return {
    far: make(0.35),
    middle: make(1),
    near: make(1.8)
  };
}


function smoothstep(edge0, edge1, value) {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Conservative camera profiles for hotel room imagery. These are 2.5D
 * movements only: they add depth parallax, not unseen 360-degree geometry.
 */
export function getHotelDepthParallaxProfile(role, imageIndex = 0, motion = '') {
  const text = String(role || '');
  const index = Math.max(0, Number(imageIndex) || 0);
  const motionDirections = {
    pan_left_to_right: 'horizontal',
    pan_right_to_left: 'horizontal-reverse',
    tilt_up: 'vertical',
    tilt_down: 'vertical-reverse',
    reveal_left_to_right: 'horizontal',
    reveal_right_to_left: 'horizontal-reverse',
    tilt_reveal_up: 'vertical',
    tilt_reveal_down: 'vertical-reverse'
  };
  const directed = motionDirections[String(motion || '')];
  if (/房间|客房/.test(text)) {
    if (directed) return { direction: directed, maxShiftRatio: 0.008 };
    return { direction: index % 2 ? 'diagonal-reverse' : 'diagonal', maxShiftRatio: 0.008 };
  }
  if (/设施细节/.test(text)) {
    if (directed) return { direction: directed, maxShiftRatio: 0.005 };
    return { direction: index % 2 ? 'horizontal-reverse' : 'horizontal', maxShiftRatio: 0.005 };
  }
  if (/公共空间|大厅|环境|空间/.test(text)) {
    if (directed) return { direction: directed, maxShiftRatio: 0.007 };
    return { direction: index % 2 ? 'horizontal-reverse' : 'horizontal', maxShiftRatio: 0.007 };
  }
  return { direction: 'horizontal', maxShiftRatio: 0.006 };
}

/**
 * Build three soft alpha masks from a normalized depth map.
 * Every pixel's layer alphas sum to 255 (within integer rounding), so the
 * stationary composite has no segmentation holes. Camera translation can
 * still expose unseen background; callers must use a conservative shift and
 * background fill rather than pretending the photo contains hidden geometry.
 */
export function createDepthLayerMasks(depthValues, { nearIsHigh = true, feather = 0.08 } = {}) {
  if (!depthValues || typeof depthValues.length !== 'number' || depthValues.length < 3) {
    return { valid: false, count: 0, far: new Uint8ClampedArray(0), middle: new Uint8ClampedArray(0), near: new Uint8ClampedArray(0) };
  }

  const bands = getDepthLayerBands(depthValues, { nearIsHigh });
  const count = depthValues.length;
  const far = new Uint8ClampedArray(count);
  const middle = new Uint8ClampedArray(count);
  const near = new Uint8ClampedArray(count);
  if (!bands.valid) return { valid: false, count, far, middle, near };

  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < count; i++) {
    const value = Number(depthValues[i]);
    if (Number.isFinite(value)) {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  const range = max - min;
  if (!(range > 1e-8)) return { valid: false, count, far, middle, near };

  const softness = clamp(Number(feather) || 0, 0, 0.25);
  for (let i = 0; i < count; i++) {
    const value = Number(depthValues[i]);
    if (!Number.isFinite(value)) {
      far[i] = 0; middle[i] = 255; near[i] = 0;
      continue;
    }

    const normalized = (value - min) / range;
    const oriented = nearIsHigh ? normalized : 1 - normalized;
    const farWeight = 1 - smoothstep(bands.farMax - softness, bands.farMax + softness, oriented);
    const nearWeight = smoothstep(bands.nearMin - softness, bands.nearMin + softness, oriented);
    let middleWeight = Math.max(0, 1 - farWeight - nearWeight);
    const total = farWeight + middleWeight + nearWeight || 1;
    far[i] = Math.round((farWeight / total) * 255);
    middle[i] = Math.round((middleWeight / total) * 255);
    near[i] = Math.round((nearWeight / total) * 255);
  }

  return { valid: true, count, far, middle, near, bands };
}


// Prepared layer canvases are kept out of project JSON and timeline clip objects.
// This also makes cleanup possible without changing the composition schema.
const preparedDepthLayers = new WeakMap();

export function setDepthParallaxLayers(clip, layers, options = {}) {
  if (!clip || typeof clip !== 'object' || !layers ||
      !layers.far || !layers.middle || !layers.near) return false;
  const supportedDirections = new Set([
    'horizontal', 'horizontal-reverse', 'vertical', 'vertical-reverse',
    'diagonal', 'diagonal-reverse'
  ]);
  preparedDepthLayers.set(clip, {
    layers,
    maxShiftRatio: clamp(Number(options.maxShiftRatio) || 0.012, 0, 0.025),
    direction: supportedDirections.has(options.direction) ? options.direction : 'horizontal'
  });
  return true;
}

export function clearDepthParallaxLayers(clip) {
  if (clip && typeof clip === 'object') preparedDepthLayers.delete(clip);
}

/**
 * Draw previously prepared depth layers through the shared image renderer.
 * Returns false when no prepared layers exist so the caller can draw the
 * original photo unchanged. Background gap-fill belongs underneath this
 * transparent layer composite in the caller. Small shifts limit, but cannot eliminate,
 * disocclusion artifacts from regions hidden in the source photo.
 */
export function renderDepthParallaxLayers(ctx, clip, time, drawMedia) {
  const entry = clip && preparedDepthLayers.get(clip);
  if (!entry || typeof drawMedia !== 'function') return false;

  const start = Number(clip.startTime) || 0;
  const duration = Math.max(0.1, Number(clip.duration) || 1);
  const progress = clamp((Number(time) - start) / duration, 0, 1);
  const maxShift = Math.max(1, Math.min(Number(clip.width) || 1, Number(clip.height) || 1) * entry.maxShiftRatio);
  const offsets = getDepthParallaxOffsets(progress, maxShift, entry.direction);

  ctx.save();
  try {
    // Additive blending reconstructs the source RGB from the three masks,
    // whose alpha values sum to 255. The blurred gap-fill is drawn underneath
    // this transparent surface by CanvasPreview, not into this surface.
    ctx.globalCompositeOperation = 'lighter';
    for (const name of ['far', 'middle', 'near']) {
      const layer = entry.layers[name];
      const offset = offsets[name];
      if (!layer) continue;
      ctx.save();
      try {
        ctx.translate(offset.x, offset.y);
        drawMedia(ctx, layer, clip);
      } finally {
        ctx.restore();
      }
    }
  } finally {
    ctx.restore();
  }
  return true;
}

/**
 * Convert a source image and a matching low-resolution depth map into three
 * alpha-weighted canvases. Inject canvasFactory for tests or non-DOM runtimes.
 * maxDimension caps mobile memory use; 1024px keeps three RGBA layers modest.
 */
export function createDepthLayerCanvases(source, depthValues, depthWidth, depthHeight, {
  canvasFactory,
  maxDimension = 768,
  nearIsHigh = true,
  feather = 0.08
} = {}) {
  const sourceWidth = Number(source?.naturalWidth || source?.videoWidth || source?.width);
  const sourceHeight = Number(source?.naturalHeight || source?.videoHeight || source?.height);
  if (!sourceWidth || !sourceHeight || !depthValues ||
      depthValues.length !== Number(depthWidth) * Number(depthHeight) ||
      !depthWidth || !depthHeight) {
    throw new Error('深度图尺寸或原始图片尺寸无效');
  }

  const factory = canvasFactory || ((width, height) => {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      return canvas;
    }
    throw new Error('当前环境不支持 Canvas');
  });

  const scale = Math.min(1, Math.max(1, Number(maxDimension) || 768) / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const sourceCanvas = factory(width, height);
  const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!sourceContext) throw new Error('无法创建图片像素上下文');
  sourceContext.drawImage(source, 0, 0, width, height);
  const image = sourceContext.getImageData(0, 0, width, height);
  const resizedDepth = new Float32Array(width * height);

  for (let y = 0; y < height; y++) {
    const dy = Math.min(depthHeight - 1, Math.floor((y / height) * depthHeight));
    for (let x = 0; x < width; x++) {
      const dx = Math.min(depthWidth - 1, Math.floor((x / width) * depthWidth));
      resizedDepth[y * width + x] = Number(depthValues[dy * depthWidth + dx]);
    }
  }

  const masks = createDepthLayerMasks(resizedDepth, { nearIsHigh, feather });
  if (!masks.valid) throw new Error('深度图没有足够的有效景深变化');

  const result = { width, height };
  for (const name of ['far', 'middle', 'near']) {
    const canvas = factory(width, height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建景深图层上下文');
    const layerImage = context.createImageData(width, height);
    for (let pixel = 0; pixel < width * height; pixel++) {
      const p = pixel * 4;
      layerImage.data[p] = image.data[p];
      layerImage.data[p + 1] = image.data[p + 1];
      layerImage.data[p + 2] = image.data[p + 2];
      layerImage.data[p + 3] = masks[name][pixel];
    }
    context.putImageData(layerImage, 0, 0);
    result[name] = canvas;
  }
  return result;
}
