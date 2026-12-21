function roundSeconds(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.round(number * 10) / 10 : 0;
}

/**
 * Convert scene cuts and visual observations into a reusable, abstract
 * commercial-director recipe. It deliberately excludes source frames/audio.
 */
export function buildReferenceVideoRecipe({ visualSegments = [], cuts = null, duration = 0 } = {}) {
  const visual = Array.from(visualSegments || []).filter(item => item && typeof item === 'object').slice(0, 20);
  const scenes = Array.from(cuts?.cuts || []).filter(item =>
    Number.isFinite(Number(item.start_seconds)) &&
    Number.isFinite(Number(item.end_seconds)) &&
    Number(item.end_seconds) > Number(item.start_seconds)
  ).slice(0, 120);
  const average = Number(cuts?.average_shot_seconds);
  const visualDurations = visual.map(item => Number(item.end_seconds) - Number(item.start_seconds))
    .filter(value => Number.isFinite(value) && value > 0);
  const averageSeconds = Number.isFinite(average) && average > 0
    ? average
    : scenes.length
      ? scenes.reduce((sum, item) => sum + (Number(item.end_seconds) - Number(item.start_seconds)), 0) / scenes.length
      : visualDurations.length
        ? visualDurations.reduce((sum, value) => sum + value, 0) / visualDurations.length
        : 0;
  const firstShotSeconds = scenes[0]
    ? Number(scenes[0].end_seconds) - Number(scenes[0].start_seconds)
    : visual[0] ? Number(visual[0].end_seconds) - Number(visual[0].start_seconds) : 0;
  const pace = averageSeconds > 0
    ? averageSeconds <= 2.5 ? '快节奏，适合高频信息钩子'
      : averageSeconds <= 4.5 ? '中速节奏，适合卖点逐层展开'
      : '舒缓节奏，适合空间与氛围展示'
    : '暂缺切点数据，需由导演根据素材确定节奏';
  const movement = [...new Set(visual.map(item => String(item.camera_motion || '').trim()).filter(Boolean))].slice(0, 6);
  const sizes = [...new Set(visual.map(item => String(item.shot_size || '').trim()).filter(Boolean))].slice(0, 6);
  const captions = [...new Set(visual.map(item => String(item.caption_rhythm || '').trim()).filter(Boolean))].slice(0, 5);
  const sequence = visual.map(item => {
    const start = roundSeconds(item.start_seconds);
    const end = roundSeconds(item.end_seconds);
    const parts = [item.scene, item.shot_size, item.camera_motion, item.caption_rhythm].map(value => String(value || '').trim()).filter(Boolean);
    return (start.toFixed(1) + '–' + end.toFixed(1) + '秒：' + parts.join('；')).slice(0, 220);
  }).slice(0, 12);
  const totalDuration = roundSeconds(duration || cuts?.duration_seconds || 0);
  return {
    duration_seconds: totalDuration,
    shot_count: Number(cuts?.shot_count) || scenes.length || visual.length,
    average_shot_seconds: roundSeconds(averageSeconds),
    opening_hook_seconds: roundSeconds(firstShotSeconds),
    pacing: pace,
    camera_language: movement,
    shot_sizes: sizes,
    caption_rhythm: captions,
    sequence,
    director_notes: [
      firstShotSeconds > 0 ? '参考片开场约' + roundSeconds(firstShotSeconds) + '秒建立第一钩子；SN应按商家素材重新设计开场，不照搬画面。' : '',
      averageSeconds > 0 ? '参考片平均镜头约' + roundSeconds(averageSeconds) + '秒，整体为' + pace + '。' : pace,
      movement.length ? '可研究的运镜类型：' + movement.join('、') + '。' : '',
      sizes.length ? '可研究的景别组合：' + sizes.join('、') + '。' : '',
      captions.length ? '可研究的字幕节奏：' + captions.join('；') + '。' : '',
      '只迁移节奏、景别、运镜和叙事结构；必须用商家自己的素材、文案和声音重新创作，不复制原视频画面、音乐、人物或品牌。'
    ].filter(Boolean)
  };
}

export function formatReferenceVideoRecipe(recipe) {
  if (!recipe || typeof recipe !== 'object') return '';
  const lines = [
    '【可迁移的导演策略】',
    '参考片时长：' + (recipe.duration_seconds || '未知') + '秒；镜头数：' + (recipe.shot_count || '未知') +
      '；平均镜头：' + (recipe.average_shot_seconds || '未知') + '秒；开场钩子：' + (recipe.opening_hook_seconds || '未知') + '秒。',
    '节奏判断：' + (recipe.pacing || '需人工判断')
  ];
  if (recipe.camera_language?.length) lines.push('运镜语言：' + recipe.camera_language.join('、'));
  if (recipe.shot_sizes?.length) lines.push('景别组合：' + recipe.shot_sizes.join('、'));
  if (recipe.caption_rhythm?.length) lines.push('字幕节奏：' + recipe.caption_rhythm.join('；'));
  if (recipe.sequence?.length) lines.push('镜头观察：' + recipe.sequence.join('；'));
  if (recipe.director_notes?.length) lines.push(...recipe.director_notes);
  return lines.join('\n').slice(0, 2600);
}
