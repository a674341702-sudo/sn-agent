import { getDedicatedAiServiceUrl } from '../ai-service-client.js';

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
