/**
 * SN merchant production intelligence.
 *
 * Capability patterns distilled from OpenMontage (staged production),
 * Rea Video (reference-shot analysis), OpenMotion (motion/timeline grammar),
 * Hypit (creative variants), and Video Director (post-render quality gates).
 *
 * This module deliberately reuses SN's existing director/provider/editor APIs.
 * It makes no network requests and never turns deterministic photo motion into
 * a claim of AI-generated 3D or image-to-video footage.
 */

const SUPPORTED_MOTIONS = new Set([
  'push_in', 'pull_out', 'pan_left_to_right', 'pan_right_to_left',
  'tilt_up', 'tilt_down', 'cinematic_push_in', 'cinematic_pull_out',
  'reveal_left_to_right', 'reveal_right_to_left',
  'tilt_reveal_up', 'tilt_reveal_down'
]);

const clean = (value, max = 180) => String(value || '').trim().slice(0, max);

/**
 * Add an execution-oriented production contract to the existing Tencent-cloud
 * director prompt. It is prompt text only: no new model, endpoint, or key.
 */
export function buildMerchantProductionContract({
  industry = '其他门店',
  duration = 30,
  ratio = '9:16',
  assetCount = 0,
  visualAnalysis = [],
  referenceNotes = ''
} = {}) {
  const seconds = [30, 45, 60].includes(Number(duration)) ? Number(duration) : 30;
  const format = ['9:16', '16:9', '1:1'].includes(ratio) ? ratio : '9:16';
  const count = Math.max(0, Math.min(10, Math.floor(Number(assetCount) || 0)));
  const observations = Array.from(visualAnalysis || []).slice(0, 10).map((item, index) => {
    const scene = clean(item?.scene, 40);
    const subject = clean(item?.subject || item?.role, 50);
    const confidence = Number(item?.confidence);
    if (!scene && !subject) return '';
    return (index + 1) + '号素材：' + [scene, subject].filter(Boolean).join(' / ') +
      (Number.isFinite(confidence) ? '（识别置信度 ' + Math.round(Math.max(0, Math.min(1, confidence)) * 100) + '%）' : '');
  }).filter(Boolean);
  const reference = clean(referenceNotes, 1600);
  return [
    '【SN分阶段制作执行契约】',
    '目标行业：' + clean(industry, 40) + '；画幅：' + format + '；时长：' + seconds + '秒；素材数：' + count + '。',
    '阶段A｜素材理解：逐项依据 visual_analysis 判断素材主体、场景和可信度；低置信度只作参考，不得覆盖原始事实。素材索引必须对应真实上传顺序。',
    '阶段B｜创意决策：内部比较“产品/场景直接展示、顾客需求切入、细节/反差揭示”三种开场方向，选择最适合该商家真实卖点的一种；不要额外虚构价格、销量、评价、资质或效果。',
    '阶段C｜导演分镜：形成“钩子→建立场景→核心卖点→细节证据/体验→行动引导”的完整叙事。每个素材最多且必须使用一次；asset_index 必须是 0 到 ' + Math.max(0, count - 1) + ' 的唯一排列。',
    '阶段D｜镜头与时间线：每镜头输出可执行的景别、受支持的 motion、焦点、字幕、旁白和时长。相邻镜头应有景别/视角/节奏变化；不得把 2D 照片运镜描述成真实 3D 摄影或 AI 图生视频。',
    '阶段E｜声音与合成：旁白、背景音乐、字幕与镜头节奏对应；旁白清晰优先，音乐不能盖过人声；输出时长必须等于目标时长。',
    '阶段F｜交付前自检：检查素材映射无重复/遗漏、镜头顺序合理、字幕可读、旁白与镜头对应、CTA真实、镜头运动受支持；发现问题先修正方案，不要伪报生成成功。',
    '参考视频只学习镜头节奏、构图、景别、运动和字幕节奏，不复制参考视频的画面、声音、水印、品牌或受版权保护的表达。',
    observations.length ? '【素材视觉观察】\n' + observations.join('\n') : '',
    reference ? '【参考片分析摘要】\n' + reference : ''
  ].filter(Boolean).join('\n');
}

/**
 * Deterministic quality gate for the director plan before it reaches the
 * existing timeline. Warnings are advisory; only unsafe asset mappings block.
 */
export function auditMerchantDirectorPlan({
  shotPlan = [],
  orderedAssignments = [],
  assetCount = 0,
  targetSeconds = 0
} = {}) {
  const shots = Array.from(shotPlan || []);
  const assignments = Array.from(orderedAssignments || []);
  const count = Math.max(0, Math.floor(Number(assetCount) || 0));
  const blockingErrors = [];
  const warnings = [];
  const repairHints = [];
  const isPermutation = key => assignments.length === count &&
    assignments.every(item => Number.isInteger(Number(item?.[key])) &&
      Number(item[key]) >= 0 && Number(item[key]) < count) &&
    new Set(assignments.map(item => Number(item[key]))).size === count;

  if (count > 0 && (!isPermutation('fileIndex') || !isPermutation('shotIndex'))) {
    blockingErrors.push('素材映射不是完整且唯一的排列，不能安全重排素材。');
    repairHints.push('恢复原始素材顺序，并为每张素材重新建立唯一镜头映射。');
  }
  if (!shots.length) {
    blockingErrors.push('导演没有返回可用镜头。');
    repairHints.push('使用 SN 本地行业镜头模板生成安全备用分镜。');
  }
  if (count > 0 && shots.length !== count) {
    warnings.push('镜头数与素材数不一致，需确认是否有素材遗漏或重复使用。');
    repairHints.push('逐一核对素材索引，确保每张商家素材只使用一次。');
  }

  const firstBeat = String(shots[0]?.story_beat || '').toLowerCase();
  if (shots.length >= 3 && firstBeat && firstBeat !== 'hook') {
    warnings.push('第一个镜头没有明确标记为开场钩子。');
    repairHints.push('把最有吸引力且真实的门头/产品素材放在第一个镜头。');
  }
  const lastBeat = String(shots[shots.length - 1]?.story_beat || '').toLowerCase();
  if (shots.length >= 3 && lastBeat && lastBeat !== 'cta') {
    warnings.push('最后一个镜头没有明确标记为行动引导。');
    repairHints.push('结尾增加真实的到店、咨询、预约或了解引导。');
  }

  const sizes = new Set(shots.map(shot => shot?.shot_size).filter(Boolean));
  if (shots.length >= 4 && sizes.size < 2) {
    warnings.push('镜头景别变化不足。');
    repairHints.push('在远景、中景、近景和细节特写之间建立变化。');
  }
  const motions = shots.map(shot => clean(shot?.motion, 50)).filter(Boolean);
  const unsupported = motions.filter(motion => !SUPPORTED_MOTIONS.has(motion));
  if (unsupported.length) {
    warnings.push('导演方案包含当前渲染器不支持的运镜指令。');
    repairHints.push('将运镜替换为 SN 当前支持的镜头运动类型。');
  }
  if (shots.length >= 4 && new Set(motions).size < 2) {
    warnings.push('镜头运动变化不足，可能出现全片统一推拉。');
    repairHints.push('根据门头、空间、产品细节选择不同的揭示、横移、推近或拉远。');
  }
  for (let i = 1; i < motions.length; i++) {
    if (motions[i] && motions[i] === motions[i - 1] && motions[i] === motions[i - 2]) {
      warnings.push('连续多个镜头使用相同运镜。');
      repairHints.push('打散连续重复的镜头运动，避免模板化观感。');
      break;
    }
  }

  const captions = shots.map(shot => clean(shot?.caption, 120)).filter(Boolean);
  if (captions.length >= 3 && new Set(captions).size < captions.length) {
    warnings.push('存在重复字幕，信息表达可能重复。');
    repairHints.push('每个镜头只表达一个不同卖点或信息。');
  }
  const requested = Number(targetSeconds);
  const durations = shots.map(shot => Number(shot?.duration_seconds ?? shot?.seconds));
  if (Number.isFinite(requested) && requested > 0 &&
      durations.length === shots.length && durations.every(value => Number.isFinite(value) && value > 0)) {
    const total = durations.reduce((sum, value) => sum + value, 0);
    if (Math.abs(total - requested) > 0.75) {
      warnings.push('导演分镜时长合计与目标时长不一致，需由时间线统一归一化。');
      repairHints.push('按目标总时长重新分配镜头时长，保证总和准确。');
    }
  }

  return {
    passed: blockingErrors.length === 0,
    blockingErrors,
    warnings: [...new Set(warnings)],
    repairHints: [...new Set(repairHints)],
    checkedShotCount: shots.length,
    checkedAssetCount: count
  };
}
