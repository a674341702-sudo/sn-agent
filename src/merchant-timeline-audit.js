/**
 * Validate that the merchant edit uses one consistent timeline for visuals,
 * subtitles, narration and the music bed before preview/export.
 */
export function auditMerchantTimeline({
  shots = [],
  visuals = [],
  subtitles = [],
  narrationWindows = [],
  totalDuration,
  storyDuration = totalDuration,
  musicDuration = null,
  tolerance = 0.06
} = {}) {
  const errors = [];
  const finitePositive = value => Number.isFinite(value) && value > 0;
  if (!Array.isArray(shots) || !shots.length) errors.push('没有可用镜头');
  if (!finitePositive(totalDuration)) errors.push('成片总时长无效');
  let cursor = 0;
  for (let index = 0; index < shots.length; index++) {
    const shot = shots[index];
    if (!shot || !Number.isFinite(shot.start) || !finitePositive(shot.duration)) {
      errors.push('第 ' + (index + 1) + ' 个镜头时间无效');
      continue;
    }
    if (Math.abs(shot.start - cursor) > tolerance) {
      errors.push('第 ' + (index + 1) + ' 个镜头与上一镜头之间存在时间断层');
    }
    cursor = shot.start + shot.duration;
  }
  if (visuals.length !== shots.length) {
    errors.push('实际画面轨道数量与镜头清单不一致');
  }
  for (let index = 0; index < Math.min(visuals.length, shots.length); index++) {
    const visual = visuals[index];
    const shot = shots[index];
    if (!Number.isFinite(visual?.startTime) || !finitePositive(visual?.duration) ||
        Math.abs(visual.startTime - shot.start) > tolerance ||
        visual.duration + tolerance < shot.duration) {
      errors.push('第 ' + (index + 1) + ' 个实际画面没有覆盖对应镜头时间');
    }
  }
  if (Number.isFinite(storyDuration) && Math.abs(cursor - storyDuration) > tolerance) {
    errors.push('镜头总时长与成片总时长不一致');
  }
  if (subtitles.length && subtitles.length !== shots.length) {
    errors.push('字幕数量与镜头数量不一致');
  }
  for (let index = 0; index < Math.min(subtitles.length, shots.length); index++) {
    const subtitle = subtitles[index];
    const shot = shots[index];
    if (!Number.isFinite(subtitle?.startTime) || !finitePositive(subtitle?.duration) ||
        Math.abs(subtitle.startTime - shot.start) > tolerance ||
        Math.abs(subtitle.duration - shot.duration) > tolerance) {
      errors.push('第 ' + (index + 1) + ' 段字幕没有与对应镜头对齐');
    }
  }
  const orderedNarration = [...narrationWindows].sort((a, b) => (a?.start ?? 0) - (b?.start ?? 0));
  for (let index = 0; index < orderedNarration.length; index++) {
    const window = orderedNarration[index];
    if (!Number.isFinite(window?.start) || !Number.isFinite(window?.end) ||
        window.end <= window.start || window.start < -tolerance ||
        window.end > storyDuration + tolerance) {
      errors.push('第 ' + (index + 1) + ' 段旁白超出成片时间范围');
      continue;
    }
    if (index > 0 && window.start < orderedNarration[index - 1].end - tolerance) {
      errors.push('第 ' + (index + 1) + ' 段旁白与上一段发生时间重叠');
    }
    // Per-shot TTS carries shotIndex; verify it starts on its assigned shot
    // and finishes before that shot changes. A single full-story narration
    // intentionally has no shotIndex and remains supported.
    if (Number.isInteger(window.shotIndex)) {
      const shot = shots[window.shotIndex];
      if (!shot || Math.abs(window.start - shot.start) > tolerance ||
          window.end > shot.start + shot.duration + tolerance) {
        errors.push('第 ' + (window.shotIndex + 1) + ' 段旁白没有完整落在对应镜头内');
      }
    }
  }
  if (musicDuration !== null &&
      (!finitePositive(musicDuration) || Math.abs(musicDuration - totalDuration) > tolerance)) {
    errors.push('背景音乐长度与成片总时长不一致');
  }
  return { valid: errors.length === 0, errors, duration: Number.isFinite(totalDuration) ? totalDuration : 0 };
}
