import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline, RawImage, env } from '@huggingface/transformers';

const here = path.dirname(fileURLToPath(import.meta.url));
const modelPath = path.resolve(here, '../public/models/depth-anything-v2-small');

env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = path.resolve(here, '../public/models') + path.sep;

const width = 518;
const height = 518;
const pixels = new Uint8ClampedArray(width * height * 3);
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const offset = (y * width + x) * 3;
    pixels[offset] = Math.round((x / (width - 1)) * 255);
    pixels[offset + 1] = Math.round((y / (height - 1)) * 255);
    pixels[offset + 2] = 128;
  }
}

const image = new RawImage(pixels, width, height, 3);
const estimateDepth = await pipeline('depth-estimation', modelPath, {
  device: 'cpu',
  dtype: 'q8'
});
const output = await estimateDepth(image);
const depth = output?.depth;
if (!depth?.data || !depth.width || !depth.height || depth.data.length < depth.width * depth.height) {
  throw new Error('Depth model smoke test returned an invalid depth map');
}
const finite = Array.from(depth.data).filter(Number.isFinite);
if (finite.length < depth.width * depth.height * 0.99) {
  throw new Error('Depth model smoke test returned too many invalid depth values');
}
console.log('Depth Anything V2 Small Q8 model smoke test passed:', {
  width: depth.width,
  height: depth.height,
  channels: depth.channels,
  finitePixels: finite.length
});
