import assert from 'node:assert/strict';
import {
  createDepthEstimator,
  isHotelSpatialShot,
  DEPTH_MODEL_ID,
  DEPTH_MODEL_DTYPE
} from '../src/depth-estimator.js';

assert.equal(isHotelSpatialShot('酒店民宿', '房间全景', 'image'), true);
assert.equal(isHotelSpatialShot('酒店民宿', '公共空间', 'image'), true);
assert.equal(isHotelSpatialShot('餐饮探店', '环境氛围', 'image'), false);
assert.equal(isHotelSpatialShot('酒店民宿', '房间全景', 'video'), false);

let runtimeLoads = 0;
let pipelineLoads = 0;
let inferenceCalls = 0;
let pipelineOptions;
const depthPixels = new Uint8Array([1, 2, 3, 4]);
const runtime = {
  env: { backends: { onnx: { wasm: {} } } },
  pipeline: async (task, modelId, options) => {
    pipelineLoads++;
    pipelineOptions = { task, modelId, ...options };
    return async image => {
      inferenceCalls++;
      assert.equal(image.tag, 'hotel-photo');
      return { depth: { width: 2, height: 2, channels: 1, data: depthPixels } };
    };
  }
};
const estimator = createDepthEstimator({
  loadRuntime: async () => { runtimeLoads++; return runtime; },
  baseUrl: '/xiaozhi-video-studio/'
});
const first = await estimator.estimate({ tag: 'hotel-photo' });
const second = await estimator.estimate({ tag: 'hotel-photo' });
assert.equal(runtimeLoads, 1);
assert.equal(pipelineLoads, 1);
assert.equal(inferenceCalls, 2);
assert.equal(first.width, 2);
assert.equal(first.height, 2);
assert.equal(first.data, depthPixels, 'single-channel depth buffer should be reused without a Float32 copy');
assert.deepEqual(Array.from(first.data), [1, 2, 3, 4]);
assert.equal(first.nearIsHigh, true);
assert.equal(pipelineOptions.task, 'depth-estimation');
assert.equal(pipelineOptions.modelId, DEPTH_MODEL_ID);
assert.equal(pipelineOptions.dtype, DEPTH_MODEL_DTYPE);
assert.equal(pipelineOptions.device, 'wasm');
assert.equal(runtime.env.allowRemoteModels, false);
assert.equal(runtime.env.localModelPath, '/xiaozhi-video-studio/models/');
assert.equal(runtime.env.backends.onnx.wasm.wasmPaths, '/xiaozhi-video-studio/ort/');
assert.equal(runtime.env.backends.onnx.wasm.numThreads, 1);
assert.equal(second.data.length, 4);

const retry = createDepthEstimator({
  loadRuntime: async () => ({
    env: { backends: { onnx: { wasm: {} } } },
    pipeline: async () => async () => ({ depth: {} })
  })
});
await assert.rejects(() => retry.estimate({ tag: 'bad' }), /有效深度图/);
console.log('Depth estimator adapter tests passed.');
