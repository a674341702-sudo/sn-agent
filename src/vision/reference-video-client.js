import { getDedicatedAiServiceUrl, getAiServiceBaseUrl } from '../ai-service-client.js';

const MAX_KEYFRAMES = 5;
const MAX_FRAME_BYTES = 1024 * 1024;

export async function analyzeReferenceVideoKeyframes(frames, timestamps, durationSeconds, {
  signal,
  fetchImpl = globalThis.fetch,
  config
} = {}) {
  const endpoint = getDedicatedAiServiceUrl('videoAnalysis', config);
  if (!endpoint) return null;
  const samples = Array.from(frames || []);
  const times = Array.from(timestamps || []);
  if (!samples.length || samples.length > MAX_KEYFRAMES || samples.length !== times.length) {
    throw new Error('参考视频关键帧数量或时间信息不正确');
  }
  const form = new FormData();
  samples.forEach((blob, index) => {
    if (!(blob instanceof Blob) || blob.size < 1024 || blob.size > MAX_FRAME_BYTES) {
      throw new Error('参考视频关键帧文件大小异常');
    }
    const timestamp = Number(times[index]);
    if (!Number.isFinite(timestamp) || timestamp < 0) throw new Error('参考视频关键帧时间不正确');
    form.append('keyframes', blob, 'reference-frame-' + String(index + 1).padStart(2, '0') + '.jpg');
  });
  form.append('timestamps_seconds', JSON.stringify(times.map(Number)));
  form.append('duration_seconds', String(Math.min(600, Math.max(0, Number(durationSeconds) || 0))));
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: form,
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

/** Analyze shot boundaries through the existing domestic TTS service host. */
export async function analyzeReferenceVideoCuts(file, {
  signal,
  fetchImpl = globalThis.fetch,
  config = globalThis.XIAOZHI_CONFIG || {}
} = {}) {
  if (!(file instanceof Blob) || file.size < 1024 || file.size > MAX_REFERENCE_VIDEO_BYTES) {
    throw new Error("参考视频大小异常，需在1KB到100MB之间");
  }
  const endpoint = getDedicatedAiServiceUrl("videoAnalysis", config) ||
    (getAiServiceBaseUrl(config) ? getAiServiceBaseUrl(config) + "/v1/video/analyze" : "");
  if (!endpoint) return null;
  const form = new FormData();
  form.append("video", file, String(file.name || "reference.mp4").slice(0, 100));
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: { Accept: "application/json" },
    body: form,
    signal,
    cache: "no-store",
    credentials: "omit"
  });
  let payload = null;
  try { payload = await response.json(); } catch {}
  if (!response.ok) {
    throw new Error(payload?.detail || payload?.message || "参考视频切点分析失败（HTTP " + response.status + "）");
  }
  if (payload?.success !== true || !Array.isArray(payload.cuts)) {
    throw new Error("PySceneDetect没有返回有效镜头切点");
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
