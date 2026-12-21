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

/** Choose an explicitly allowlisted video model by shot role. */
export function selectVideoModelForShot(shot = {}, models = []) {
  const catalog = Array.from(models || []).map(value => String(value || '').trim()).filter(Boolean);
  if (!catalog.length) return '';
  const role = String(shot.role || shot.title || '');
  const beat = String(shot.story_beat || '').toLowerCase();
  const wantsMotion = /人物|服务|动作|体验|舞蹈|行走/.test(role);
  const wantsDetail = /菜品|商品|产品|材质|细节|特写/.test(role) || beat === 'detail';
  const wantsSpace = /门店|门头|客房|酒店|大厅|空间|环境/.test(role) || beat === 'reveal';
  const preferred = wantsMotion
    ? ['kling', 'seedance', 'vidu', 'wan']
    : wantsDetail
      ? ['kling', 'wan', 'seedance', 'hailuo']
      : wantsSpace
        ? ['seedance', 'kling', 'vidu', 'wan']
        : ['seedance', 'kling', 'wan', 'vidu', 'hailuo'];
  for (const family of preferred) {
    const match = catalog.find(model => model.toLowerCase().includes(family));
    if (match) return match;
  }
  return catalog[0];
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
const MOTION_PROMPTS = Object.freeze({
  push_in: '镜头沿主体轴线平稳推近',
  pull_out: '镜头缓慢后拉展示整体',
  pan_left_to_right: '镜头从左向右平稳横移',
  pan_right_to_left: '镜头从右向左平稳横移',
  tilt_up: '镜头稳定向上摇摄',
  tilt_down: '镜头稳定向下摇摄',
  cinematic_push_in: '镜头电影感缓慢推近主体',
  cinematic_pull_out: '镜头电影感平稳拉远展示空间',
  reveal_left_to_right: '镜头从左向右平滑揭示主体',
  reveal_right_to_left: '镜头从右向左平滑揭示主体',
  tilt_reveal_up: '镜头由下向上平滑揭示主体',
  tilt_reveal_down: '镜头由上向下平滑揭示主体'
});

function cleanPromptPart(value, limit) {
  return [...String(value || '').replace(/[。！？；]/g, '').replace(/\s+/g, ' ').trim()]
    .slice(0, limit).join('');
}

/**
 * Tencent Hunyuan accepts at most 200 prompt characters. Preserve the director's
 * explicit motion and visual intent while keeping identity/safety constraints first.
 */
export function buildImageToVideoPrompt({ shot = {}, industry = '', shop = '' } = {}) {
  const role = cleanPromptPart(shot.role || '商家展示镜头', 18);
  const beat = String(shot.story_beat || '').toLowerCase();
  let movement = MOTION_PROMPTS[String(shot.motion || '')] || '';
  if (!movement) {
    if (/客房|房间|大厅|空间|环境/.test(role)) movement = '镜头沿原空间缓慢横移并轻推';
    else if (/门头|招牌文字|店招|外观/.test(role)) movement = '镜头平稳揭示门店后轻推';
    else if (/菜品|产品|商品|细节/.test(role)) movement = '微距缓慢推进突出真实质感';
    else if (beat === 'hook') movement = '平滑建立主体后轻推';
    else movement = '镜头极缓慢稳定推进';
  }
  const identity = '写实商业广告；严格保持原图主体外观、人物、商品、建筑及空间布局不变。';
  const safety = '禁止变形、融化、闪烁、抖动、漂移、瞬移、虚构文字和新增物体。';
  const camera = movement + '；单镜头连续运动，物理自然，主体清晰稳定。';
  let prompt = identity + safety + camera;
  const correction = cleanPromptPart(shot.qualityCorrection, 48);
  if (correction) {
    const correctionPart = '质检修正：' + correction + '。';
    if ([...prompt + correctionPart].length <= 200) prompt += correctionPart;
  }
  const optional = [
    ['内容：', role, 18],
    ['场景：', cleanPromptPart([industry, shop].filter(Boolean).join('·'), 18), 18],
    ['画面：', cleanPromptPart(shot.tip || shot.visual_description || shot.visual_scene || shot.visual, 30), 30],
    ['重点：', cleanPromptPart(shot.narration || shot.caption, 18), 18]
  ];
  for (const [label, value, limit] of optional) {
    if (!value) continue;
    const part = label + [...value].slice(0, limit).join('') + '。';
    if ([...prompt + part].length <= 200) prompt += part;
  }
  return [...prompt].slice(0, 200).join('');
}
