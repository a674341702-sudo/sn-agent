import assert from 'node:assert/strict';
import { getSequenceEdgeOpacity, getSpatialCrossfadeOpacity, mergeOpacityKeyframes } from '../src/sequence-opacity.js';
import { evaluateKeyframes } from '../src/keyframes.js';
const first = getSequenceEdgeOpacity(0, 3, 0, 4, 0.4);
assert.deepEqual(first, [
  { time: 0, value: 0, easing: 'easeOut' },
  { time: 0.4, value: 1, easing: 'easeInOut' }
]);
assert.equal(getSequenceEdgeOpacity(1, 3, 4, 4, 0.4), null);
assert.deepEqual(getSequenceEdgeOpacity(2, 3, 8, 4, 0.4), [
  { time: 8, value: 1, easing: 'easeInOut' },
  { time: 11.6, value: 1, easing: 'easeInOut' },
  { time: 12, value: 0, easing: 'easeIn' }
]);
assert.deepEqual(getSequenceEdgeOpacity(0, 1, 2, 4, 0.4), [
  { time: 2, value: 0, easing: 'easeOut' },
  { time: 2.4, value: 1, easing: 'easeInOut' },
  { time: 5.6, value: 1, easing: 'easeInOut' },
  { time: 6, value: 0, easing: 'easeIn' }
]);
assert.equal(getSequenceEdgeOpacity(0, 0, 0, 4, 0.4), null);
console.log('Sequence edge opacity tests passed.');

const spatialFade = getSpatialCrossfadeOpacity(5, 0.22);
assert.deepEqual(spatialFade, [
  { time: 5, value: 0, easing: 'easeOut' },
  { time: 5.22, value: 1, easing: 'easeInOut' }
]);
assert.equal(getSpatialCrossfadeOpacity(2, 0), null);
assert.deepEqual(mergeOpacityKeyframes(
  [
    { time: 5, value: 1, easing: 'easeInOut' },
    { time: 8.6, value: 1, easing: 'easeInOut' },
    { time: 9, value: 0, easing: 'easeIn' }
  ],
  spatialFade
), [
  { time: 5, value: 0, easing: 'easeOut' },
  { time: 5.22, value: 1, easing: 'easeInOut' },
  { time: 8.6, value: 1, easing: 'easeInOut' },
  { time: 9, value: 0, easing: 'easeIn' }
]);
assert.deepEqual(mergeOpacityKeyframes(
  [{ time: 5, value: 1 }],
  [{ time: 5, value: 0 }]
), [{ time: 5, value: 0, easing: 'linear' }]);
console.log('Spatial crossfade opacity tests passed.');

const fadeClip = { keyframes: { opacity: spatialFade } };
assert.equal(evaluateKeyframes(fadeClip.keyframes, 'opacity', 5), 0);
assert.ok(Math.abs(evaluateKeyframes(fadeClip.keyframes, 'opacity', 5.11) - 0.5) < 1e-10);
assert.equal(evaluateKeyframes(fadeClip.keyframes, 'opacity', 5.22), 1);
assert.equal(evaluateKeyframes(fadeClip.keyframes, 'opacity', 5.5), 1);
console.log('Spatial crossfade interpolation tests passed.');
