import { getAiServiceBaseUrl } from '../ai-service-client.js';
import { getCloudBaseAccessToken } from '../cloudbase-storage-client.js';
import { getAndroidSystemTtsStatus, isAndroidSystemTtsAvailable, synthesizeWithAndroidSystemTts } from './android-system-tts.js';

const MAX_TTS_AUDIO_BYTES = 40 * 1024 * 1024;
const FALLBACK_CHINESE_VOICES = new Set(['xiaozhi_zh_f_warm','xiaozhi_zh_f_clear','xiaozhi_zh_f_soft','xiaozhi_zh_m_steady','xiaozhi_zh_m_bright','xiaozhi_zh_m_deep']);
let remoteChineseVoiceIds = new Set(FALLBACK_CHINESE_VOICES);
async function fetchWithTimeout(url, options, timeoutMs, timeoutMessage, consumeResponse = response => response) {
  const controller = new AbortController();
  const externalSignal = options?.signal;
  let timedOut = false;
  const abortFromCaller = () => controller.abort(externalSignal?.reason);
  if (externalSignal?.aborted) abortFromCaller();
  else externalSignal?.addEventListener('abort', abortFromCaller, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException(timeoutMessage, 'TimeoutError'));
  }, timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    // Keep the timeout active while JSON/audio bodies are consumed. Some mobile
    // networks deliver headers promptly but stall while downloading the payload.
    return await consumeResponse(response, controller.signal);
  } catch (error) {
    if (timedOut) throw new Error(timeoutMessage);
    throw error;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', abortFromCaller);
  }
}

const KNOWN_VOICE_LABELS = Object.freeze({
  xiaozhi_zh_f_warm: '温柔女声',
  xiaozhi_zh_f_clear: '清晰女声',
  xiaozhi_zh_m_steady: '稳重男声',
  xiaozhi_zh_m_bright: '明亮男声',
  xiaozhi_zh_f_soft: '柔和女声',
  xiaozhi_zh_m_deep: '深沉男声',
});

export function getRemoteTtsEndpoint() {
  const config = globalThis.XIAOZHI_CONFIG || {};
  return getAiServiceBaseUrl({ aiEndpoint: config.ttsEndpoint || config.aiEndpoint || '' });
}

export function isRemoteTtsConfigured() {
  // A native Android installation is only a fallback, not a remote AI provider.
  // Keep the remote route eligible whenever its endpoint is configured so the
  // merchant workflow prefers the actual Mandarin AI voice before system TTS.
  try {
    return Boolean(getRemoteTtsEndpoint());
  } catch {
    return false;
  }
}

async function readError(response) {
  try {
    const payload = await response.json();
    return payload.detail || payload.message || payload.error || '';
  } catch {
    return '';
  }
}

export async function getRemoteTtsVoiceCatalog({ signal } = {}) {
  const endpoint = getRemoteTtsEndpoint();
  if (!endpoint) {
    if (!isAndroidSystemTtsAvailable()) return [];
    const status = await getAndroidSystemTtsStatus();
    if (!status.available) return [];
    return [{ id: 'android_system_zh', name: status.voiceName || '手机中文语音', gender: '', style: status.offline ? '手机本地离线语音' : '手机系统在线语音' }];
  }
  const payload = await fetchWithTimeout(endpoint + '/v1/voices', { method: 'GET', signal, cache: 'no-store' }, 45000, '中文配音音色目录连接或下载超时（45秒），请检查网络或服务状态', async response => {
    if (!response.ok) throw new Error('配音音色目录读取失败（HTTP ' + response.status + '）');
    return response.json();
  });
  const voices = Array.isArray(payload.voices) ? payload.voices : [];
  const verified = voices.filter(item =>
    item && typeof item.id === 'string' && FALLBACK_CHINESE_VOICES.has(item.id) && /^[a-zA-Z0-9_-]{2,64}$/.test(item.id)
  ).map(item => ({
    id: item.id,
    name: KNOWN_VOICE_LABELS[item.id] || item.id,
    gender: item.id.includes('_f_') ? 'female' : item.id.includes('_m_') ? 'male' : '',
    style: KNOWN_VOICE_LABELS[item.id] || ''
  }));
  remoteChineseVoiceIds = new Set(verified.map(item => item.id));
  return verified;
}

export async function checkRemoteTtsHealth({ signal } = {}) {
  const endpoint = getRemoteTtsEndpoint();
  if (!endpoint) {
    if (!isAndroidSystemTtsAvailable()) return { configured: false, ready: false };
    const status = await getAndroidSystemTtsStatus();
    return { configured: true, ready: status.available === true, engine: status.engine || 'Android 系统中文语音', error: status.error || '', offline: status.offline === true, voiceName: status.voiceName || '' };
  }
  const payload = await fetchWithTimeout(endpoint + '/health', { method: 'GET', signal, cache: 'no-store' }, 60000, '中文配音服务启动、连接或响应超过60秒，请检查网络或服务状态', async response => {
    if (!response.ok) throw new Error('配音服务健康检查失败（HTTP ' + response.status + '）');
    return response.json();
  });
  const ready = payload.ready === true || payload.status === 'ready' || payload.status === 'ok';
  return { configured: true, ready, engine: payload.engine || '腾讯云 TokenHub Tenlai TTS', error: payload.error || '' };
}


/**
 * Decode generated speech before it enters the editing timeline.
 * Header checks alone can accept truncated or silent audio; decoding here
 * catches broken payloads early and verifies that speech contains a signal.
 */
export async function inspectDecodedTtsAudio(blob, AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext) {
  if (typeof AudioContextClass !== 'function') return { checked: false };
  const context = new AudioContextClass();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const duration = Number(decoded?.duration);
    const channels = Number(decoded?.numberOfChannels);
    if (!Number.isFinite(duration) || duration < 0.12 || duration > 120 ||
        !Number.isInteger(channels) || channels < 1 || channels > 2 ||
        typeof decoded.getChannelData !== 'function') {
      throw new Error('AI 配音解码后的时长或声道异常，已阻止导入');
    }
    let peak = 0;
    let sumSquares = 0;
    let sampleCount = 0;
    for (let channel = 0; channel < channels; channel++) {
      const samples = decoded.getChannelData(channel);
      if (!samples || !samples.length) throw new Error('AI 配音解码后没有有效采样数据');
      for (let index = 0; index < samples.length; index++) {
        const sample = Number(samples[index]);
        if (!Number.isFinite(sample)) throw new Error('AI 配音包含无效采样数据，已阻止导入');
        peak = Math.max(peak, Math.abs(sample));
        sumSquares += sample * sample;
        sampleCount++;
      }
    }
    const rms = sampleCount ? Math.sqrt(sumSquares / sampleCount) : 0;
    if (peak < 0.0002 || rms < 0.00005) {
      throw new Error('AI 配音解码后接近静音，已阻止加入时间线；请重新生成配音');
    }
    return { checked: true, duration, peak, rms, channels };
  } catch (error) {
    if (error?.message?.includes('AI 配音')) throw error;
    throw new Error('AI 配音文件无法正常解码，已阻止导入：' + (error?.message || '音频格式异常'));
  } finally {
    try { await context.close(); } catch (_) {}
  }
}

async function mergeTenlaiAudioChunks(audioDataUrls, signal) {
  if (!Array.isArray(audioDataUrls) || !audioDataUrls.length || audioDataUrls.length > 8) {
    throw new Error('腾讯云配音没有返回有效音频片段');
  }
  const chunks = [];
  for (const url of audioDataUrls) {
    if (typeof url !== 'string' || !url.startsWith('data:audio/')) {
      throw new Error('腾讯云配音音频片段地址无效');
    }
    const response = await fetch(url, { method: 'GET', credentials: 'omit', signal });
    if (!response.ok) throw new Error('读取腾讯云配音片段失败');
    const blob = await response.blob();
    if (!blob.size || blob.size > 8 * 1024 * 1024) throw new Error('腾讯云配音片段大小异常');
    chunks.push(blob);
  }
  if (chunks.length === 1) return chunks[0].type ? chunks[0] : new Blob(chunks, { type: 'audio/mpeg' });

  const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (typeof AudioContextClass !== 'function') return new Blob(chunks, { type: 'audio/mpeg' });
  const context = new AudioContextClass();
  try {
    const decoded = [];
    for (const chunk of chunks) decoded.push(await context.decodeAudioData(await chunk.arrayBuffer()));
    const sampleRate = Number(decoded[0]?.sampleRate) || 24000;
    const totalFrames = decoded.reduce((sum, item) => sum + Number(item.length || 0), 0);
    if (!totalFrames || totalFrames > sampleRate * 120) throw new Error('配音合成总时长异常');
    const samples = new Float32Array(totalFrames);
    let offset = 0;
    for (const item of decoded) {
      const frames = Number(item.length || 0);
      const channels = Math.max(1, Number(item.numberOfChannels) || 1);
      for (let frame = 0; frame < frames; frame++) {
        let value = 0;
        for (let channel = 0; channel < channels; channel++) value += item.getChannelData(channel)[frame] || 0;
        samples[offset + frame] = value / channels;
      }
      offset += frames;
    }
    const wav = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(wav);
    const write = (offset, value) => view.setUint32(offset, value, true);
    write(0, 0x46464952); write(4, 36 + samples.length * 2); write(8, 0x45564157);
    write(12, 0x20746d66); write(16, 16); view.setUint16(20, 1, true);
    view.setUint16(22, 1, true); write(24, sampleRate); write(28, sampleRate * 2);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    write(36, 0x61746164); write(40, samples.length * 2);
    for (let index = 0; index < samples.length; index++) {
      const sample = Math.max(-1, Math.min(1, samples[index]));
      view.setInt16(44 + index * 2, sample < 0 ? sample * 32768 : sample * 32767, true);
    }
    return new Blob([wav], { type: 'audio/wav' });
  } finally {
    try { await context.close(); } catch (_) {}
  }
}

export async function synthesizeMerchantVoice({ text, voice = 'xiaozhi_zh_f_warm', signal, getAccessToken = getCloudBaseAccessToken } = {}) {
  const endpoint = getRemoteTtsEndpoint();
  if (!endpoint) {
    if (!isAndroidSystemTtsAvailable()) throw new Error('统一中文配音服务尚未配置');
    const localBlob = await synthesizeWithAndroidSystemTts(text);
    await inspectDecodedTtsAudio(localBlob);
    return localBlob;
  }
  const narration = String(text || '').trim();
  if (!narration) throw new Error('配音文案不能为空');
  if (narration.length > 600) throw new Error('配音文案超过600字，请先精简');
  if (!remoteChineseVoiceIds.has(voice)) throw new Error('所选音色不在服务端已验证的中文音色目录中，请刷新音色列表');

  const accessToken = await getAccessToken();
  const { blob, isWav } = await fetchWithTimeout(endpoint + '/v1/tts', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, audio/wav, audio/mpeg',
      Authorization: 'Bearer ' + accessToken
    },
    body: JSON.stringify({ text: narration, voice, rate: '+0%', pitch: '+0Hz' }),
    signal,
    cache: 'no-store',
    credentials: 'omit'
  }, 240000, '中文人声生成或音频下载超过240秒，已停止本次请求；请稍后重试', async (response, requestSignal) => {
    if (!response.ok) {
      const detail = await readError(response);
      throw new Error(detail || ('AI 配音服务返回错误（HTTP ' + response.status + '）'));
    }
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json')) {
      const payload = await response.json();
      const audioDataUrls = payload.audio_data_urls || (payload.audio_data_url ? [payload.audio_data_url] : []);
      const merged = await mergeTenlaiAudioChunks(audioDataUrls, requestSignal);
      return { blob: merged, isWav: merged.type.includes('wav') };
    }
    const isMp3 = contentType.includes('audio/mpeg') || contentType.includes('audio/mp3');
    const isWav = contentType.includes('audio/wav') || contentType.includes('audio/x-wav');
    if (!isMp3 && !isWav) throw new Error('AI 配音服务没有返回受支持的 MP3/WAV 音频');
    return { blob: await response.blob(), isWav };
  });
  if (blob.size < 1024 || blob.size > MAX_TTS_AUDIO_BYTES) {
    throw new Error('AI 配音文件大小异常，已停止导入');
  }
  const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  if (isWav) {
    const signature = new TextDecoder().decode(header);
    if (signature.slice(0, 4) !== 'RIFF' || signature.slice(8, 12) !== 'WAVE') {
      throw new Error('AI 配音文件不是有效的 WAV 音频');
    }
  } else {
    const hasId3Header = header[0] === 0x49 && header[1] === 0x44 && header[2] === 0x33;
    const hasMpegFrameSync = header[0] === 0xff && (header[1] & 0xe0) === 0xe0;
    if (!hasId3Header && !hasMpegFrameSync) {
      throw new Error('AI 配音文件不是有效的 MP3 音频');
    }
  }
  await inspectDecodedTtsAudio(blob);
  return blob;
}
