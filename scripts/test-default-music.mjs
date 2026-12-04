import assert from 'node:assert/strict';
import {
  DEFAULT_MUSIC_LOOP_SECONDS,
  DEFAULT_MUSIC_SAMPLE_RATE,
  getDefaultMusicChordPlan,
  resolveMerchantMusicStyle,
  encodeAudioBufferAsWav,
  createDefaultMusicFile,
  normalizeAudioBufferPeak
} from '../src/default-music.js';

const plan = getDefaultMusicChordPlan();
assert.equal(resolveMerchantMusicStyle('餐饮探店'), 'dining');
assert.equal(resolveMerchantMusicStyle('酒店民宿'), 'hotel');
assert.equal(resolveMerchantMusicStyle('美容美发'), 'beauty');
assert.equal(resolveMerchantMusicStyle('商品宣传'), 'retail');
assert.notDeepEqual(getDefaultMusicChordPlan('餐饮探店'), getDefaultMusicChordPlan('酒店民宿'),
  'merchant industries should receive distinct original music arrangements');
const normalizationChannels = [
  Float32Array.from([0.1, -0.05, 0.025]),
  Float32Array.from([0.02, -0.08, 0.04])
];
const normalization = normalizeAudioBufferPeak({
  numberOfChannels: 2,
  length: 3,
  getChannelData: index => normalizationChannels[index]
}, 0.85);
assert.ok(Math.abs(normalizationChannels[0][0] - 0.85) < 1e-6,
  'generated music should be normalized before the timeline gain is applied');
assert.ok(Math.abs(Math.max(...normalizationChannels.flatMap(channel => Array.from(channel, Math.abs))) - 0.85) < 1e-6,
  'normalization must target a safe peak without clipping');
assert.equal(normalizeAudioBufferPeak({
  numberOfChannels: 1, length: 2, getChannelData: () => new Float32Array(2)
}).gain, 1, 'silence must remain silence');
assert.equal(plan.length, 4, 'the default 12-second ambient bed should use four harmonic sections');
const storyPlan = getDefaultMusicChordPlan('酒店民宿', [
  { start: 0, duration: 3, role: '门店开场', caption: '酒店亮相' },
  { start: 3, duration: 4, role: '环境空间介绍', caption: '空间舒适' },
  { start: 7, duration: 3, role: '设施细节', caption: '品质细节' },
  { start: 10, duration: 4, role: '预订引导', caption: '欢迎预订' }
], 15);
assert.equal(storyPlan.length, 5, 'a 15-second video should receive a full-length five-section score');
const briefOpening = getDefaultMusicChordPlan('酒店民宿', [
  { start: 0.1, duration: 0.2, role: '门头开场', caption: '欢迎光临' }
], 12);
assert.equal(briefOpening[0].section, '开场',
  'short story beats must still influence the overlapping music section even when they do not cover its midpoint');
assert.equal(storyPlan[0].section, '开场');
assert.equal(storyPlan[1].section, '铺垫');
assert.equal(storyPlan[2].section, '细节');
assert.equal(storyPlan[3].section, '收束');
assert.equal(storyPlan.at(-1).end, 15);
const longStoryPlan = getDefaultMusicChordPlan('酒店民宿', [], 82.7);
assert.equal(longStoryPlan.at(-1).end, 82.7,
  'the original music bed must cover a long merchant video rather than silently stopping at 60 seconds');
assert.ok(longStoryPlan.length > storyPlan.length,
  'longer merchant videos should receive enough evolving music sections');
assert.ok(storyPlan[0].energy > storyPlan[1].energy, 'the hook should have more musical energy than the setup');
assert.ok(storyPlan[1].energy < storyPlan[2].energy, 'the reveal/detail should lift energy after the setup');
assert.ok(storyPlan[3].energy < storyPlan[2].energy, 'the call to action should settle the score');
assert.ok(storyPlan.every((chord, index) => chord.end > chord.start &&
  (index === 0 ? chord.start === 0 : chord.start === storyPlan[index - 1].end)),
  'story score sections must remain continuous without gaps');

assert.equal(plan[0].start, 0);
assert.equal(plan.at(-1).end, DEFAULT_MUSIC_LOOP_SECONDS);
assert.ok(plan.every((chord, index) =>
  chord.notes.length === 4 &&
  chord.end > chord.start &&
  (index === 0 || chord.start === plan[index - 1].end)
), 'chord segments must be continuous and contain four notes');
assert.equal(DEFAULT_MUSIC_SAMPLE_RATE, 22050);

const channels = [
  Float32Array.from([0, 0.5, -0.5, 1]),
  Float32Array.from([0.25, -0.25, 0.75, -1])
];
const wav = encodeAudioBufferAsWav({
  numberOfChannels: 2,
  length: 4,
  sampleRate: 22050,
  getChannelData: index => channels[index]
});
assert.equal(wav.type, 'audio/wav');
assert.equal(wav.size, 44 + 4 * 2 * 2);
const bytes = new Uint8Array(await wav.arrayBuffer());
assert.equal(new TextDecoder().decode(bytes.slice(0, 4)), 'RIFF');
assert.equal(new TextDecoder().decode(bytes.slice(8, 12)), 'WAVE');
assert.equal(new DataView(bytes.buffer).getUint16(22, true), 2);
assert.equal(new DataView(bytes.buffer).getUint32(24, true), 22050);

const originalOffline = globalThis.OfflineAudioContext;
const originalWebkitOffline = globalThis.webkitOfflineAudioContext;
const originalFile = globalThis.File;
let oscillatorCount = 0;
let filterCount = 0;
let renderShape = null;
class TestFile extends Blob {
  constructor(parts, name, options = {}) {
    super(parts, options);
    this.name = name;
    this.lastModified = options.lastModified ?? Date.now();
  }
}
class TestOfflineAudioContext {
  constructor(channels, frames, sampleRate) {
    renderShape = { channels, frames, sampleRate };
    this.destination = {};
  }
  createGain() {
    return {
      gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect() {}
    };
  }
  createBiquadFilter() {
    filterCount++;
    return { type: '', frequency: { value: 0 }, Q: { value: 0 }, connect() {} };
  }
  createOscillator() {
    oscillatorCount++;
    return {
      type: '',
      frequency: { value: 0 },
      connect() {},
      start() {},
      stop() {}
    };
  }
  async startRendering() {
    const channels = [
      new Float32Array([0, 0.1]),
      new Float32Array([0, -0.1])
    ];
    return {
      numberOfChannels: 2,
      length: 2,
      sampleRate: DEFAULT_MUSIC_SAMPLE_RATE,
      getChannelData: channel => channels[channel]
    };
  }
}
try {
  globalThis.OfflineAudioContext = TestOfflineAudioContext;
  globalThis.webkitOfflineAudioContext = undefined;
  globalThis.File = TestFile;
  const generatedDuration = 82.7;
  const generatedSections = getDefaultMusicChordPlan('酒店民宿', [], generatedDuration).length;
  const generated = await createDefaultMusicFile({ industry: '酒店民宿', durationSeconds: generatedDuration });
  assert.equal(oscillatorCount, generatedSections * 5, 'the full-length arrangement should use sustained chord pads and bass only, with no short pluck/beep tones');
  assert.equal(filterCount, generatedSections * 4, 'only sustained chord pads should use soft filtering');
  assert.deepEqual(renderShape, {
    channels: 2,
    frames: Math.ceil(DEFAULT_MUSIC_SAMPLE_RATE * generatedDuration),
    sampleRate: DEFAULT_MUSIC_SAMPLE_RATE
  });
  assert.equal(generated.name, 'xiaozhi-original-default-music.wav');
  assert.equal(generated.type, 'audio/wav');
  assert.ok(generated.size > 44, 'generated file must contain PCM audio data');
  const generatedWav = new DataView(await generated.arrayBuffer());
  const generatedPcmPeak = Math.max(
    Math.abs(generatedWav.getInt16(44, true) / 32768),
    Math.abs(generatedWav.getInt16(46, true) / 32768),
    Math.abs(generatedWav.getInt16(48, true) / 32768),
    Math.abs(generatedWav.getInt16(50, true) / 32768)
  );
  assert.ok(generatedPcmPeak > 0.8, 'generated background music must not be nearly silent before timeline volume control');
} finally {
  if (originalOffline === undefined) delete globalThis.OfflineAudioContext;
  else globalThis.OfflineAudioContext = originalOffline;
  if (originalWebkitOffline === undefined) delete globalThis.webkitOfflineAudioContext;
  else globalThis.webkitOfflineAudioContext = originalWebkitOffline;
  if (originalFile === undefined) delete globalThis.File;
  else globalThis.File = originalFile;
}

console.log('内置原创配乐结构与 WAV 编码测试通过');
