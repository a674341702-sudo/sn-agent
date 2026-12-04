import assert from 'node:assert/strict';
import { resolveMobileExportFrameRate } from '../src/export-frame-rate.js';

const normal = resolveMobileExportFrameRate(20, 30, 900);
assert.deepEqual(normal, { fps: 30, requestedFps: 30, totalFrames: 600, adjusted: false });

// A 65-second merchant video must retain its complete duration on a phone.
// Lower the frame rate to fit the 900-frame safety cap instead of rejecting it.
const long = resolveMobileExportFrameRate(65.17, 24, 900);
assert.equal(long.fps, 13);
assert.equal(long.totalFrames, 848);
assert.equal(long.adjusted, true);
assert.ok(long.totalFrames <= 900);
assert.ok(long.totalFrames / long.fps >= 65.17);

const alreadyLow = resolveMobileExportFrameRate(65.17, 12, 900);
assert.equal(alreadyLow.fps, 12);
assert.equal(alreadyLow.adjusted, false);

assert.throws(() => resolveMobileExportFrameRate(100, 24, 900), /分段导出/);
assert.throws(() => resolveMobileExportFrameRate(10, 0, 900), /参数无效/);
assert.throws(() => resolveMobileExportFrameRate(10, 24, 0), /参数无效/);
console.log('Mobile export frame-rate adaptation tests passed.');
