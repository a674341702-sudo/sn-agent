/**
 * Creates a short, original instrumental bed locally in the browser.
 * The arrangement uses sustained, softly filtered chords and a restrained bass.
 * It deliberately avoids short plucked tones that can sound like electronic beeps.
 * It makes no network request and uses no third-party music sample.
 */
export const DEFAULT_MUSIC_SAMPLE_RATE = 22050;
export const DEFAULT_MUSIC_LOOP_SECONDS = 12;

const MUSIC_STYLES = Object.freeze({
  default: { label: '均衡轻音乐', semitones: 0, padLevel: 1 },
  dining: { label: '明亮轻快', semitones: 2, padLevel: 0.92 },
  hotel: { label: '舒缓轻奢', semitones: -2, padLevel: 1.08 },
  beauty: { label: '柔和优雅', semitones: 5, padLevel: 0.9 },
  retail: { label: '活力时尚', semitones: 4, padLevel: 0.88 },
  leisure: { label: '轻松氛围', semitones: 1, padLevel: 0.96 }
});

export function resolveMerchantMusicStyle(industry = '') {
  const value = String(industry || '').toLowerCase();
  if (/餐饮|美食|探店|咖啡/.test(value)) return 'dining';
  if (/酒店|民宿/.test(value)) return 'hotel';
  if (/美容|美发|美甲|美业/.test(value)) return 'beauty';
  if (/商品|产品|服装|零售|穿搭/.test(value)) return 'retail';
  if (/休闲|娱乐|运动/.test(value)) return 'leisure';
  return 'default';
}

const BASE_CHORDS = [
  [130.81, 164.81, 196.00, 246.94],
  [110.00, 130.81, 164.81, 196.00],
  [87.31, 110.00, 130.81, 164.81],
  [98.00, 123.47, 146.83, 220.00]
];

function resolveStoryEnergy(beat = {}) {
  const text = [beat.beat, beat.type, beat.role, beat.scene, beat.caption, beat.name]
    .filter(Boolean).join(' ').toLowerCase();
  if (/cta|结尾|预约|预订|到店|购买|咨询|行动引导/.test(text)) return { energy: 0.78, section: '收束' };
  if (/hook|开场|门头|亮相|吸引|引入/.test(text)) return { energy: 1.12, section: '开场' };
  if (/reveal|产品|菜品|招牌|客房|主打|展示/.test(text)) return { energy: 1.18, section: '亮点' };
  if (/detail|细节|品质|服务|proof|证明|评价/.test(text)) return { energy: 1.04, section: '细节' };
  if (/setup|环境|空间|介绍|铺垫/.test(text)) return { energy: 0.9, section: '铺垫' };
  return { energy: 1, section: '叙事' };
}

/**
 * Build a full-length local score whose dynamics follow the director's shot
 * sequence. No samples or network assets are used; the same harmonic palette
 * evolves with the actual timeline instead of restarting every 12 seconds.
 */
export function getDefaultMusicChordPlan(industry = '', storyBeats = [], durationSeconds = DEFAULT_MUSIC_LOOP_SECONDS) {
  const style = MUSIC_STYLES[resolveMerchantMusicStyle(industry)];
  const duration = Number.isFinite(Number(durationSeconds))
    ? Math.max(5, Math.min(180, Number(durationSeconds)))
    : DEFAULT_MUSIC_LOOP_SECONDS;
  const count = Math.max(2, Math.ceil(duration / 3));
  const segmentDuration = duration / count;
  const beats = Array.from(storyBeats || []).map(beat => ({
    ...beat,
    start: Number(beat?.start),
    end: Number(beat?.start) + Math.max(0, Number(beat?.duration) || 0)
  }));
  const ratio = 2 ** (style.semitones / 12);
  return Array.from({ length: count }, (_, index) => {
    const start = index * segmentDuration;
    const end = index === count - 1 ? duration : (index + 1) * segmentDuration;
    const beat = beats.reduce((best, item) => {
      if (!Number.isFinite(item.start) || !Number.isFinite(item.end) || item.end <= item.start) return best;
      const overlap = Math.max(0, Math.min(end, item.end) - Math.max(start, item.start));
      return overlap > (best?.overlap || 0) ? { item, overlap } : best;
    }, null)?.item;
    const resolved = resolveStoryEnergy(beat || {});
    // Slightly soften the final chord so the end card feels intentional.
    const ending = index === count - 1 ? 0.9 : 1;
    return {
      start,
      end,
      notes: BASE_CHORDS[index % BASE_CHORDS.length].map(note => Number((note * ratio).toFixed(2))),
      energy: resolved.energy * ending,
      section: resolved.section
    };
  });
}

export function encodeAudioBufferAsWav(buffer) {
  if (!buffer || !Number.isInteger(buffer.numberOfChannels) || buffer.numberOfChannels < 1 ||
      !Number.isInteger(buffer.length) || buffer.length < 1 ||
      !Number.isFinite(buffer.sampleRate) || buffer.sampleRate < 1) {
    throw new TypeError('无效的音频缓冲区');
  }
  const channels = buffer.numberOfChannels;
  const bytesPerSample = 2;
  const dataLength = buffer.length * channels * bytesPerSample;
  const output = new ArrayBuffer(44 + dataLength);
  const view = new DataView(output);
  const writeText = (offset, value) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  writeText(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeText(8, 'WAVE');
  writeText(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeText(36, 'data');
  view.setUint32(40, dataLength, true);
  let offset = 44;
  const channelData = Array.from({ length: channels }, (_, channel) => buffer.getChannelData(channel));
  for (let frame = 0; frame < buffer.length; frame++) {
    for (let channel = 0; channel < channels; channel++) {
      const sample = Math.max(-1, Math.min(1, channelData[channel][frame] || 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += bytesPerSample;
    }
  }
  return new Blob([output], { type: 'audio/wav' });
}

/** Normalize generated music before the timeline's user-controlled music gain is applied. */
export function normalizeAudioBufferPeak(buffer, targetPeak = 0.85) {
  if (!buffer || !Number.isInteger(buffer.numberOfChannels) || buffer.numberOfChannels < 1 ||
      !Number.isInteger(buffer.length) || buffer.length < 1) {
    throw new TypeError('无效的音频缓冲区');
  }
  const target = Number.isFinite(Number(targetPeak))
    ? Math.max(0.1, Math.min(0.95, Number(targetPeak)))
    : 0.85;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index));
  let peak = 0;
  for (const samples of channels) {
    for (let i = 0; i < samples.length; i++) {
      const sample = Number(samples[i]);
      if (Number.isFinite(sample)) peak = Math.max(peak, Math.abs(sample));
    }
  }
  if (peak > 0) {
    const gain = target / peak;
    for (const samples of channels) {
      for (let i = 0; i < samples.length; i++) {
        const sample = Number(samples[i]);
        samples[i] = Number.isFinite(sample) ? Math.max(-target, Math.min(target, sample * gain)) : 0;
      }
    }
  }
  return { peak, targetPeak: peak > 0 ? target : 0, gain: peak > 0 ? target / peak : 1 };
}

function schedulePad(context, destination, chord, levelScale = 1) {
  for (const [index, frequency] of chord.notes.entries()) {
    const oscillator = context.createOscillator();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.value = frequency;
    filter.type = 'lowpass';
    filter.frequency.value = 720;
    filter.Q.value = 0.55;
    const level = (index === 0 ? 0.045 : 0.032) * levelScale;
    envelope.gain.setValueAtTime(0.0001, chord.start);
    envelope.gain.linearRampToValueAtTime(level, chord.start + 0.65);
    envelope.gain.setValueAtTime(level, chord.end - 0.55);
    envelope.gain.linearRampToValueAtTime(0.0001, chord.end);
    oscillator.connect(filter);
    filter.connect(envelope);
    envelope.connect(destination);
    oscillator.start(chord.start);
    oscillator.stop(chord.end + 0.01);
  }
}

function scheduleBass(context, destination, chord) {
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.value = chord.notes[0] / 2;
  envelope.gain.setValueAtTime(0.0001, chord.start);
  const bassLevel = 0.055 * (Number.isFinite(chord.energy) ? chord.energy : 1);
  envelope.gain.linearRampToValueAtTime(bassLevel, chord.start + 0.12);
  envelope.gain.setValueAtTime(bassLevel, chord.end - 0.2);
  envelope.gain.linearRampToValueAtTime(0.0001, chord.end);
  oscillator.connect(envelope);
  envelope.connect(destination);
  oscillator.start(chord.start);
  oscillator.stop(chord.end + 0.01);
}

export async function createDefaultMusicFile({ industry = '', storyBeats = [], durationSeconds = DEFAULT_MUSIC_LOOP_SECONDS } = {}) {
  const OfflineContext = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!OfflineContext || typeof globalThis.File !== 'function') return null;
  const sampleRate = DEFAULT_MUSIC_SAMPLE_RATE;
  const duration = Math.max(5, Math.min(180, Number(durationSeconds) || DEFAULT_MUSIC_LOOP_SECONDS));
  const frameCount = Math.ceil(sampleRate * duration);
  const context = new OfflineContext(2, frameCount, sampleRate);
  const master = context.createGain();
  master.gain.value = 0.78;
  master.connect(context.destination);

  const styleKey = resolveMerchantMusicStyle(industry);
  const style = MUSIC_STYLES[styleKey];
  getDefaultMusicChordPlan(industry, storyBeats, duration).forEach(chord => {
    schedulePad(context, master, chord, style.padLevel * (Number.isFinite(chord.energy) ? chord.energy : 1));
    scheduleBass(context, master, chord);
  });

  const rendered = await context.startRendering();
  normalizeAudioBufferPeak(rendered, 0.85);
  const wav = encodeAudioBufferAsWav(rendered);
  return new File([wav], 'xiaozhi-original-' + styleKey + '-music.wav', {
    type: 'audio/wav',
    lastModified: 0
  });
}
