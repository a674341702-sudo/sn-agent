import assert from 'node:assert/strict';
import { getDirectorShotDurations } from '../src/shot-pacing.js';

const beats = [
  { story_beat: 'hook' }, { story_beat: 'reveal' }, { story_beat: 'setup' },
  { story_beat: 'detail' }, { story_beat: 'proof' }, { story_beat: 'cta' }
];
const durations = getDirectorShotDurations(beats, 30);
assert.equal(durations.length, beats.length);
assert.ok(Math.abs(durations.reduce((sum, value) => sum + value, 0) - 30) <= 0.01,
  'beat-based pacing must preserve the requested runtime');
assert.ok(durations[0] > durations[3], 'the hook should receive more time than a detail insert');
assert.ok(durations[1] > durations[3], 'the reveal should receive more time than a detail insert');
assert.ok(durations[4] > durations[3], 'the proof beat should breathe longer than a detail insert');
assert.ok(durations[3] < durations[2], 'detail inserts should be brisker than setup');

const explicit = getDirectorShotDurations([
  { story_beat: 'detail', duration_seconds: 8 },
  { story_beat: 'hook', duration_seconds: 2 }
], 20);
assert.ok(explicit[0] > explicit[1], 'explicit director timing weights must override beat defaults');

const tiny = getDirectorShotDurations(beats, 6);
assert.equal(tiny.length, beats.length);
assert.ok(Math.abs(tiny.reduce((sum, value) => sum + value, 0) - 6) <= 0.01,
  'short videos must still fit the target runtime');
console.log('Story-beat-driven director pacing tests passed.');
