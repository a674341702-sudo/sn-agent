/**
 * Fade only the opening and closing edges of the whole sequence.
 * Internal shot boundaries stay fully opaque to prevent a black flash.
 */
export function getSequenceEdgeOpacity(index, total, startTime, duration, fadeDuration) {
  const count = Math.max(0, Math.floor(Number(total) || 0));
  const position = Math.floor(Number(index) || 0);
  if (!count || position < 0 || position >= count) return null;
  const start = Number(startTime) || 0;
  const length = Math.max(0, Number(duration) || 0);
  const fade = Math.min(Math.max(0, Number(fadeDuration) || 0), length / 4);
  const frames = [];
  if (position === 0) {
    frames.push({ time: start, value: 0, easing: 'easeOut' });
    frames.push({ time: start + fade, value: 1, easing: 'easeInOut' });
  }
  if (position === count - 1) {
    if (!frames.length) frames.push({ time: start, value: 1, easing: 'easeInOut' });
    frames.push({ time: start + length - fade, value: 1, easing: 'easeInOut' });
    frames.push({ time: start + length, value: 0, easing: 'easeIn' });
  }
  return frames.length ? frames : null;
}


/**
 * Fade a new spatial still over the preceding spatial still.
 * The preceding image remains underneath at full opacity; source-over blending
 * then produces a true dissolve without dimming the combined picture.
 */
export function getSpatialCrossfadeOpacity(startTime, duration = 0.22) {
  const start = Number.isFinite(Number(startTime)) ? Number(startTime) : 0;
  const fade = Math.max(0, Number(duration) || 0);
  if (fade <= 0) return null;
  return [
    { time: start, value: 0, easing: 'easeOut' },
    { time: start + fade, value: 1, easing: 'easeInOut' }
  ];
}

/**
 * Merge opacity keyframes from transitions and sequence edges.
 * Later groups win at identical timestamps, and the result is chronological.
 */
export function mergeOpacityKeyframes(...groups) {
  const byTime = new Map();
  for (const group of groups) {
    for (const point of Array.isArray(group) ? group : []) {
      const time = Number(point?.time);
      const value = Number(point?.value);
      if (Number.isFinite(time) && Number.isFinite(value)) {
        byTime.set(time, { time, value, easing: point.easing || 'linear' });
      }
    }
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}
