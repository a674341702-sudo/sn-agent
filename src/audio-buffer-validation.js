/**
 * Validate and prepare the rendered timeline mix before MP4 encoding.
 * This catches silent/NaN buffers and avoids hard clipping in 16-bit WAV output.
 */
export function normalizeAudioBufferPeak(buffer, targetPeak = 0.9) {
  const channels = Number(buffer?.numberOfChannels);
  const length = Number(buffer?.length);
  if (!Number.isInteger(channels) || channels < 1 || channels > 2 ||
      !Number.isSafeInteger(length) || length < 1 ||
      typeof buffer.getChannelData !== 'function') {
    throw new Error('导出的混音缓冲区格式无效。');
  }

  const target = Number.isFinite(Number(targetPeak))
    ? Math.max(0.1, Math.min(0.98, Number(targetPeak)))
    : 0.9;
  const channelData = [];
  let peak = 0;
  for (let channel = 0; channel < channels; channel++) {
    const samples = buffer.getChannelData(channel);
    if (!samples || samples.length !== length) {
      throw new Error('导出的混音声道数据不完整。');
    }
    channelData.push(samples);
    for (let index = 0; index < length; index++) {
      const sample = Number(samples[index]);
      if (!Number.isFinite(sample)) {
        throw new Error('导出的混音包含无效音频采样，已停止生成 MP4。');
      }
      peak = Math.max(peak, Math.abs(sample));
    }
  }

  // Apply one constant gain to the complete mix. Unlike aggressive dynamic
  // compression, this preserves the voice/music balance and does not pump.
  const gain = peak > target ? target / peak : 1;
  if (gain < 1) {
    for (const samples of channelData) {
      for (let index = 0; index < length; index++) samples[index] *= gain;
    }
  }
  return { peak, targetPeak: peak > 0 ? peak * gain : 0, gain };
}

/**
 * Validate the rendered timeline mix before encoding it into MP4.
 * This catches silent/NaN buffers early and exposes signal metrics for diagnosis.
 */
export function inspectAudioBufferSignal(buffer) {
  const channels = Number(buffer?.numberOfChannels);
  const length = Number(buffer?.length);
  if (!Number.isInteger(channels) || channels < 1 || channels > 2 ||
      !Number.isSafeInteger(length) || length < 1 ||
      typeof buffer.getChannelData !== 'function') {
    throw new Error('导出的混音缓冲区格式无效。');
  }

  let peak = 0;
  let sumSquares = 0;
  let sum = 0;
  let count = 0;
  for (let channel = 0; channel < channels; channel++) {
    const samples = buffer.getChannelData(channel);
    if (!samples || samples.length !== length) {
      throw new Error('导出的混音声道数据不完整。');
    }
    for (let index = 0; index < length; index++) {
      const sample = Number(samples[index]);
      if (!Number.isFinite(sample)) {
        throw new Error('导出的混音包含无效音频采样，已停止生成 MP4。');
      }
      const magnitude = Math.abs(sample);
      if (magnitude > peak) peak = magnitude;
      sumSquares += sample * sample;
      sum += sample;
      count++;
    }
  }

  const rms = Math.sqrt(sumSquares / count);
  const mean = sum / count;
  if (!Number.isFinite(rms) || !Number.isFinite(peak) || rms < 0.00001) {
    throw new Error('混音结果接近静音。请检查配音、配乐素材是否有效后重试。');
  }
  return { peak, rms, mean, samples: count, clippedSamples: peak >= 1 };
}
