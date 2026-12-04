import assert from 'node:assert/strict';
import { hasActiveTimelineAudio } from '../src/export-audio-requirement.js';

const audio = { type: 'audio', file: { name: 'voice.mp3' }, volume: 1, trackId: 'voice' };
const tracks = [{ id: 'voice', visible: true, muted: false }];
assert.equal(hasActiveTimelineAudio({ clips: [audio], tracks }), true);
assert.equal(hasActiveTimelineAudio({ clips: [{ ...audio, volume: 0 }], tracks }), false);
assert.equal(hasActiveTimelineAudio({ clips: [{ ...audio, volume: 0, keyframes: { volume: [{ time: 0, value: 0.5 }] } }], tracks }), true);
assert.equal(hasActiveTimelineAudio({ clips: [audio], tracks: [{ id: 'voice', visible: false, muted: false }] }), false);
assert.equal(hasActiveTimelineAudio({ clips: [audio], tracks: [{ id: 'voice', visible: true, muted: true }] }), false);
assert.equal(hasActiveTimelineAudio({ clips: [{ ...audio, file: null, src: null }] }), false);
assert.equal(hasActiveTimelineAudio({ clips: [{ ...audio, type: 'video' }] }), false);
console.log('导出音频必需性检查通过：防止有效音轨解码为空时静默导出。');
