import assert from 'node:assert/strict';
import { createDepthLayerMasks, getDepthLayerBands, getDepthParallaxOffsets, getHotelDepthParallaxProfile } from '../src/depth-parallax.js';

const bands = getDepthLayerBands([0, 1, 2, 3, 4, 5, 6, 7, 8]);
assert.equal(bands.valid, true);
assert.equal(bands.count, 9);
assert.ok(bands.farMax < bands.nearMin);
assert.equal(bands.nearIsHigh, true);

const reversed = getDepthLayerBands([0, 1, 2, 3, 4, 5, 6, 7, 8], { nearIsHigh: false });
assert.equal(reversed.valid, true);
assert.ok(reversed.farMax < reversed.nearMin);

assert.equal(getDepthLayerBands([1, 1, 1]).valid, false);
assert.equal(getDepthLayerBands([1, Number.NaN]).valid, false);
assert.equal(getDepthLayerBands(null).valid, false);

const start = getDepthParallaxOffsets(0, 10);
const end = getDepthParallaxOffsets(1, 10);
assert.deepEqual(start.far, { x: 3.5, y: 0 });
assert.deepEqual(start.middle, { x: 10, y: 0 });
assert.deepEqual(start.near, { x: 18, y: 0 });
assert.deepEqual(end.far, { x: -3.5, y: 0 });
assert.deepEqual(end.middle, { x: -10, y: 0 });
assert.deepEqual(end.near, { x: -18, y: 0 });

const quarter = getDepthParallaxOffsets(0.25, 10);
assert.ok(Math.abs(quarter.middle.x - 6.875) < 1e-8, 'camera motion should ease in smoothly');
const diagonal = getDepthParallaxOffsets(0, 10, 'diagonal');
assert.ok(Math.abs(diagonal.middle.x - 10 / Math.sqrt(2)) < 1e-8);
assert.ok(Math.abs(diagonal.middle.y - 10 / Math.sqrt(2)) < 1e-8);
const diagonalReverse = getDepthParallaxOffsets(0, 10, 'diagonal-reverse');
assert.ok(diagonalReverse.middle.x > 0 && diagonalReverse.middle.y < 0);

assert.deepEqual(getHotelDepthParallaxProfile('房间全景', 0), {
  direction: 'diagonal', maxShiftRatio: 0.008
});
assert.deepEqual(getHotelDepthParallaxProfile('房间全景', 1), {
  direction: 'diagonal-reverse', maxShiftRatio: 0.008
});
assert.deepEqual(getHotelDepthParallaxProfile('设施细节', 0), {
  direction: 'horizontal', maxShiftRatio: 0.005
});
assert.deepEqual(getHotelDepthParallaxProfile('公共空间', 1), {
  direction: 'horizontal-reverse', maxShiftRatio: 0.007
});

const vertical = getDepthParallaxOffsets(0.5, 12, 'vertical');
assert.deepEqual(vertical.near, { x: 0, y: 0 });
const masks = createDepthLayerMasks([0, 1, 2, 3, 4, 5, 6, 7, 8]);
assert.equal(masks.valid, true);
for (let i = 0; i < masks.count; i++) {
  assert.ok(Math.abs(masks.far[i] + masks.middle[i] + masks.near[i] - 255) <= 1);
}
const reversedMasks = createDepthLayerMasks([0, 1, 2, 3, 4, 5, 6, 7, 8], { nearIsHigh: false });
assert.equal(reversedMasks.valid, true);
assert.ok(reversedMasks.near[0] > reversedMasks.far[0]);
assert.ok(reversedMasks.far[8] > reversedMasks.near[8]);
assert.equal(createDepthLayerMasks([1, 1, 1]).valid, false);

const clamped = getDepthParallaxOffsets(2, 5);
assert.deepEqual(clamped.middle, { x: -5, y: 0 });

console.log('Depth parallax foundation tests passed.');
