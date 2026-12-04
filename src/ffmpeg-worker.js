/**
 * High-Quality Offline FFmpeg Composition Exporter
 * Renders composition frames headlessly and mixes audio tracks via Web Audio,
 * then muxes video + audio using FFmpeg WebAssembly.
 */
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, getFirstEncodableVideoCodec, getFirstEncodableAudioCodec } from 'mediabunny';
import { fetchFile } from '@ffmpeg/util';
import { evaluateKeyframes } from './keyframes.js';
import { appendBoundedExportLog } from './export-log-buffer.js';
import { captureCanvasBlob } from './abortable-canvas-blob.js';
import { waitForSharedTask } from './wait-for-shared-task.js';
import { getExportableVideoClips } from './export-video-clips.js';
import { releaseRenderedAudioNodes } from './audio-node-cleanup.js';
import { validateExportSettings } from './export-settings.js';
import { resolveMobileExportFrameRate } from './export-frame-rate.js';
import { cleanupFFmpegFiles } from './ffmpeg-file-cleanup.js';
import { trackExportFile } from './export-file-tracker.js';
import { assertFrameMemoryBudget } from './export-frame-budget.js';
import { validateMp4Output } from './mp4-output-validation.js';
import { getDefaultExportFrameBudget } from './export-memory-budget.js';
import { getAudioRenderMemoryEstimate } from './audio-render-memory.js';
import { inspectAudioBufferSignal, normalizeAudioBufferPeak } from './audio-buffer-validation.js';
import { hasActiveTimelineAudio } from './export-audio-requirement.js';

let ffmpeg = null;
let ffmpegLoaded = false;
let ffmpegLoadPromise = null;

/** Preserve cancellation semantics across nested audio/export error handlers. */
export function rethrowExportAbort(error) {
  if (error?.name === 'AbortError') throw error;
}

const CORE_FILES = ['ffmpeg-core.js', 'ffmpeg-core.wasm'];

function resolveCoreUrl(filename) {
  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  const normalized = base.endsWith('/') ? base : `${base}/`;
  return `${normalized}ffmpeg-core/${filename}`;
}

/**
 * Loads FFmpeg WASM instance, preferring self-hosted core files.
 */
export async function loadFFmpeg(onProgress, abortSignal) {
  if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
  if (ffmpegLoaded && ffmpeg) return ffmpeg;

  // Reuse the editor's background preload instead of creating a second WASM worker.
  if (ffmpegLoadPromise) {
    const instance = await waitForSharedTask(ffmpegLoadPromise, abortSignal);
    if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
    if (onProgress) onProgress(100);
    return instance;
  }

  const pending = loadFFmpegInternal(onProgress, abortSignal);
  ffmpegLoadPromise = pending;
  try {
    return await pending;
  } finally {
    if (ffmpegLoadPromise === pending) ffmpegLoadPromise = null;
  }
}

async function loadFFmpegInternal(onProgress, abortSignal) {
  if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
  if (ffmpegLoaded && ffmpeg) return ffmpeg;

  const instance = new FFmpeg();
  ffmpeg = instance;
  ffmpegLoaded = false;

  const terminateOnAbort = () => {
    try { instance.terminate(); } catch (_) {}
    if (ffmpeg === instance) {
      ffmpeg = null;
      ffmpegLoaded = false;
    }
  };
  const checkAborted = () => {
    if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
  };
  abortSignal?.addEventListener('abort', terminateOnAbort, { once: true });

  instance.on('log', ({ message }) => {
    console.log('[ffmpeg]', message);
  });

  if (onProgress) onProgress(0);

  try {
    try {
      // Both core assets are hosted on this app's own origin. Pass the WASM
      // URL directly instead of fetching 32MB into a Blob URL first: on Android
      // WebView that extra copy can stall or exhaust memory before FFmpeg starts.
      const coreURL = new URL(resolveCoreUrl('ffmpeg-core.js'), window.location.href).href;
      const wasmURL = new URL(resolveCoreUrl('ffmpeg-core.wasm'), window.location.href).href;
      checkAborted();
      let loadTimer;
      try {
        const loadTimeout = new Promise((_, reject) => {
          loadTimer = setTimeout(() => reject(new Error('FFmpeg 核心加载超过 90 秒：本地资源未能及时就绪。请检查站点内 ffmpeg-core/ffmpeg-core.js 与 ffmpeg-core.wasm 是否可访问。')), 90000);
        });
        await Promise.race([instance.load({ coreURL, wasmURL }), loadTimeout]);
      } finally {
        clearTimeout(loadTimer);
      }
      checkAborted();
      ffmpegLoaded = true;
      if (onProgress) onProgress(100);
      return instance;
    } catch (err) {
      if (abortSignal?.aborted || err?.name === 'AbortError') {
        terminateOnAbort();
        throw new DOMException('Export aborted', 'AbortError');
      }
      console.error('本地 FFmpeg 核心文件加载失败；已禁用境外 CDN 备用下载。', err);
      // Preserve the real failure (especially timeout and HTTP/network details)
      // so the export UI can give actionable guidance instead of masking it.
      const detail = err?.message || String(err) || '未知加载错误';
      throw new Error('本地视频导出组件加载失败：' + detail, { cause: err });
    }
  } catch (err) {
    if (abortSignal?.aborted || err?.name === 'AbortError') {
      terminateOnAbort();
      throw new DOMException('Export aborted', 'AbortError');
    }
    if (ffmpeg === instance) {
      try { instance.terminate(); } catch (_) {}
      ffmpeg = null;
      ffmpegLoaded = false;
    }
    const msg = err?.message || String(err) || 'Unknown error';
    throw new Error(`FFmpeg load failed: ${msg}`);
  } finally {
    abortSignal?.removeEventListener('abort', terminateOnAbort);
  }
}

export function isFFmpegLoaded() {
  return ffmpegLoaded;
}

async function cleanupFiles(fileList, instance = ffmpeg) {
  await cleanupFFmpegFiles(instance, fileList);
}

function readFileAsArrayBuffer(file, abortSignal) {
  return new Promise((resolve, reject) => {
    if (abortSignal?.aborted) {
      reject(new DOMException('Export aborted', 'AbortError'));
      return;
    }
    const reader = new FileReader();
    const cleanup = () => abortSignal?.removeEventListener('abort', onAbort);
    const onAbort = () => {
      try { reader.abort(); } catch (_) {}
      cleanup();
      reject(new DOMException('Export aborted', 'AbortError'));
    };
    reader.onload = () => { cleanup(); resolve(reader.result); };
    reader.onerror = () => { cleanup(); reject(reader.error); };
    reader.onabort = () => { cleanup(); reject(new DOMException('Export aborted', 'AbortError')); };
    abortSignal?.addEventListener('abort', onAbort, { once: true });
    reader.readAsArrayBuffer(file);
  });
}

export async function decodeAudioData(arrayBuffer, AudioContextClass = (window.AudioContext || window.webkitAudioContext)) {
  // The input buffer is consumed only by this decode operation, so avoid
  // making another full-size copy just to protect a value we never reuse.
  const ctx = new AudioContextClass();
  try {
    return await ctx.decodeAudioData(arrayBuffer);
  } finally {
    try { await ctx.close(); } catch (_) {}
  }
}

/** Identify narration by its semantic clip name, never by a hard-coded track ID. */
export function isNarrationAudioClip(clip) {
  return /配音|voice|narration/i.test(String(clip?.name || ''));
}

/**
 * Resolve how an audio clip should play inside the composition.
 * Looping is opt-in (used for background music); narration never loops by default.
 */
export function getAudioClipPlaybackRange(clip, decodedDuration, compositionDuration) {
  const start = Math.max(0, Number(clip?.startTime) || 0);
  const offset = Math.max(0, Number(clip?.trimStart) || 0);
  const clipDuration = Math.max(0, Number(clip?.duration) || 0);
  const timelineRemaining = Math.max(0, Number(compositionDuration) - start);
  if (!Number.isFinite(decodedDuration) || decodedDuration <= offset ||
      clipDuration <= 0 || timelineRemaining <= 0) return null;

  const requestedDuration = Math.min(clipDuration, timelineRemaining);
  const requestedTrimEnd = Number(clip?.trimEnd);
  const sourceEnd = Number.isFinite(requestedTrimEnd) && requestedTrimEnd > offset
    ? Math.min(decodedDuration, requestedTrimEnd)
    : decodedDuration;
  if (sourceEnd <= offset) return null;

  if (clip.loop === true) {
    return { start, offset, duration: requestedDuration, loop: true, loopStart: offset, loopEnd: sourceEnd };
  }

  const availableDuration = Math.max(0, sourceEnd - offset);
  const duration = Math.min(requestedDuration, availableDuration);
  if (duration <= 0.01) return null;
  return { start, offset, duration, loop: false, loopStart: 0, loopEnd: 0 };
}

/**
 * Renders a mixed AudioBuffer for all audio/video clips in the composition.
 */
export async function renderMixedAudio(composition, onProgress, abortSignal) {
  const sampleRate = 48000;
  const duration = composition.duration;
  const channels = 2;
  const length = Math.ceil(duration * sampleRate);

  if (length === 0) return null;

  const audioClips = composition.clips.filter(c => {
    // Video elements are muted for preview, and source-camera audio is not an
    // intentional timeline audio track. Mixing it here can introduce hiss,
    // wind, handling noise, or duplicate audio under the generated narration.
    // Only explicit audio clips (voice/music) are exported in the audio mix.
    if (c.type !== 'audio') return false;
    const track = composition.getTrack(c.trackId);
    if (track && (track.muted || !track.visible)) return false;
    // Skip muted camera audio entirely. Decoding it still allocates AudioBuffers
    // even when its gain is zero, wasting memory on mobile exports.
    const hasAudibleEnvelope = (c.keyframes?.volume || []).some(point => Number(point.value) > 0);
    if ((c.volume ?? 1) <= 0 && !hasAudibleEnvelope) return false;
    return Boolean(c.file || c.src);
  });

  if (audioClips.length === 0) return null;

  const offlineCtx = new OfflineAudioContext(channels, length, sampleRate);
  // Do not put the offline export through the aggressive shared preview compressor.
  // A constant post-mix peak trim below prevents clipping without pumping the narration.
  const masterBus = { node: offlineCtx.destination };

  let decodedCount = 0;
  const audioNodes = [];
  try {
  for (let i = 0; i < audioClips.length; i++) {
    if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
    const clip = audioClips[i];
    try {
      let arrayBuffer = null;
      if (clip.file) {
        arrayBuffer = await readFileAsArrayBuffer(clip.file, abortSignal);
      } else if (clip.src) {
        const res = await fetch(clip.src, { signal: abortSignal });
        arrayBuffer = await res.arrayBuffer();
      }

      if (!arrayBuffer) continue;
      const decoded = await decodeAudioData(arrayBuffer);
      arrayBuffer = null;
      if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
      if (!decoded) continue;

      const playback = getAudioClipPlaybackRange(clip, decoded.duration, duration);
      if (!playback) continue;

      // Validate narration independently before mixing. A valid MP4 with music
      // but a silent/broken voice source is not an acceptable merchant result.
      let sourcePeak = 0;
      let sourceSquares = 0;
      let sourceSamples = 0;
      for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
        const samples = decoded.getChannelData(channel);
        for (let sampleIndex = 0; sampleIndex < samples.length; sampleIndex++) {
          const sample = Number(samples[sampleIndex]);
          if (!Number.isFinite(sample)) throw new Error('音频源包含无效采样数据');
          sourcePeak = Math.max(sourcePeak, Math.abs(sample));
          sourceSquares += sample * sample;
          sourceSamples++;
        }
      }
      const sourceRms = sourceSamples ? Math.sqrt(sourceSquares / sourceSamples) : 0;
      console.info('[小智音轨验收] 解码完成', {
        name: clip.name || '未命名音频',
        trackId: clip.trackId,
        decodedDuration: Number(decoded.duration.toFixed(2)),
        playbackDuration: Number(playback.duration.toFixed(2)),
        peak: Number(sourcePeak.toFixed(4)),
        rms: Number(sourceRms.toFixed(5))
      });
      if (isNarrationAudioClip(clip) && sourceRms < 0.00005) {
        throw new Error('配音音轨已加入时间线，但解码后接近静音。请重新生成中文配音后再导出。');
      }

      const source = offlineCtx.createBufferSource();
      source.buffer = decoded;
      if (playback.loop) {
        source.loop = true;
        source.loopStart = playback.loopStart;
        source.loopEnd = playback.loopEnd;
      }

      const gain = offlineCtx.createGain();
      const baseVolume = clip.volume ?? 1;
      const clipStart = playback.start;
      const clipEnd = clipStart + playback.duration;
      const envelope = clip.keyframes?.volume || [];
      const initialVolume = evaluateKeyframes(clip.keyframes, 'volume', clipStart);
      // Very short edge fades prevent discontinuities when narration/music clips
      // start or stop abruptly. Such discontinuities sound like electrical clicks
      // in the final encoded file, even when the source preview itself is clean.
      const edgeFade = Math.min(0.008, playback.duration / 4);
      const fadeOutStart = clipEnd - edgeFade;
      const startVolume = Math.max(0, initialVolume ?? baseVolume);
      gain.gain.setValueAtTime(0, clipStart);
      gain.gain.linearRampToValueAtTime(startVolume, clipStart + edgeFade);
      for (const point of [...envelope].sort((a, b) => a.time - b.time)) {
        if (point.time > clipStart + edgeFade && point.time < fadeOutStart) {
          gain.gain.linearRampToValueAtTime(Math.max(0, Number(point.value) || 0), point.time);
        }
      }
      const fadeOutVolume = Math.max(0, evaluateKeyframes(clip.keyframes, 'volume', fadeOutStart) ?? baseVolume);
      gain.gain.setValueAtTime(fadeOutVolume, fadeOutStart);
      gain.gain.linearRampToValueAtTime(0, clipEnd);

      source.connect(gain);
      gain.connect(masterBus.node || offlineCtx.destination);
      audioNodes.push({ source, gain });

      source.start(playback.start, playback.offset, playback.duration);

      decodedCount++;
      if (onProgress) onProgress(Math.round(((i + 1) / audioClips.length) * 100));
    } catch (err) {
      rethrowExportAbort(err);
      const label = clip.name || '未命名音频';
      throw new Error(`音频“${label}”读取或解码失败：${err?.message || '格式不受支持'}。请尝试转换为 MP3 或 WAV 后重新导入。`);
    }
  }

  if (decodedCount === 0) return null;
  if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');

  const mixed = await offlineCtx.startRendering();
  if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
  const normalization = normalizeAudioBufferPeak(mixed, 0.9);
  const signal = inspectAudioBufferSignal(mixed);
  console.info('[小智音频验收] 导出混音峰值整理完成', {
    sourcePeak: Number(normalization.peak.toFixed(4)),
    appliedGain: Number(normalization.gain.toFixed(4)),
    peak: Number(signal.peak.toFixed(4)),
    rms: Number(signal.rms.toFixed(4)),
    mean: Number(signal.mean.toFixed(5)),
    clipped: signal.clippedSamples
  });
  return mixed;
  } finally {
    // Also runs when decoding, rendering, or cancellation fails midway.
    releaseRenderedAudioNodes(audioNodes);
    try { masterBus.node?.disconnect?.(); } catch (_) {}
  }
}

/**
 * Converts an AudioBuffer to a standard 16-bit stereo PCM WAV Blob.
 */
export function getAudioWavByteLength(buffer) {
  const channels = Number(buffer?.numberOfChannels);
  const length = Number(buffer?.length);
  if (!Number.isSafeInteger(channels) || channels < 1 || channels > 2 ||
      !Number.isSafeInteger(length) || length <= 0) {
    throw new Error('音频数据尺寸无效，无法安全生成 WAV 文件。');
  }
  const dataBytes = length * channels * 2;
  const totalBytes = 44 + dataBytes;
  if (!Number.isSafeInteger(dataBytes) || !Number.isSafeInteger(totalBytes) ||
      dataBytes > 0xffffffff - 36) {
    throw new Error('音频过长，WAV 文件超过安全尺寸限制，请缩短视频或分段导出。');
  }
  return totalBytes;
}

export async function audioBufferToWav(buffer, abortSignal, chunkFrames = 8192) {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const format = 1;
  const bitDepth = 16;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const dataByteCount = buffer.length * blockAlign;
  const bufferByteCount = getAudioWavByteLength(buffer);

  const arrayBuffer = new ArrayBuffer(bufferByteCount);
  const view = new DataView(arrayBuffer);

  function writeString(offset, string) {
    for (let i = 0; i < string.length; i++) view.setUint8(offset + i, string.charCodeAt(i));
  }
  function checkAborted() {
    if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
  }

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataByteCount, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, format, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeString(36, 'data');
  view.setUint32(40, dataByteCount, true);

  const channels = [];
  for (let i = 0; i < numChannels; i++) channels.push(buffer.getChannelData(i));

  let offset = 44;
  for (let start = 0; start < buffer.length; start += chunkFrames) {
    checkAborted();
    const end = Math.min(buffer.length, start + chunkFrames);
    for (let i = start; i < end; i++) {
      for (let c = 0; c < numChannels; c++) {
        let sample = Math.max(-1, Math.min(1, channels[c][i]));
        sample = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
        view.setInt16(offset, sample, true);
        offset += 2;
      }
    }
    if (end < buffer.length) {
      // Yield so cancel clicks and worker messages can be processed between chunks.
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  checkAborted();
  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

function seekVideoToOffset(video, offset, abortSignal) {
  return new Promise((resolve, reject) => {
    if (abortSignal?.aborted) {
      reject(new DOMException('Export aborted', 'AbortError'));
      return;
    }
    const safeOffset = Number.isFinite(video.duration)
      ? Math.max(0, Math.min(offset, Math.max(0, video.duration - 0.04)))
      : Math.max(0, offset);
    const isFrameReady = () => video.readyState >= 2
      && !video.seeking
      && Math.abs(video.currentTime - safeOffset) < 0.08;
    if (isFrameReady()) {
      resolve();
      return;
    }
    let handled = false;
    let timer = null;
    let pollTimer = null;
    let frameFallbackTimer = null;
    const cleanup = (error = null) => {
      if (handled) return;
      handled = true;
      clearTimeout(timer);
      clearTimeout(frameFallbackTimer);
      clearInterval(pollTimer);
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('loadeddata', checkFrameReady);
      video.removeEventListener('canplay', checkFrameReady);
      video.removeEventListener('error', onError);
      abortSignal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve();
    };
    const checkFrameReady = () => {
      if (isFrameReady()) cleanup();
    };
    const onError = () => cleanup(new Error('视频定位失败，请检查视频文件是否损坏或格式是否受支持。'));
    const onAbort = () => cleanup(new DOMException('Export aborted', 'AbortError'));
    const onSeeked = () => {
      if (isFrameReady()) {
        if (typeof video.requestVideoFrameCallback === 'function') {
          video.requestVideoFrameCallback(() => cleanup());
          frameFallbackTimer = setTimeout(checkFrameReady, 500);
        } else {
          requestAnimationFrame(checkFrameReady);
          frameFallbackTimer = setTimeout(checkFrameReady, 100);
        }
      }
    };
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('loadeddata', checkFrameReady);
    video.addEventListener('canplay', checkFrameReady);
    video.addEventListener('error', onError, { once: true });
    abortSignal?.addEventListener('abort', onAbort, { once: true });
    // Some Android WebViews update currentTime/readyState without reliably
    // delivering seeked, or delay requestVideoFrameCallback indefinitely.
    // Poll the actual decoded-frame state as a fallback to those events.
    pollTimer = setInterval(checkFrameReady, 100);
    timer = setTimeout(() => {
      const state = {
        readyState: video.readyState,
        seeking: video.seeking,
        currentTime: Number.isFinite(video.currentTime) ? video.currentTime.toFixed(3) : 'unknown',
        targetTime: safeOffset.toFixed(3),
        networkState: video.networkState
      };
      cleanup(new Error('等待视频画面定位超时（readyState=' + state.readyState
        + '，seeking=' + state.seeking + '，当前=' + state.currentTime
        + '秒，目标=' + state.targetTime + '秒，networkState=' + state.networkState
        + '）。请把这段诊断信息发给我们。'));
    }, 12000);
    try {
      video.currentTime = safeOffset;
      checkFrameReady();
    } catch (error) {
      cleanup(error);
    }
  });
}

/**
 * Validate timeline media references before expensive browser/WASM allocations.
 * Export must fail clearly rather than silently render missing assets as blanks.
 */
export function validateCompositionMedia(composition) {
  if (!composition || !Array.isArray(composition.clips)) {
    throw new Error('项目时间线数据无效，请重新打开项目后重试。');
  }
  // Audio-only or empty timelines otherwise produce a valid-looking black MP4.
  // A text card is a legitimate visual composition, so include text clips here.
  const getClipTrack = clip => typeof composition.getTrack === 'function'
    ? composition.getTrack(clip.trackId)
    : composition.tracks?.find(item => item.id === clip.trackId);
  const isClipExported = clip => {
    const track = getClipTrack(clip);
    if (!track) return true;
    if (track.visible === false) return false;
    if (clip.type === 'audio' && track.muted) return false;
    return true;
  };
  const hasVisibleVisualClip = composition.clips.some(clip =>
    ['video', 'image', 'text'].includes(clip.type) && isClipExported(clip)
  );
  if (!hasVisibleVisualClip) {
    throw new Error('时间线上还没有可见的画面内容，请检查照片、视频或字幕轨道是否被隐藏。');
  }
  const mediaClips = composition.clips.filter(clip =>
    ['video', 'image', 'audio'].includes(clip.type) && isClipExported(clip)
  );
  for (const clip of mediaClips) {
    const label = clip.name || '未命名素材';
    if (!Number.isFinite(clip.startTime) || clip.startTime < 0 ||
        !Number.isFinite(clip.duration) || clip.duration <= 0) {
      throw new Error(`素材“${label}”的时间或时长无效，请删除后重新导入。`);
    }
    if (clip.type === 'video') {
      if (!clip.element || !clip.element.videoWidth || !clip.element.videoHeight) {
        throw new Error(`视频“${label}”尚未准备好或原始文件已丢失，请重新导入该视频后再导出。`);
      }
    } else if (clip.type === 'image') {
      if (!clip.element || !clip.element.naturalWidth || !clip.element.naturalHeight) {
        throw new Error(`图片“${label}”尚未加载或原始文件已丢失，请重新导入该图片后再导出。`);
      }
    } else if (!clip.file && !clip.src) {
      throw new Error(`音频“${label}”缺少原始文件，请重新导入后再导出。`);
    }
  }
  return true;
}

/**
 * Hardware-accelerated MP4 export using the browser's WebCodecs encoders.
 * Returns null only when this device cannot encode AVC + AAC; callers may
 * then use the retained FFmpeg compatibility path.
 */
export async function exportWithMediabunny(composition, canvasPreview, onProgress, abortSignal, options = {}) {
  const duration = composition?.duration;
  const width = options.width || composition.width || 1920;
  const height = options.height || composition.height || 1080;
  const requestedFps = options.fps || 30;
  const maxFrames = options.mobileSafe === false ? 1800 : 900;
  const frameRatePlan = resolveMobileExportFrameRate(duration, requestedFps, maxFrames, 10);
  const fps = frameRatePlan.fps;
  const quality = options.quality || 'high';
  validateExportSettings({ duration, width, height, fps });
  if (frameRatePlan.adjusted && onProgress) {
    onProgress(1, `为保留完整视频时长，手机已自动将帧率从 ${requestedFps} FPS 调整为 ${fps} FPS。`);
  }
  validateCompositionMedia(composition);
  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') return null;
  let videoCodec;
  let audioCodec;
  // Some Android WebViews expose WebCodecs but never resolve codec probing.
  // Show progress immediately and fall back to the local FFmpeg engine if
  // capability detection takes too long instead of leaving the UI at 0%.
  if (onProgress) onProgress(2, '正在检测手机硬件编码能力…');
  let capabilityTimer;
  let capability;
  try {
    capability = await Promise.race([
      Promise.all([
        getFirstEncodableVideoCodec(['avc'], { width, height, frameRate: fps }),
        getFirstEncodableAudioCodec(['aac'])
      ]).then(([video, audio]) => ({ video, audio })),
      new Promise(resolve => {
        capabilityTimer = setTimeout(() => resolve(null), 7000);
      })
    ]);
  } catch (error) {
    console.warn('[SN导出] WebCodecs 编码能力检测失败，使用本地兼容导出引擎。', error);
    return null;
  } finally {
    clearTimeout(capabilityTimer);
  }
  if (!capability) {
    console.warn('[SN导出] 手机硬件编码能力检测超时，自动切换本地 FFmpeg。');
    return null;
  }
  videoCodec = capability.video;
  audioCodec = capability.audio;
  if (videoCodec !== 'avc' || audioCodec !== 'aac') {
    console.warn('[小智导出] 当前设备不支持 MP4 所需的 H.264/AAC 编码，使用兼容导出引擎。', { videoCodec, audioCodec });
    return null;
  }
  if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError');
  const totalFrames = Math.ceil(duration * fps);
  if (totalFrames > maxFrames) throw new Error('手机安全导出最多支持约 ' + Math.floor(maxFrames / fps) + ' 秒，请缩短视频或降低帧率后重试。');
  if (width * height > 1920 * 1080) throw new Error('当前导出分辨率过高，手机端建议使用720p左右画幅后重试。');
  const checkAborted = () => { if (abortSignal?.aborted) throw new DOMException('Export aborted', 'AbortError'); };
  let mixedAudio = null;
  let offscreenCanvas = null;
  let output = null;
  let started = false;
  try {
    if (onProgress) onProgress(5, '正在整理配音和背景音乐');
    mixedAudio = await renderMixedAudio(composition, pct => { if (onProgress) onProgress(5 + Math.round(pct * 0.15), '正在整理配音和背景音乐'); }, abortSignal);
    checkAborted();
    if (hasActiveTimelineAudio(composition) &&
        (!mixedAudio || mixedAudio.length <= 0 || mixedAudio.duration <= 0.05)) {
      throw new Error('时间线上存在配音或背景音乐，但没有生成有效混音数据，已切换兼容引擎重试。');
    }
    offscreenCanvas = document.createElement('canvas');
    offscreenCanvas.width = width;
    offscreenCanvas.height = height;
    const offCtx = offscreenCanvas.getContext('2d');
    if (!offCtx) throw new Error('手机无法创建视频渲染画布，请关闭其他页面后重试。');
    const target = new BufferTarget();
    output = new Output({ format: new Mp4OutputFormat(), target });
    const videoSource = new CanvasSource(offscreenCanvas, { codec: 'avc', bitrate: quality === 'low' ? 1500000 : quality === 'medium' ? 3000000 : 5000000 });
    output.addVideoTrack(videoSource, { frameRate: fps });
    let audioSource = null;
    if (mixedAudio && mixedAudio.length > 0 && mixedAudio.duration > 0.05) {
      audioSource = new AudioBufferSource({ codec: 'aac', bitrate: quality === 'low' ? 96000 : 128000 });
      output.addAudioTrack(audioSource);
    }
    await output.start();
    started = true;
    const videoClips = getExportableVideoClips(composition);
    const frameDuration = 1 / fps;
    const audioTask = audioSource ? audioSource.add(mixedAudio) : Promise.resolve();
    for (let frame = 0; frame < totalFrames; frame++) {
      checkAborted();
      const time = frame * frameDuration;
      const seekPromises = [];
      for (const clip of videoClips) {
        if (time >= clip.startTime && time < clip.startTime + clip.duration) seekPromises.push(seekVideoToOffset(clip.element, time - clip.startTime + clip.trimStart, abortSignal));
      }
      if (seekPromises.length) await Promise.all(seekPromises);
      checkAborted();
      canvasPreview.renderOffline(offCtx, time, width, height);
      await videoSource.add(time, frameDuration);
      if (onProgress) onProgress(20 + Math.round(((frame + 1) / totalFrames) * 65), '正在进行手机硬件编码');
    }
    await audioTask;
    checkAborted();
    if (onProgress) onProgress(90, '正在封装 MP4');
    await output.finalize();
    started = false;
    checkAborted();
    const mp4Buffer = target.buffer;
    if (!mp4Buffer || mp4Buffer.byteLength < 1024) throw new Error('新导出引擎没有生成有效 MP4 文件，请重试。');
    validateMp4Output(new Uint8Array(mp4Buffer), {
      requireAudio: Boolean(mixedAudio && mixedAudio.length > 0 && mixedAudio.duration > 0.05)
    });
    const blob = new Blob([mp4Buffer], { type: 'video/mp4' });
    if (onProgress) onProgress(100, '导出完成');
    return { blob, ext: 'mp4', engine: 'mediabunny-webcodecs' };
  } catch (error) {
    if (abortSignal?.aborted || error?.name === 'AbortError') throw new DOMException('Export aborted', 'AbortError');
    // Hardware capability probing can succeed even when a specific Android
    // WebView fails during real encoding/finalization. Do not stop the user's
    // export here: release the hardware encoder and let exportComposition()
    // continue through the bundled, self-hosted FFmpeg compatibility path.
    console.warn('[SN导出] 手机硬件编码实际执行失败，自动切换本地 FFmpeg 兼容引擎。', error);
    return null;
  } finally {
    if (started && output) { try { await output.cancel(); } catch (_) {} }
    mixedAudio = null;
    if (offscreenCanvas) { offscreenCanvas.width = 0; offscreenCanvas.height = 0; }
  }
}
/**
 * High quality offline frame export with audio mixing and FFmpeg MP4 encoding.
 */
export async function exportComposition(composition, canvasPreview, onProgress, abortSignal, options = {}) {
  const duration = composition?.duration;
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error('时间线总时长无效或为空，请检查素材时长后重试。');
  }

  if (abortSignal?.aborted) {
    throw new DOMException('Export aborted', 'AbortError');
  }

  function checkAborted() {
    if (abortSignal?.aborted) {
      throw new DOMException('Export aborted', 'AbortError');
    }
  }

  const width = options.width || composition.width || 1920;
  const height = options.height || composition.height || 1080;
  const requestedFps = options.fps || 30;
  const quality = options.quality || 'high';
  const maxFrames = options.mobileSafe === false ? 1800 : 900;
  const frameRatePlan = options.audioOnlyDiagnostic === true
    ? { fps: requestedFps, adjusted: false }
    : resolveMobileExportFrameRate(duration, requestedFps, maxFrames, 10);
  const fps = frameRatePlan.fps;
  const { totalFramesEstimate } = validateExportSettings({ duration, width, height, fps });
  if (frameRatePlan.adjusted && onProgress) {
    onProgress(1, `为保留完整视频时长，手机已自动将帧率从 ${requestedFps} FPS 调整为 ${fps} FPS。`);
  }

  validateCompositionMedia(composition);

  // Diagnostic mode exports the exact post-mix PCM as WAV, bypassing both AAC encoders and MP4 muxing.
  // This isolates the OfflineAudioContext/WAV stage before changing any production export behavior.
  if (options.audioOnlyDiagnostic === true) {
    if (onProgress) onProgress(5, '正在单独生成混音 WAV（不经过 AAC/MP4 编码）');
    const deviceMemory = typeof navigator !== 'undefined' ? navigator.deviceMemory : undefined;
    const maxFrameBytes = options.maxFrameBytes ?? getDefaultExportFrameBudget(deviceMemory, options.mobileSafe !== false);
    const estimatedAudioBytes = getAudioRenderMemoryEstimate(duration);
    assertFrameMemoryBudget(0, estimatedAudioBytes, maxFrameBytes);
    const audioBuffer = await renderMixedAudio(composition, pct => {
      if (onProgress) onProgress(5 + Math.round(pct * 0.65), '正在检查并混合音频');
    }, abortSignal);
    checkAborted();
    if (!audioBuffer || audioBuffer.length <= 0 || audioBuffer.duration <= 0.05) {
      throw new Error('当前时间线没有可导出的音频片段。请保留一条 AI 人声音轨后再做诊断。');
    }
    const wavBytes = getAudioWavByteLength(audioBuffer);
    assertFrameMemoryBudget(estimatedAudioBytes, wavBytes, maxFrameBytes);
    const wavBlob = await audioBufferToWav(audioBuffer, abortSignal);
    checkAborted();
    if (wavBlob.size !== wavBytes) throw new Error('WAV 诊断文件尺寸异常，已停止导出。');
    if (onProgress) onProgress(100, 'WAV 音频诊断文件已生成');
    return { blob: wavBlob, ext: 'wav', engine: 'pcm-wav-diagnostic' };
  }

  // Prefer the bundled Mediabunny + WebCodecs engine: Mediabunny is included
  // in the app bundle, so this path does not fetch an encoder from an overseas CDN.
  // If the device cannot complete real H.264/AAC encoding, use the self-hosted
  // FFmpeg/WASM compatibility path below. Both paths share the same audio mixer.
  if (onProgress) onProgress(1, '正在启动手机本地硬件导出引擎');
  const hardwareResult = await exportWithMediabunny(
    composition, canvasPreview, onProgress, abortSignal,
    { width, height, fps, quality, maxFrames }
  );
  checkAborted();
  if (hardwareResult?.blob?.size > 0) return hardwareResult;
  if (onProgress) onProgress(1, '硬件编码不可用，正在启动本地兼容导出引擎');

  // FFmpeg.wasm keeps imported frames in its virtual filesystem until encoding.
  // Bound the workload on phones before allocating hundreds of large JPEG frames.
  const deviceMemory = typeof navigator !== 'undefined' ? navigator.deviceMemory : undefined;
  const maxFrameBytes = options.maxFrameBytes ?? getDefaultExportFrameBudget(deviceMemory, options.mobileSafe !== false);
  if (!Number.isSafeInteger(maxFrameBytes) || maxFrameBytes <= 0) {
    throw new Error('导出帧内存预算无效，请恢复默认导出设置后重试。');
  }
  if (totalFramesEstimate > maxFrames) {
    throw new Error(`手机安全导出最多支持约 ${Math.floor(maxFrames / fps)} 秒（当前设置会生成 ${totalFramesEstimate} 帧）。请缩短视频，或选择较低帧率后重试。`);
  }
  if (width * height > 1920 * 1080) {
    throw new Error('当前导出分辨率过高，手机端建议使用720p左右画幅后重试。');
  }

  if (onProgress) onProgress(0, 'Loading FFmpeg');

  if (!ffmpegLoaded || !ffmpeg) {
    await loadFFmpeg(undefined, abortSignal);
  }

  checkAborted();

  const inputFiles = [];
  let totalFrameBytes = 0;
  const exportFFmpeg = ffmpeg;
  let offscreenCanvas = null;
  let exportWorkerTerminated = false;
  const terminateExportWorker = () => {
    if (exportWorkerTerminated) return;
    exportWorkerTerminated = true;
    try { exportFFmpeg.terminate(); } catch (_) {}
    if (ffmpeg === exportFFmpeg) {
      ffmpeg = null;
      ffmpegLoaded = false;
    }
  };
  const runFFmpegFileOperation = async (operation, label, timeoutMs = 120000) => {
    let timer = null;
    let abortHandler = null;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        terminateExportWorker();
        reject(new Error(`${label}连续 120 秒没有响应，已停止 FFmpeg 工作线程。请降低导出分辨率或重试。`));
      }, timeoutMs);
    });
    const abortPromise = new Promise((_, reject) => {
      abortHandler = () => {
        terminateExportWorker();
        reject(new DOMException('Export aborted', 'AbortError'));
      };
      if (abortSignal?.aborted) abortHandler();
      else abortSignal?.addEventListener('abort', abortHandler, { once: true });
    });
    try {
      checkAborted();
      return await Promise.race([operation, timeoutPromise, abortPromise]);
    } finally {
      clearTimeout(timer);
      if (abortHandler) abortSignal?.removeEventListener('abort', abortHandler);
    }
  };

  try {
    if (onProgress) onProgress(5, 'Rendering mixed audio');

    // OfflineAudioContext allocates a float32 stereo output before WAV conversion.
    // Reject a risky audio render before that large allocation happens on phones.
    const mayRenderAudio = composition.clips.some(clip => {
      // Keep the memory preflight consistent with renderMixedAudio: video
      // source audio is intentionally excluded from the final mix.
      if (clip.type !== 'audio') return false;
      const track = composition.getTrack(clip.trackId);
      if (track && (track.muted || !track.visible)) return false;
      const hasAudibleEnvelope = (clip.keyframes?.volume || []).some(point => Number(point.value) > 0);
      if ((clip.volume ?? 1) <= 0 && !hasAudibleEnvelope) return false;
      return Boolean(clip.file || clip.src);
    });
    if (mayRenderAudio) {
      const estimatedAudioBytes = getAudioRenderMemoryEstimate(duration);
      assertFrameMemoryBudget(0, estimatedAudioBytes, maxFrameBytes);
    }

    let audioBuffer = null;
    try {
      audioBuffer = await renderMixedAudio(composition, (pct) => {
        if (onProgress) onProgress(5 + Math.round(pct * 0.15), 'Rendering mixed audio');
      }, abortSignal);
    } catch (audioErr) {
      // Cancellation is a control-flow outcome, not an audio failure.
      rethrowExportAbort(audioErr);
      // Never silently export a silent video when the user added narration or music.
      // Make the audio problem visible so the user can fix it and retry.
      throw new Error(`配乐或配音处理失败，已停止导出，避免生成无声视频。原因：${audioErr?.message || '音频处理异常'}`);
    }

    checkAborted();
    const hasAudio = Boolean(audioBuffer && audioBuffer.length > 0 && audioBuffer.duration > 0.05);
    if (hasActiveTimelineAudio(composition) && !hasAudio) {
      throw new Error('时间线上存在配音或背景音乐，但解码后没有有效混音数据，已停止导出，避免生成无声 MP4。请重新生成配音或重新添加音乐后重试。');
    }

    // Encode mixed audio now, then release its large AudioBuffer before the
    // JPEG frame sequence accumulates in FFmpeg's virtual filesystem.
    if (hasAudio) {
      // Reject an oversized WAV before allocating its full ArrayBuffer/Blob.
      const expectedWavBytes = getAudioWavByteLength(audioBuffer);
      assertFrameMemoryBudget(0, expectedWavBytes, maxFrameBytes);
      let wavBlob = await audioBufferToWav(audioBuffer, abortSignal);
      let wavData = await fetchFile(wavBlob);
      if (wavData.byteLength !== expectedWavBytes) {
        throw new Error('音频转换结果尺寸异常，已停止导出以保护手机内存。');
      }
      totalFrameBytes = assertFrameMemoryBudget(totalFrameBytes, wavData.byteLength, maxFrameBytes);
      trackExportFile(inputFiles, 'audio.wav');
      await runFFmpegFileOperation(exportFFmpeg.writeFile('audio.wav', wavData), '写入音频文件');
      wavData = null;
      wavBlob = null;
      audioBuffer = null;
    }

    if (onProgress) onProgress(20, 'Rendering video frames');

    offscreenCanvas = document.createElement('canvas');
    offscreenCanvas.width = width;
    offscreenCanvas.height = height;
    const offCtx = offscreenCanvas.getContext('2d');
    if (!offCtx) {
      offscreenCanvas.width = 0;
      offscreenCanvas.height = 0;
      offscreenCanvas = null;
      throw new Error('手机浏览器无法创建视频渲染画布。请关闭其他占用内存的页面后重试，或降低导出分辨率。');
    }

    const totalFrames = Math.ceil(duration * fps);
    const frameDuration = 1 / fps;
    const videoClips = getExportableVideoClips(composition);

    const jpegQuality = quality === 'low' ? 0.68 : quality === 'medium' ? 0.78 : 0.88;
    for (let f = 0; f < totalFrames; f++) {
      checkAborted();
      const time = f * frameDuration;

      const seekPromises = [];
      for (const vClip of videoClips) {
        if (time >= vClip.startTime && time < vClip.startTime + vClip.duration) {
          const offset = time - vClip.startTime + vClip.trimStart;
          seekPromises.push(seekVideoToOffset(vClip.element, offset, abortSignal));
        }
      }
      if (seekPromises.length > 0) {
        await Promise.all(seekPromises);
      }

      canvasPreview.renderOffline(offCtx, time, width, height);

      let frameBlob = null;
      let frameBuffer = null;
      try {
        frameBlob = await captureCanvasBlob(offscreenCanvas, 'image/jpeg', jpegQuality, abortSignal);
        checkAborted();

        if (!frameBlob) {
          throw new Error(`Failed to capture canvas frame ${f}`);
        }

        totalFrameBytes = assertFrameMemoryBudget(totalFrameBytes, frameBlob.size, maxFrameBytes);
        const frameName = `frame_${String(f).padStart(5, '0')}.jpg`;
        frameBuffer = await fetchFile(frameBlob);
        // fetchFile materializes a second copy; release the Blob before writing
        // into FFmpeg's WASM filesystem to reduce the mobile peak-memory spike.
        frameBlob = null;
        trackExportFile(inputFiles, frameName);
        await runFFmpegFileOperation(exportFFmpeg.writeFile(frameName, frameBuffer), '写入视频画面帧');
      } finally {
        // Drop JS references immediately, including on write/abort failures.
        frameBlob = null;
        frameBuffer = null;
      }

      const progressPct = 20 + Math.round((f / totalFrames) * 60);
      if (onProgress) onProgress(progressPct, 'Rendering video frames');
    }

    if (onProgress) onProgress(82, 'Encoding video');

    const logMessages = [];
    const reportEncodingProgress = ratio => {
      if (!Number.isFinite(ratio) || !onProgress) return;
      const bounded = Math.max(0, Math.min(1, ratio));
      onProgress(82 + Math.round(bounded * 11), '正在编码 MP4（' + Math.round(bounded * 100) + '%）');
    };
    // Do not impose a fixed total encoding limit: slow Android phones may
    // legitimately need several minutes. Stop only after 180 seconds with no
    // FFmpeg log or progress event, which indicates a stalled worker.
    let encodingIdleTimer = null;
    let rejectEncodingIdle = null;
    const encodingIdleTimeout = new Promise((_, reject) => {
      rejectEncodingIdle = reject;
    });
    const resetEncodingIdleTimer = () => {
      clearTimeout(encodingIdleTimer);
      encodingIdleTimer = setTimeout(() => {
        terminateEncoder();
        rejectEncodingIdle(new Error('MP4 编码连续 180 秒没有进度或日志更新，编码工作线程可能已卡死。请降低分辨率或帧率后重试。'));
      }, 180000);
    };
    const progressCb = ({ progress }) => {
      resetEncodingIdleTimer();
      reportEncodingProgress(progress);
    };
    const logCb = ({ message }) => {
      resetEncodingIdleTimer();
      appendBoundedExportLog(logMessages, message);
      console.log('[ffmpeg]', message);
      // Older ffmpeg.wasm builds may not emit progress events consistently.
      // Parse the encoder's frame counter as a fallback for Android WebViews.
      const frameMatch = String(message).match(/\bframe=\s*(\d+)/);
      if (frameMatch) reportEncodingProgress(Number(frameMatch[1]) / Math.max(1, totalFrames));
    };
    ffmpeg.on('log', logCb);
    ffmpeg.on('progress', progressCb);
    resetEncodingIdleTimer();

    const args = [
      '-framerate', String(fps),
      '-start_number', '0',
      '-i', 'frame_%05d.jpg',
    ];

    if (hasAudio) {
      args.push('-i', 'audio.wav');
    }

    args.push(
      '-vf', `pad=ceil(iw/2)*2:ceil(ih/2)*2`,
      '-c:v', 'libx264',
      '-preset', quality === 'low' ? 'superfast' : 'ultrafast',
      '-crf', quality === 'high' ? '23' : quality === 'medium' ? '26' : '29',
      '-pix_fmt', 'yuv420p'
    );

    if (hasAudio) {
      args.push('-c:a', 'aac', '-b:a', quality === 'low' ? '96k' : '128k');
    } else {
      args.push('-an');
    }

    // Preserve the complete composition even when a source audio file is shorter.
    args.push('-t', duration.toFixed(3));
    args.push('export.mp4');

    trackExportFile(inputFiles, 'export.mp4');
    let ret;
    const encoder = exportFFmpeg;
    const terminateEncoder = terminateExportWorker;
    if (abortSignal) abortSignal.addEventListener('abort', terminateEncoder, { once: true });
    try {
      checkAborted();
      ret = await Promise.race([encoder.exec(args), encodingIdleTimeout]);
      checkAborted();
    } finally {
      clearTimeout(encodingIdleTimer);
      if (abortSignal) abortSignal.removeEventListener('abort', terminateEncoder);
      try { encoder.off('log', logCb); } catch (_) {}
      try { encoder.off('progress', progressCb); } catch (_) {}
    }

    if (ret !== 0) {
      const errDetail = logMessages.slice(-15).join('\n');
      throw new Error(`FFmpeg encoding failed (exit code ${ret}):\n${errDetail}`);
    }

    if (onProgress) onProgress(95, 'Finalizing export');

    // Keep cancellation active while the encoded MP4 is copied out of the
    // FFmpeg virtual filesystem. A large file read can take noticeable time
    // on mobile even after encoding has completed.
    checkAborted();
    if (abortSignal) abortSignal.addEventListener('abort', terminateEncoder, { once: true });
    let mp4Data;
    try {
      mp4Data = await runFFmpegFileOperation(encoder.readFile('export.mp4'), '读取最终 MP4 文件');
      checkAborted();
    } finally {
      if (abortSignal) abortSignal.removeEventListener('abort', terminateEncoder);
    }

    if (!mp4Data || mp4Data.length === 0) {
      throw new Error('FFmpeg failed to produce output MP4');
    }
    validateMp4Output(mp4Data, { requireAudio: hasAudio });

    if (onProgress) onProgress(100, 'Export complete');
    return { blob: createMp4Blob(mp4Data), ext: 'mp4' };
  } finally {
    // A terminated worker cannot service deleteFile requests; skipping virtual
    // filesystem cleanup avoids turning a handled timeout into another hang.
    if (!exportWorkerTerminated) {
      try {
        // Cleanup also calls into the FFmpeg worker; a stalled deleteFile must
        // not keep the completed export promise pending forever.
        await runFFmpegFileOperation(cleanupFiles(inputFiles, exportFFmpeg), '清理导出临时文件');
      } catch (cleanupError) {
        console.warn('[SN导出] 临时文件清理未能及时完成，已保护导出流程：', cleanupError);
      }
    }
    if (offscreenCanvas) {
      offscreenCanvas.width = 0;
      offscreenCanvas.height = 0;
      offscreenCanvas = null;
    }
  }
}

/** Create the output Blob directly from FFmpeg's byte view without an extra full-size slice copy. */
export function createMp4Blob(data) {
  if (!data || data.length === 0) throw new Error('FFmpeg failed to produce output MP4');
  return new Blob([data], { type: 'video/mp4' });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);

  try {
    // Mobile browsers may take longer than desktop browsers to hand the
    // object URL to the download manager. Keep the URL alive long enough
    // for Android Chrome/WebView to begin reading the MP4.
    a.click();
  } catch (error) {
    URL.revokeObjectURL(url);
    a.remove();
    throw error;
  }

  // Keep the URL available briefly so mobile users can tap the visible
  // fallback link if the browser does not start the automatic download.
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
  return url;
}
