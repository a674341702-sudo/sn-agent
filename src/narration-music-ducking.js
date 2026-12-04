/**
 * Lower the music bed around narration windows so speech stays intelligible.
 * Times are clip-local seconds; windows are merged before attack/release ramps.
 */
export function getNarrationAwareMusicKeyframes(duration, baseVolume = 0.12, voiceWindows = [], options = {}) {
  const length = Number(duration);
  if (!Number.isFinite(length) || length <= 0) return [];
  const base = Number.isFinite(Number(baseVolume)) ? Math.max(0, Math.min(0.5, Number(baseVolume))) : 0.12;
  const duckRatio = Number.isFinite(Number(options.duckRatio))
    ? Math.max(0.2, Math.min(0.9, Number(options.duckRatio)))
    : 0.3;
  const attack = Number.isFinite(Number(options.attackSeconds)) ? Math.max(0, Math.min(1, Number(options.attackSeconds))) : 0.18;
  const release = Number.isFinite(Number(options.releaseSeconds)) ? Math.max(0, Math.min(1.5, Number(options.releaseSeconds))) : 0.42;
  const fadeIn = Math.min(1.2, length / 3);
  const fadeOut = Math.min(1.2, length / 3);
  const windows = Array.from(voiceWindows || [])
    .map(item => ({ start: Number(item?.start), end: Number(item?.end) }))
    .filter(item => Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start)
    .map(item => ({ start: Math.max(0, item.start), end: Math.min(length, item.end) }))
    .filter(item => item.end > item.start)
    .sort((a, b) => a.start - b.start);
  const merged = [];
  for (const window of windows) {
    const previous = merged[merged.length - 1];
    if (previous && window.start <= previous.end + attack + release) previous.end = Math.max(previous.end, window.end);
    else merged.push({ ...window });
  }
  const duck = base * duckRatio;
  const points = [
    { time: 0, value: 0 },
    { time: fadeIn, value: base },
    { time: Math.max(fadeIn, length - fadeOut), value: base },
    { time: length, value: 0 }
  ];
  for (const window of merged) {
    const downAt = Math.max(0, window.start - attack);
    const upAt = Math.min(length, window.end + release);
    points.push(
      { time: downAt, value: base },
      { time: window.start, value: duck },
      { time: window.end, value: duck },
      { time: upAt, value: base }
    );
  }
  const grouped = new Map();
  for (const point of points) {
    const time = Math.round(Math.max(0, Math.min(length, point.time)) * 1e6) / 1e6;
    const value = Math.max(0, Math.min(0.5, point.value));
    grouped.set(time, grouped.has(time) ? Math.min(grouped.get(time), value) : value);
  }
  return [...grouped.entries()].sort((a, b) => a[0] - b[0])
    .map(([time, value], index, all) => ({
      time,
      value,
      easing: index === 0 ? 'easeOut' : index === all.length - 1 ? 'easeIn' : 'easeInOut'
    }));
}

/** Convert global narration windows into the time range of one video clip. */
export function getClipLocalNarrationWindows(clipStart, clipDuration, voiceWindows = []) {
  const start = Number(clipStart);
  const duration = Number(clipDuration);
  if (!Number.isFinite(start) || !Number.isFinite(duration) || duration <= 0) return [];
  const end = start + duration;
  return Array.from(voiceWindows || []).map(window => {
    const voiceStart = Number(window?.start);
    const voiceEnd = Number(window?.end);
    if (!Number.isFinite(voiceStart) || !Number.isFinite(voiceEnd) || voiceEnd <= voiceStart) return null;
    const overlapStart = Math.max(start, voiceStart);
    const overlapEnd = Math.min(end, voiceEnd);
    return overlapEnd > overlapStart
      ? { start: overlapStart - start, end: overlapEnd - start }
      : null;
  }).filter(Boolean);
}
