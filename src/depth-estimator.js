/**
 * Lazy, single-instance browser depth estimator for hotel still photos.
 * Model and ONNX WASM assets are self-hosted by the Pages deployment workflow.
 * No image is uploaded to a remote inference service.
 */

export const DEPTH_MODEL_ID = 'depth-anything-v2-small';
export const DEPTH_MODEL_DTYPE = 'q8';

export function isHotelSpatialShot(industry, role, mediaType) {
  if (industry !== '酒店民宿' || mediaType !== 'image') return false;
  return /房间|客房|空间|环境|公共区域|大厅|设施细节/.test(String(role || ''));
}

export function createDepthEstimator({
  loadRuntime = () => import('@huggingface/transformers'),
  baseUrl = '/',
  modelId = DEPTH_MODEL_ID,
  dtype = DEPTH_MODEL_DTYPE
} = {}) {
  let pipelinePromise = null;

  async function getPipeline(onProgress) {
    if (!pipelinePromise) {
      pipelinePromise = (async () => {
        const runtime = await loadRuntime();
        if (!runtime?.pipeline || !runtime?.env?.backends?.onnx?.wasm) {
          throw new Error('Transformers.js 浏览器运行环境不完整');
        }

        const base = String(baseUrl || '/').endsWith('/') ? String(baseUrl || '/') : String(baseUrl || '/') + '/';
        runtime.env.allowLocalModels = true;
        runtime.env.allowRemoteModels = false;
        runtime.env.localModelPath = base + 'models/';
        runtime.env.useBrowserCache = true;
        runtime.env.useWasmCache = true;
        runtime.env.backends.onnx.wasm.wasmPaths = base + 'ort/';
        // A single WASM thread is slower but reduces memory pressure on phones.
        runtime.env.backends.onnx.wasm.numThreads = 1;

        return runtime.pipeline('depth-estimation', modelId, {
          device: 'wasm',
          dtype,
          progress_callback: onProgress
        });
      })().catch(error => {
        pipelinePromise = null;
        throw error;
      });
    }
    return pipelinePromise;
  }

  async function estimate(image, { onProgress } = {}) {
    if (!image) throw new Error('没有可供景深识别的照片');
    const estimator = await getPipeline(onProgress);
    const result = await estimator(image);
    const depth = result?.depth;
    const width = Number(depth?.width);
    const height = Number(depth?.height);
    const values = depth?.data;
    if (!width || !height || !values || values.length < width * height) {
      throw new Error('深度模型没有返回有效深度图');
    }

    const channels = Math.max(1, Math.floor(values.length / (width * height)));
    // Transformers.js returns the processed depth as a single-channel RawImage.
    // Keep its Uint8Array instead of expanding millions of pixels to Float32;
    // this matters on phones when the source photo is high resolution.
    let data = values;
    if (channels > 1) {
      data = new Float32Array(width * height);
      for (let i = 0; i < data.length; i++) {
        let total = 0;
        for (let channel = 0; channel < channels; channel++) total += Number(values[i * channels + channel]);
        data[i] = total / channels;
      }
    }
    let finiteCount = 0;
    for (let i = 0; i < data.length; i++) {
      if (Number.isFinite(Number(data[i]))) finiteCount++;
    }
    if (finiteCount < data.length * 0.99) throw new Error('深度模型输出没有足够的有效像素');
    return { data, width, height, nearIsHigh: true };
  }

  function reset() {
    pipelinePromise = null;
  }

  return { estimate, reset };
}

const defaultBaseUrl = import.meta.env?.BASE_URL || '/';
const defaultEstimator = createDepthEstimator({ baseUrl: defaultBaseUrl });

export function estimateImageDepth(image, options) {
  return defaultEstimator.estimate(image, options);
}
