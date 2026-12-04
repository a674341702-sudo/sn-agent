import assert from 'node:assert/strict';
import { inspectAudioBufferSignal, normalizeAudioBufferPeak } from '../src/audio-buffer-validation.js';

function buffer(channels) {
  const data = channels.map(values => Float32Array.from(values));
  return {
    numberOfChannels: data.length,
    length: data[0]?.length || 0,
    getChannelData(index) { return data[index]; }
  };
}

const valid = inspectAudioBufferSignal(buffer([[0.1, -0.1, 0.2], [0.1, -0.1, 0.2]]));
assert.ok(valid.peak > 0.19 && valid.peak < 0.21);
assert.ok(valid.rms > 0.1);
assert.equal(valid.clippedSamples, false);
assert.throws(() => inspectAudioBufferSignal(buffer([[0, 0, 0]])), /接近静音/);
assert.throws(() => inspectAudioBufferSignal(buffer([[0, Number.NaN, 0.2]])), /无效音频采样/);
assert.throws(() => inspectAudioBufferSignal({ numberOfChannels: 3, length: 1, getChannelData: () => new Float32Array(1) }), /格式无效/);

const hotMix = buffer([[1.4, -1.2, 0.7], [0.5, -0.4, 0.2]]);
const normalization = normalizeAudioBufferPeak(hotMix, 0.9);
assert.ok(Math.abs(normalization.gain - (0.9 / 1.4)) < 1e-6);
const normalized = inspectAudioBufferSignal(hotMix);
assert.ok(normalized.peak <= 0.900001, 'mix peak must be reduced below clipping');
assert.equal(normalized.clippedSamples, false);
assert.ok(Math.abs(hotMix.getChannelData(1)[0] - (0.5 * normalization.gain)) < 1e-6,
  'the same gain must preserve voice/music balance across channels');

const quietMix = buffer([[0.2, -0.1]]);
const quietNormalization = normalizeAudioBufferPeak(quietMix, 0.9);
assert.equal(quietNormalization.gain, 1, 'quiet mixes must not be amplified');
assert.ok(Math.abs(quietMix.getChannelData(0)[0] - 0.2) < 1e-6);
assert.ok(Math.abs(quietMix.getChannelData(0)[1] + 0.1) < 1e-6);

console.log('Rendered audio signal validation and peak normalization tests passed.');
