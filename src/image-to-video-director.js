const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|gif|avif)$/i;
const BEAT_PRIORITY = Object.freeze({
  hook: 100,
  reveal: 90,
  detail: 80,
  proof: 70,
  setup: 50,
  cta: 20
});

export function isStillImageFile(file) {
  return Boolean(file && (
    String(file.type || '').startsWith('image/') ||
    IMAGE_EXTENSIONS.test(String(file.name || ''))
  ));
}

/**
 * Select hero shots across distinct story beats. Real video uploads are never
 * replaced; generated clips are reserved for the strongest still-image beats.
 */
export function selectImageToVideoShots({ files = [], orderedAssignments = [], shotPlan = [], maxShots = 3 } = {}) {
  const limit = Math.max(1, Math.min(5, Math.floor(Number(maxShots) || 3)));
  const candidates = orderedAssignments.map(assignment => {
    const fileIndex = Number(assignment?.fileIndex);
    const shotIndex = Number(assignment?.shotIndex);
    const file = files[fileIndex];
    const shot = shotPlan[shotIndex];
    if (!Number.isInteger(fileIndex) || !Number.isInteger(shotIndex) || !isStillImageFile(file) || !shot) return null;
    const beat = String(shot.story_beat || '').toLowerCase();
    const role = String(shot.role || '');
    const score = (BEAT_PRIORITY[beat] || 0) +
      (/门头|招牌|外观|客房|菜品|产品|主打/.test(role) ? 10 : 0);
    return { file, fileIndex, shotIndex, shot, score, beat };
  }).filter(Boolean).sort((a, b) => b.score - a.score || a.shotIndex - b.shotIndex);

  const selected = [];
  const usedFiles = new Set();
  const usedBeats = new Set();
  for (const candidate of candidates) {
    if (selected.length >= limit) break;
    if (usedBeats.has(candidate.beat)) continue;
    selected.push(candidate);
    usedFiles.add(candidate.fileIndex);
    usedBeats.add(candidate.beat);
  }
  for (const candidate of candidates) {
    if (selected.length >= limit) break;
    if (usedFiles.has(candidate.fileIndex)) continue;
    selected.push(candidate);
    usedFiles.add(candidate.fileIndex);
  }
  return selected.sort((a, b) => a.shotIndex - b.shotIndex);
}

/** Backwards-compatible single hero selector. */
export function selectImageToVideoHeroShot(options = {}) {
  return selectImageToVideoShots({ ...options, maxShots: 1 })[0] || null;
}

export function resolveAssignedMerchantFile({ files = [], generatedFiles = new Map(), assignment = {} } = {}) {
  const fileIndex = Number(assignment?.fileIndex);
  if (!Number.isInteger(fileIndex) || fileIndex < 0) return null;
  return generatedFiles?.get?.(fileIndex) || files[fileIndex] || null;
}

/**
 * Tencent Hunyuan accepts a short prompt (the gateway enforces 200 chars).
 * Put identity/motion safety first so truncation can never discard the guardrails.
 */
export function buildImageToVideoPrompt({ shot = {}, industry = '', shop = '' } = {}) {
  const role = String(shot.role || '商家展示镜头').replace(/[。！？；]/g, '').trim().slice(0, 22);
  const beat = String(shot.story_beat || '').toLowerCase();
  let movement = '镜头极缓慢稳定推进';
  if (/客房|房间|大厅|空间|环境/.test(role)) movement = '镜头沿原空间缓慢横移并轻推';
  else if (/门头|招牌文字|店招|外观/.test(role)) movement = '镜头平稳揭示门店后轻推';
  else if (/菜品|产品|商品|细节/.test(role)) movement = '微距推进，缓慢突出真实质感';
  else if (beat === 'hook') movement = '平滑建立主体后轻推';
  const context = [String(industry || '').trim(), String(shop || '').trim()]
    .filter(Boolean).join('·').replace(/[。！？；]/g, '').slice(0, 24);
  const narration = String(shot.narration || shot.caption || '').replace(/[。！？；]/g, '').trim().slice(0, 24);
  const parts = [
    '写实商业广告，严格保持原图主体外观、人物、商品、建筑及空间布局不变；',
    '禁止变形、融化、闪烁、抖动、漂移、瞬移、虚构文字和新增物体；',
    movement + '，单镜头连续运动，物理自然，主体清晰稳定。',
    role ? '内容：' + role + '。' : '',
    context ? '场景：' + context + '。' : '',
    narration ? '重点：' + narration + '。' : ''
  ];
  let prompt = parts.join('');
  if ([...prompt].length <= 200) return prompt;
  // Preserve the highest-value constraints and movement before optional context.
  prompt = parts.slice(0, 3).join('');
  const remaining = 200 - [...prompt].length;
  if (remaining > 8 && role) prompt += '内容：' + [...role].slice(0, Math.max(0, remaining - 4)).join('') + '。';
  return [...prompt].slice(0, 200).join('');
}
