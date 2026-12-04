import assert from 'node:assert/strict';
import {
  clearDepthParallaxLayers,
  createDepthLayerCanvases,
  getDepthLayerBands,
  getHotelDepthParallaxProfile,
  renderDepthParallaxLayers,
  setDepthParallaxLayers
} from '../src/depth-parallax.js';

function makeCanvas(width, height) {
  const canvas = { width, height, image: null };
  const context = {
    drawImage() {},
    getImageData() {
      return { data: new Uint8ClampedArray(width * height * 4).fill(100), width, height };
    },
    createImageData(w, h) {
      return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    },
    putImageData(image) { canvas.image = image; }
  };
  canvas.getContext = () => context;
  return canvas;
}

const histogramBands = getDepthLayerBands(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8]));
const floatBands = getDepthLayerBands(new Float32Array([0, 1, 2, 3, 4, 5, 6, 7, 8]));
assert.equal(histogramBands.valid, true);
assert.equal(histogramBands.count, 9);
assert.ok(Math.abs(histogramBands.farMax - floatBands.farMax) < 1e-8);
assert.ok(Math.abs(histogramBands.nearMin - floatBands.nearMin) < 1e-8);
assert.equal(getDepthLayerBands(new Uint8Array([128, 128, 128])).valid, false);

const source = { width: 4, height: 2 };
const layers = createDepthLayerCanvases(source, [0, 1, 2, 3, 4, 5, 6, 7], 4, 2, {
  canvasFactory: makeCanvas,
  maxDimension: 4
});
assert.equal(layers.width, 4);
assert.equal(layers.height, 2);
for (const name of ['far', 'middle', 'near']) {
  assert.equal(layers[name].image.data.length, 4 * 2 * 4);
}
assert.throws(() => createDepthLayerCanvases(source, [1, 1, 1, 1], 2, 2, { canvasFactory: makeCanvas }), /景深变化/);

const clip = { startTime: 2, duration: 4, width: 1000, height: 600 };
assert.equal(setDepthParallaxLayers(clip, layers), true);
const calls = [];
const state = [];
const ctx = {
  globalAlpha: 1,
  globalCompositeOperation: 'source-over',
  filter: 'none',
  save() { calls.push(['save']); state.push({ globalAlpha: this.globalAlpha, globalCompositeOperation: this.globalCompositeOperation, filter: this.filter }); },
  restore() { calls.push(['restore']); Object.assign(this, state.pop()); },
  translate(x, y) { calls.push(['translate', x, y]); }
};
const draw = (_ctx, element) => calls.push(['draw', element]);
assert.equal(renderDepthParallaxLayers(ctx, clip, 2, draw), true);
assert.deepEqual(calls.filter(call => call[0] === 'draw').map(call => call[1]), [layers.far, layers.middle, layers.near]);
assert.equal(ctx.globalCompositeOperation, 'source-over');
calls.length = 0;
assert.equal(renderDepthParallaxLayers(ctx, clip, 6, draw), true);
assert.equal(calls.filter(call => call[0] === 'translate').length, 3);
const diagonalClip = { startTime: 0, duration: 2, width: 1000, height: 600 };
assert.equal(setDepthParallaxLayers(diagonalClip, layers, {
  direction: 'diagonal-reverse',
  maxShiftRatio: 0.008
}), true);
const diagonalCalls = [];
const diagonalContext = {
  globalAlpha: 1,
  globalCompositeOperation: 'source-over',
  filter: 'none',
  save() {},
  restore() {},
  translate(x, y) { diagonalCalls.push([x, y]); }
};
assert.equal(renderDepthParallaxLayers(diagonalContext, diagonalClip, 0, draw), true);
assert.ok(diagonalCalls.some(([x, y]) => x !== 0 && y !== 0), 'stored diagonal direction must move both axes');
clearDepthParallaxLayers(diagonalClip);

clearDepthParallaxLayers(clip);
assert.equal(renderDepthParallaxLayers(ctx, clip, 3, draw), false);
console.log('Depth parallax renderer tests passed.');

assert.deepEqual(
  getHotelDepthParallaxProfile('房间全景', 0, 'pan_left_to_right'),
  { direction: 'horizontal', maxShiftRatio: 0.008 }
);
assert.deepEqual(
  getHotelDepthParallaxProfile('房间全景', 0, 'tilt_up'),
  { direction: 'vertical', maxShiftRatio: 0.008 }
);
assert.deepEqual(
  getHotelDepthParallaxProfile('公共空间', 1, 'pan_right_to_left'),
  { direction: 'horizontal-reverse', maxShiftRatio: 0.007 }
);
assert.deepEqual(
  getHotelDepthParallaxProfile('房间全景', 1, 'reveal_left_to_right'),
  { direction: 'horizontal', maxShiftRatio: 0.008 },
  'depth parallax must follow the director-selected left-to-right reveal'
);
assert.deepEqual(
  getHotelDepthParallaxProfile('房间全景', 0, 'reveal_right_to_left'),
  { direction: 'horizontal-reverse', maxShiftRatio: 0.008 },
  'depth parallax must follow the director-selected right-to-left reveal'
);
assert.deepEqual(
  getHotelDepthParallaxProfile('公共空间', 0, 'tilt_reveal_up'),
  { direction: 'vertical', maxShiftRatio: 0.007 },
  'depth parallax must follow the director-selected upward reveal'
);
assert.deepEqual(
  getHotelDepthParallaxProfile('公共空间', 0, 'tilt_reveal_down'),
  { direction: 'vertical-reverse', maxShiftRatio: 0.007 },
  'depth parallax must follow the director-selected downward reveal'
);
console.log('Director-selected hotel depth direction tests passed.');
