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
 * Pick exactly one high-value still image for a first Wan hero shot.
 * Prefer the director's hook/reveal/detail beats; never replace an uploaded video.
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

  // Prefer different story beats so the generated clips cover different parts
  // of the ad instead of spending every generation on nearly identical shots.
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

export function buildImageToVideoPrompt({ shot = {}, industry = '', shop = '' } = {}) {
  const beat = String(shot.story_beat || '').toLowerCase();
  const role = String(shot.role || '商家展示镜头').slice(0, 80);
  const narration = String(shot.narration || shot.caption || '').trim().slice(0, 160);
  let movement = '镜头平稳缓慢向主体推进，带有真实摄影机的轻微视差和自然运动';
  if (/客房|房间|大厅|空间|环境/.test(role)) movement = '摄影机在原有可见空间内缓慢横移并轻微推进，保持建筑结构和家具位置稳定';
  else if (/门头|招牌文字|店招|外观/.test(role)) movement = '镜头从画面一侧平稳揭示门店主体，再缓慢推进，保持招牌文字形状和可读性';
  else if (/菜品|产品|商品|细节/.test(role)) movement = '镜头进行克制的微距推进，主体保持完整稳定，突出材质、光泽和细节';
  else if (beat === 'hook') movement = '开场镜头快速但平滑地建立主体，随后轻微推进，形成电影预告片式视觉吸引力';
  const context = [String(industry || '').trim(), String(shop || '').trim()].filter(Boolean).join(' · ');
  return [
    '将输入照片转成写实、自然、商业电影质感的短视频镜头。',
    context ? '场景背景：' + context + '。' : '',
    '镜头用途：' + role + '。',
    movement + '。',
    narration ? '表达重点：' + narration + '。' : '',
    '严格保持原照片中的人物、商品、建筑、招牌、品牌标识和空间布局；不新增人物，不改变商品外观，不生成虚构文字或标志。',
    '避免物体融化、形变、闪烁、抖动、镜头瞬移、过度运动和不合理的空间补全。单镜头连续运动，光线自然，细节清晰。'
  ].filter(Boolean).join('');
}
