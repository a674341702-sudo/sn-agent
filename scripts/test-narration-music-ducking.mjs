import assert from 'node:assert/strict';
import { getNarrationAwareMusicKeyframes, getClipLocalNarrationWindows } from '../src/narration-music-ducking.js';

const points = getNarrationAwareMusicKeyframes(30, 0.12, [
  { start: 4, end: 7 },
  { start: 12, end: 15 }
]);
assert.deepEqual(points.map(p => p.time), [0, 1.2, 3.82, 4, 7, 7.42, 11.82, 12, 15, 15.42, 28.8, 30]);
assert.equal(points.find(p => p.time === 4).value, 0.036);
assert.equal(points.find(p => p.time === 7).value, 0.036);
assert.equal(points.find(p => p.time === 7.42).value, 0.12);
assert.ok(points.every(p => p.time >= 0 && p.time <= 30 && Number.isFinite(p.value)));

const merged = getNarrationAwareMusicKeyframes(10, 0.2, [
  { start: 2, end: 4 },
  { start: 4.5, end: 6 }
]);
assert.equal(merged.filter(p => p.value < 0.2).length, 4, 'nearby narration windows should merge into one duck region with one down/up pair');
assert.deepEqual(getNarrationAwareMusicKeyframes(0, 0.1, []), []);
assert.deepEqual(getNarrationAwareMusicKeyframes(5, 0.1, [{ start: -3, end: 0 }]).map(p => p.time), [0, 1.2, 3.8, 5]);
console.log('Narration-aware music ducking tests passed');

const localWindows = getClipLocalNarrationWindows(5, 4, [
  { start: 3, end: 6 },
  { start: 8, end: 10 },
  { start: 10, end: 12 },
  { start: 9, end: 8 }
]);
assert.deepEqual(localWindows, [
  { start: 0, end: 1 },
  { start: 3, end: 4 }
], 'camera audio ducking must clip global narration windows to the video clip-local timeline');
assert.deepEqual(getClipLocalNarrationWindows(0, 0, [{ start: 0, end: 1 }]), []);
console.log('Clip-local camera audio ducking tests passed');
