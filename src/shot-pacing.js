/**
 * Allocate a target runtime across director shots.
 * Explicit director timings are treated as relative weights, then safely
 * normalized so the visual sequence fits the requested runtime.
 */
export function getDirectorShotDurations(shotPlan = [], targetSeconds = 30) {
  const count = Array.isArray(shotPlan) ? shotPlan.length : 0;
  const target = Number(targetSeconds);
  if (!count || !Number.isFinite(target) || target <= 0) return [];
  const min = Math.min(2.2, target / count);
  const max = Math.max(min, target - min * (count - 1));
  const weights = shotPlan.map((shot, index) => {
    const requested = Number(shot?.duration_seconds);
    if (Number.isFinite(requested) && requested > 0) return Math.max(0.5, Math.min(12, requested));
    const beat = String(shot?.story_beat || '');
    const beatWeights = { hook: 1.16, reveal: 1.12, setup: 1, detail: 0.9, proof: 1.08, experience: 1.02, atmosphere: 0.98, trust: 1.04, cta: 0.94 };
    if (Object.hasOwn(beatWeights, beat)) return beatWeights[beat];
    const role = String(shot?.role || '');
    if (/开场|门头|招牌|外观|亮相/.test(role)) return 1.12;
    if (/产品|菜品|细节|特写|服务/.test(role)) return 1.08;
    if (/客房|空间|环境|大厅|全景/.test(role)) return 1.04;
    if (/结尾|引导|优惠|到店|行动/.test(role)) return 0.92;
    return index === 0 ? 1.05 : 1;
  });
  const durations = Array(count).fill(0);
  const active = new Set(weights.map((_, index) => index));
  let remaining = target;
  while (active.size) {
    const weightTotal = [...active].reduce((sum, index) => sum + weights[index], 0);
    let clamped = false;
    for (const index of [...active]) {
      const proposed = remaining * weights[index] / weightTotal;
      if (proposed < min) {
        durations[index] = min;
        remaining -= min;
        active.delete(index);
        clamped = true;
      } else if (proposed > max) {
        durations[index] = max;
        remaining -= max;
        active.delete(index);
        clamped = true;
      }
    }
    if (!clamped) {
      const totalWeight = [...active].reduce((sum, index) => sum + weights[index], 0);
      for (const index of active) durations[index] = remaining * weights[index] / totalWeight;
      break;
    }
  }
  const rounded = durations.map(value => Math.round(value * 100) / 100);
  const delta = Math.round((target - rounded.reduce((sum, value) => sum + value, 0)) * 100) / 100;
  if (rounded.length) rounded[rounded.length - 1] = Math.max(0, Math.round((rounded[rounded.length - 1] + delta) * 100) / 100);
  return rounded;
}
