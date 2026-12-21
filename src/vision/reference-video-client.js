import { getAiServiceUrl, getAiServiceBaseUrl } from '../ai-service-client.js';
import { getCloudBaseAccessToken } from '../cloudbase-storage-client.js';

const MAX_KEYFRAMES = 5;
const MAX_FRAME_BYTES = 1024 * 1024;

async function referenceBlobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  const encode = globalThis.btoa || globalThis.window?.btoa;
  if (typeof encode !== 'function') throw new Error('当前环境不支持参考图片编码');
  return 'data:' + (blob.type || 'image/jpeg') + ';base64,' + encode.call(globalThis, binary);
}

export async function analyzeReferenceVideoKeyframes(frames, timestamps, durationSeconds, {
  signal,
  fetchImpl = globalThis.fetch,
  config,
  getAccessToken = getCloudBaseAccessToken
} = {}) {
  const endpoint = getAiServiceUrl('videoVision', config);
  if (!endpoint) return null;
  const samples = Array.from(frames || []);
  const times = Array.from(timestamps || []);
  if (!samples.length || samples.length > MAX_KEYFRAMES || samples.length !== times.length) {
    throw new Error('参考视频关键帧数量或时间信息不正确');
  }
  const keyframes = [];
  for (let index = 0; index < samples.length; index += 1) {
    const blob = samples[index];
    if (!(blob instanceof Blob) || blob.size < 1024 || blob.size > MAX_FRAME_BYTES) {
      throw new Error('参考视频关键帧文件大小异常');
    }
    const timestamp = Number(times[index]);
    if (!Number.isFinite(timestamp) || timestamp < 0) throw new Error('参考视频关键帧时间不正确');
    keyframes.push(await referenceBlobToDataUrl(blob));
  }
  const requestBody = {
    task: 'reference_video',
    keyframes,
    timestamps_seconds: times.map(Number),
    duration_seconds: Math.min(600, Math.max(0, Number(durationSeconds) || 0))
  };
  const accessToken = await getAccessToken();
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + accessToken
    },
    body: JSON.stringify(requestBody),
    signal,
    cache: 'no-store',
    credentials: 'omit'
  });
  if (!response.ok) {
    let detail = '';
    try {
      const payload = await response.json();
      detail = payload.detail || payload.message || payload.error || '';
    } catch {}
    throw new Error(detail || ('参考视频 AI 解析失败（HTTP ' + response.status + '）'));
  }
  let payload;
  try { payload = await response.json(); } catch {
    throw new Error('参考视频解析服务返回的不是有效 JSON');
  }
  if (payload?.success !== true || !Array.isArray(payload.segments) || !payload.segments.length) {
    throw new Error('参考视频解析结果不完整');
  }
  return payload.segments.slice(0, 20).map((segment, index) => {
    const start = Number(segment.start_seconds);
    const end = Number(segment.end_seconds);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
      throw new Error('参考视频解析包含无效时间段');
    }
    const clean = (value, max = 120) => typeof value === 'string' ? value.trim().slice(0, max) : '';
    return {
      index: index + 1,
      start_seconds: Math.min(600, start),
      end_seconds: Math.min(600, end),
      scene: clean(segment.scene),
      shot_size: clean(segment.shot_size, 60),
      camera_motion: clean(segment.camera_motion, 80),
      caption_rhythm: clean(segment.caption_rhythm, 100),
      notes: clean(segment.notes, 200)
    };
  });
}


const MAX_REFERENCE_VIDEO_BYTES = 100 * 1024 * 1024;

function referenceWaitForMedia(video, eventName, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => cleanup(new Error('参考视频画面读取超时')), timeoutMs);
    const done = () => cleanup();
    const fail = () => cleanup(new Error('参考视频解码失败'));
    function cleanup(error) {
      clearTimeout(timer);
      video.removeEventListener(eventName, done);
      video.removeEventListener('error', fail);
      error ? reject(error) : resolve();
    }
    video.addEventListener(eventName, done, { once: true });
    video.addEventListener('error', fail, { once: true });
  });
}

function histogramFromImageData(imageData) {
  const histogram = new Array(48).fill(0);
  const data = imageData?.data;
  if (!data || !data.length) throw new Error('参考视频画面像素为空');
  let pixels = 0;
  for (let i = 0; i < data.length; i += 4) {
    histogram[Math.min(15, data[i] >> 4)] += 1;
    histogram[16 + Math.min(15, data[i + 1] >> 4)] += 1;
    histogram[32 + Math.min(15, data[i + 2] >> 4)] += 1;
    pixels += 1;
  }
  for (let channel = 0; channel < 3; channel += 1) {
    for (let bin = 0; bin < 16; bin += 1) histogram[channel * 16 + bin] /= Math.max(1, pixels);
  }
  return histogram;
}

export function detectSceneCutsFromHistograms(histograms, timestamps, durationSeconds, threshold = 0.36) {
  const frames = Array.from(histograms || []);
  const times = Array.from(timestamps || []).map(Number);
  const duration = Math.max(0, Math.min(600, Number(durationSeconds) || 0));
  if (frames.length < 2 || frames.length !== times.length || duration <= 0) {
    return { engine: 'SN本地画面变化检测', duration_seconds: duration, shot_count: 0, average_shot_seconds: 0, cuts: [] };
  }
  const cutTimes = [];
  let lastCut = 0;
  for (let index = 1; index < frames.length; index += 1) {
    const before = frames[index - 1];
    const after = frames[index];
    if (!Array.isArray(before) || !Array.isArray(after) || before.length !== 48 || after.length !== 48) continue;
    let distance = 0;
    for (let bin = 0; bin < 48; bin += 1) distance += Math.abs(Number(before[bin]) - Number(after[bin]));
    distance /= 6;
    const time = Math.max(0, Math.min(duration, times[index]));
    if (distance >= threshold && time - lastCut >= 0.8 && duration - time >= 0.35) {
      cutTimes.push(time);
      lastCut = time;
    }
  }
  const boundaries = [0, ...cutTimes, duration];
  const cuts = [];
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const start = boundaries[index];
    const end = boundaries[index + 1];
    if (end - start < 0.35) continue;
    cuts.push({
      index: cuts.length + 1,
      start_seconds: Math.round(start * 10) / 10,
      end_seconds: Math.round(end * 10) / 10,
      duration_seconds: Math.round((end - start) * 10) / 10
    });
  }
  return {
    engine: 'SN本地画面变化检测（近似切点）',
    duration_seconds: duration,
    shot_count: cuts.length,
    average_shot_seconds: cuts.length ? duration / cuts.length : duration,
    cuts
  };
}

async function analyzeReferenceVideoCutsLocally(file, {
  documentImpl = globalThis.document,
  urlImpl = globalThis.URL
} = {}) {
  if (!documentImpl?.createElement || !urlImpl?.createObjectURL) return null;
  const objectUrl = urlImpl.createObjectURL(file);
  const video = documentImpl.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  try {
    const metadataReady = referenceWaitForMedia(video, 'loadedmetadata');
    video.src = objectUrl;
    await metadataReady;
    const duration = Number(video.duration);
    if (!Number.isFinite(duration) || duration <= 0 || duration > 600 || !video.videoWidth || !video.videoHeight) {
      throw new Error('参考视频时长或画面尺寸无效');
    }
    const canvas = documentImpl.createElement('canvas');
    canvas.width = 96;
    canvas.height = 54;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('无法创建参考视频切点分析画布');
    const sampleCount = Math.min(120, Math.max(8, Math.ceil(duration / 0.75) + 1));
    const timestamps = Array.from({ length: sampleCount }, (_, index) => duration * index / (sampleCount - 1));
    const histograms = [];
    for (const timestamp of timestamps) {
      const target = Math.min(Math.max(0, timestamp), Math.max(0, duration - 0.05));
      if (Math.abs(video.currentTime - target) > 0.04) {
        const seekReady = referenceWaitForMedia(video, 'seeked');
        video.currentTime = target;
        await seekReady;
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      histograms.push(histogramFromImageData(context.getImageData(0, 0, canvas.width, canvas.height)));
    }
    return detectSceneCutsFromHistograms(histograms, timestamps, duration);
  } finally {
    video.pause?.();
    video.removeAttribute('src');
    video.load?.();
    urlImpl.revokeObjectURL(objectUrl);
  }
}

/** Analyze shot boundaries through the existing domestic TTS service host. */
export async function analyzeReferenceVideoCuts(file, {
  signal,
  fetchImpl = globalThis.fetch,
  config = globalThis.XIAOZHI_CONFIG || {}
} = {}) {
  if (!(file instanceof Blob) || file.size < 1024 || file.size > MAX_REFERENCE_VIDEO_BYTES) {
    throw new Error("参考视频大小异常，需在1KB到100MB之间");
  }
  const endpoint = getAiServiceUrl("videoAnalysis", config) ||
    (getAiServiceBaseUrl(config) ? getAiServiceBaseUrl(config) + "/v1/video/analyze" : "");
  if (!endpoint) return analyzeReferenceVideoCutsLocally(file);
  const form = new FormData();
  form.append("video", file, String(file.name || "reference.mp4").slice(0, 100));
  let payload = null;
  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: { Accept: "application/json" },
      body: form,
      signal,
      cache: "no-store",
      credentials: "omit"
    });
    try { payload = await response.json(); } catch {}
    if (!response.ok || payload?.success !== true || !Array.isArray(payload.cuts)) {
      return await analyzeReferenceVideoCutsLocally(file);
    }
  } catch {
    return await analyzeReferenceVideoCutsLocally(file);
  }
  const cuts = payload.cuts.slice(0, 120).map((cut, index) => {
    const start = Number(cut.start_seconds);
    const end = Number(cut.end_seconds);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
      throw new Error("参考视频切点包含无效时间");
    }
    return {
      index: index + 1,
      start_seconds: start,
      end_seconds: end,
      duration_seconds: Number.isFinite(Number(cut.duration_seconds))
        ? Number(cut.duration_seconds) : end - start
    };
  });
  return {
    engine: String(payload.engine || "PySceneDetect"),
    duration_seconds: Math.max(0, Number(payload.duration_seconds) || 0),
    shot_count: Math.max(0, Number(payload.shot_count) || cuts.length),
    average_shot_seconds: Math.max(0, Number(payload.average_shot_seconds) || 0),
    cuts
  };
}
