import assert from 'node:assert/strict';
import { getPhotoMotionKeyframes } from '../src/photo-motion.js';

const first = getPhotoMotionKeyframes(0, 1080, 1920, 2, 4);
assert.deepEqual(first.scale.map(k => k.value), [1.035, 1.075]);
assert.deepEqual(first.x.map(k => k.value), [-8.64, 8.64]);
assert.deepEqual(first.y.map(k => k.value), [0, 0]);
assert.deepEqual(first.scale.map(k => k.time), [2, 6]);

const second = getPhotoMotionKeyframes(1, 1080, 1920, 0, 5);
assert.deepEqual(second.scale.map(k => k.value), [1.075, 1.035]);
assert.deepEqual(second.x.map(k => k.value), [0, 0]);
assert.deepEqual(second.y.map(k => k.value), [-11.52, 11.52]);

const third = getPhotoMotionKeyframes(2, 1000, 1000, 1, 3);
assert.deepEqual(third.x.map(k => k.value), [8, -8]);
assert.deepEqual(third.y.map(k => k.value), [0, 0]);
for (const frame of [...first.scale, ...first.x, ...first.y]) {
  assert.ok(Number.isFinite(frame.value));
  assert.equal(frame.easing, 'easeInOut');
}

const invalid = getPhotoMotionKeyframes(Number.NaN, Number.NaN, Infinity, Number.NaN, Infinity);
for (const frame of [...invalid.scale, ...invalid.x, ...invalid.y]) {
  assert.ok(Number.isFinite(frame.time), 'invalid timing must not produce non-finite keyframe timestamps');
  assert.ok(Number.isFinite(frame.value), 'invalid dimensions must not produce non-finite motion values');
}
assert.deepEqual(invalid.scale.map(frame => frame.time), [0, 0]);
const negativeDuration = getPhotoMotionKeyframes(0, 720, 1280, 3, -4);
assert.deepEqual(negativeDuration.scale.map(frame => frame.time), [3, 3], 'negative duration should collapse safely to a zero-length motion interval');

console.log('Gentle photo motion tests passed.');

const storefront = getPhotoMotionKeyframes(0, 720, 1280, 1, 4, '门店亮相');
assert.ok(Math.abs(storefront.x[0].value - 20.16) < 1e-9 && Math.abs(storefront.x[1].value + 20.16) < 1e-9);
assert.deepEqual(storefront.scale.map(k => k.value), [1.075, 1.12]);

const hotelRoom = getPhotoMotionKeyframes(1, 720, 1280, 2, 5, '房间全景');
assert.ok(Math.abs(hotelRoom.x[0].value + 15.84) < 1e-9 && Math.abs(hotelRoom.x[1].value - 15.84) < 1e-9);
assert.deepEqual(hotelRoom.y.map(k => k.value), [10.24, -10.24]);
assert.deepEqual(hotelRoom.scale.map(k => k.value), [1.045, 1.095]);

const foodDetail = getPhotoMotionKeyframes(2, 720, 1280, 0, 3, '菜品细节');
assert.deepEqual(foodDetail.scale.map(k => k.value), [1.035, 1.14]);

console.log('Shot-role director motion tests passed.');

const directedPush = getPhotoMotionKeyframes(0, 1000, 1600, 2, 4, '菜品特写', 'push_in');
assert.ok(directedPush.scale.every((frame, index) => Math.abs(frame.value - [1.060675, 1.14695][index]) < 1e-9));
assert.deepEqual(directedPush.x.map(frame => frame.value), [0, 0]);
const directedPan = getPhotoMotionKeyframes(0, 1000, 1600, 0, 3, '空间展示', 'pan_left_to_right');
assert.deepEqual(directedPan.x.map(frame => frame.value), [-24, 24]);
const directedTilt = getPhotoMotionKeyframes(0, 1000, 1600, 0, 3, '客房', 'tilt_up');
assert.deepEqual(directedTilt.y.map(frame => frame.value), [32, -32]);
console.log('Director-selected camera motion tests passed.');

const focusedPush = getPhotoMotionKeyframes(0, 1000, 1600, 0, 3, '菜品特写', 'push_in', { x: 0.8, y: 0.25 });
assert.ok(focusedPush.x[1].value < 0, 'right-side subject should be brought toward frame center');
assert.ok(focusedPush.y[1].value > 0, 'upper subject should be brought toward frame center');
const centeredFocus = getPhotoMotionKeyframes(0, 1000, 1600, 0, 3, '菜品特写', 'push_in', { x: 0.5, y: 0.5 });
assert.deepEqual(centeredFocus.x.map(frame => frame.value), [0, 0]);
const invalidFocus = getPhotoMotionKeyframes(0, 1000, 1600, 0, 3, '菜品特写', 'push_in', { x: 2, y: -1 });
assert.deepEqual(invalidFocus.x.map(frame => frame.value), [0, 0]);
console.log('Subject-aware camera focus tests passed.');

const cinematicPush = getPhotoMotionKeyframes(0, 1000, 1600, 1, 4, '产品特写', 'cinematic_push_in');
assert.ok(cinematicPush.scale.every((frame, index) => Math.abs(frame.value - [1.040375, 1.111425, 1.1774][index]) < 1e-9));
assert.deepEqual(cinematicPush.scale.map(frame => frame.time), [1, 3.32, 5]);
const reveal = getPhotoMotionKeyframes(0, 1000, 1600, 0, 5, '空间展示', 'reveal_left_to_right');
assert.deepEqual(reveal.x.map(frame => frame.value), [-38, -6, 38]);
const wideShot = getPhotoMotionKeyframes(0, 1000, 1600, 0, 5, '门店环境', '', null, 'wide');
const detailShot = getPhotoMotionKeyframes(0, 1000, 1600, 0, 5, '产品', '', null, 'detail');
assert.ok(wideShot.scale[1].value < detailShot.scale[1].value, 'wide shots should move more gently than detail shots');
console.log('Cinematic multi-phase camera motion tests passed.');

import { getMerchantShotPlan } from '../src/merchant-templates.js';

const fallbackStory = getMerchantShotPlan('酒店民宿', 6);
assert.deepEqual(fallbackStory.map(shot => shot.story_beat), [
  'hook', 'reveal', 'setup', 'detail', 'proof', 'cta'
]);
assert.deepEqual(fallbackStory.map(shot => shot.motion), [
  'reveal_left_to_right', 'reveal_right_to_left', 'cinematic_push_in',
  'reveal_right_to_left', 'cinematic_pull_out', 'cinematic_pull_out'
], 'hotel exterior and room-wide shots should reveal the space, while facility/traffic details push in');
assert.equal(new Set(fallbackStory.map(shot => shot.motion)).size, 4,
  'fallback storyboard should vary camera movement across consecutive shots');
assert.deepEqual(fallbackStory.map(shot => shot.transition_out), [
  'cut', 'crossfade', 'cut', 'cut', 'crossfade', 'cut'
], 'fallback editing should use dissolves selectively on reveal and proof beats');
const shortFallbackStory = getMerchantShotPlan('餐饮探店', 3);
assert.deepEqual(shortFallbackStory.map(shot => shot.story_beat), ['hook', 'reveal', 'setup']);
assert.deepEqual(shortFallbackStory.map(shot => shot.transition_out), ['cut', 'crossfade', 'cut']);
console.log('Fallback merchant story beats and camera movement tests passed.');


import { getShotTransitionDuration } from '../src/shot-continuity.js';
assert.equal(getShotTransitionDuration({ hasNextShot: false, currentShot: { transition_out: 'crossfade' } }), 0,
  'the final shot must never extend beyond the requested runtime');
assert.equal(getShotTransitionDuration({
  hasNextShot: true,
  currentShot: { role: '门店亮相' },
  nextShot: { role: '店内环境' },
  currentMediaType: 'image',
  nextMediaType: 'image'
}), 0.18, 'storefront-to-interior establishing stills should use a short spatial bridge');
assert.equal(getShotTransitionDuration({
  hasNextShot: true,
  currentShot: { role: '房间全景' },
  nextShot: { role: '公共空间' },
  currentMediaType: 'image',
  nextMediaType: 'image',
  currentIsHotelSpatial: true,
  nextIsHotelSpatial: true
}), 0.22, 'hotel spatial dissolves should retain their existing duration');
assert.equal(getShotTransitionDuration({
  hasNextShot: true,
  currentShot: { role: '菜品特写' },
  nextShot: { role: '产品细节' },
  currentMediaType: 'image',
  nextMediaType: 'image'
}), 0, 'detail shots should keep crisp cuts');
assert.equal(getShotTransitionDuration({
  hasNextShot: true,
  currentShot: { role: '门店亮相', transition_out: 'crossfade' },
  nextShot: { role: '菜品特写' },
  currentMediaType: 'image',
  nextMediaType: 'image'
}), 0.28, 'explicit director transitions must take priority');
assert.equal(getShotTransitionDuration({
  hasNextShot: true,
  currentShot: { role: '门店亮相' },
  nextShot: { role: '店内环境' },
  currentMediaType: 'video',
  nextMediaType: 'image'
}), 0.12, 'video-to-image establishing transitions use a source-bounded dissolve');
console.log('Merchant spatial shot continuity tests passed.');

const directedWide = getPhotoMotionKeyframes(0, 1000, 1600, 0, 4, '空间展示', 'cinematic_push_in', null, 'wide');
const directedMedium = getPhotoMotionKeyframes(0, 1000, 1600, 0, 4, '空间展示', 'cinematic_push_in', null, 'medium');
const directedClose = getPhotoMotionKeyframes(0, 1000, 1600, 0, 4, '空间展示', 'cinematic_push_in', null, 'close_up');
const directedDetail = getPhotoMotionKeyframes(0, 1000, 1600, 0, 4, '空间展示', 'cinematic_push_in', null, 'detail');
assert.ok(directedWide.scale[0].value < directedMedium.scale[0].value);
assert.ok(directedMedium.scale[0].value < directedClose.scale[0].value);
assert.ok(directedClose.scale[0].value < directedDetail.scale[0].value);
assert.ok(directedDetail.scale.every(frame => frame.value <= 1.24), 'shot-size framing must stay within the crop safety cap');
console.log('Director shot-size framing tests passed.');
