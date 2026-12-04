/**
 * Safely apply a remote director storyboard to the local merchant timeline.
 * Asset ordering is accepted only when every uploaded asset is referenced once.
 * Partial or malformed plans enrich shot roles/captions but never drop media.
 */
export function applyDirectorStoryboard({
  storyboard,
  fallbackShotPlan = [],
  fallbackAssignments = [],
  visualAnalysis = [],
  assetCount = 0
} = {}) {
  const shotPlan = Array.from(fallbackShotPlan, shot => ({ ...shot }));
  const assignments = Array.from(fallbackAssignments, item => ({ ...item }));
  if (!shotPlan.length) return { shotPlan, orderedAssignments: assignments, applied: false, reordered: false };

  const normalized = (Array.isArray(storyboard) ? storyboard : []).slice(0, shotPlan.length).map((shot, shotIndex) => {
    const assetIndex = Number(shot?.asset_index ?? shot?.assetIndex);
    return {
      shotIndex,
      assetIndex: Number.isInteger(assetIndex) ? assetIndex : -1,
      role: typeof shot?.role === 'string' ? shot.role.trim().slice(0, 80) : '',
      caption: typeof shot?.caption === 'string' ? shot.caption.trim().slice(0, 120) : '',
      narration: typeof shot?.narration === 'string' ? shot.narration.trim().slice(0, 600) : '',
      shot_size: ['wide', 'medium', 'close_up', 'detail'].includes(shot?.shot_size) ? shot.shot_size : null,
      story_beat: ['hook', 'setup', 'reveal', 'detail', 'proof', 'experience', 'atmosphere', 'trust', 'cta'].includes(shot?.story_beat) ? shot.story_beat : null,
      tip: typeof shot?.tip === 'string' ? shot.tip.trim().slice(0, 180) : '',
      motion: ['push_in','pull_out','pan_left_to_right','pan_right_to_left','tilt_up','tilt_down','cinematic_push_in','cinematic_pull_out','reveal_left_to_right','reveal_right_to_left','tilt_reveal_up','tilt_reveal_down'].includes(shot?.motion) ? shot.motion : '',
      transitionOut: shot?.transition_out === 'crossfade' ? 'crossfade' : shot?.transition_out === 'cut' ? 'cut' : null,
      focus: Number.isFinite(Number(shot?.focus_x)) && Number.isFinite(Number(shot?.focus_y)) && Number(shot.focus_x) >= 0 && Number(shot.focus_x) <= 1 && Number(shot.focus_y) >= 0 && Number(shot.focus_y) <= 1 ? { x: Number(shot.focus_x), y: Number(shot.focus_y) } : null,
      durationSeconds: Number.isFinite(Number(shot?.duration_seconds)) && Number(shot.duration_seconds) > 0 ? Math.max(1.5, Math.min(12, Number(shot.duration_seconds))) : null
    };
  });

  const count = Math.max(0, Math.floor(Number(assetCount) || 0));
  const indices = normalized.map(item => item.assetIndex);
  const completeUniqueMapping = count > 0 && normalized.length === count &&
    indices.every(index => Number.isInteger(index) && index >= 0 && index < count) &&
    new Set(indices).size === count;

  // A complete storyboard may reorder media, so its fields belong to the
  // storyboard position. A partial/invalid storyboard cannot reorder files:
  // attach each valid shot to its original asset index instead, never to a
  // different photo merely because it appeared at that array position.
  const appliedDirectorTargets = new Set();
  for (const item of normalized) {
    const targetShotIndex = completeUniqueMapping ? item.shotIndex : item.assetIndex;
    if (!Number.isInteger(targetShotIndex) || targetShotIndex < 0 ||
        targetShotIndex >= shotPlan.length || appliedDirectorTargets.has(targetShotIndex)) continue;
    appliedDirectorTargets.add(targetShotIndex);
    item.targetShotIndex = targetShotIndex;
    const target = shotPlan[targetShotIndex];
    if (item.role) target.role = item.role;
    if (item.caption) {
      target.caption = item.caption;
      // Keep an explicit marker so the timeline can distinguish a director-authored
      // caption from the generic industry fallback caption.
      target.director_caption = item.caption;
    }
    if (item.narration) target.narration = item.narration;
    if (item.shot_size) target.shot_size = item.shot_size;
    if (item.story_beat) target.story_beat = item.story_beat;
    if (item.tip) target.tip = item.tip;
    if (item.motion) target.motion = item.motion;
    if (item.transitionOut) target.transition_out = item.transitionOut;
    if (item.focus) target.focus = item.focus;
    if (item.durationSeconds) target.duration_seconds = item.durationSeconds;
  }

  const visualByAsset = new Map((Array.isArray(visualAnalysis) ? visualAnalysis : []).map(item => [Number(item?.asset_index), item]).filter(([index]) => Number.isInteger(index) && index >= 0));
  const classifyVisualStoryRole = visual => {
    const sceneText = typeof visual?.scene === 'string' ? visual.scene.toLowerCase() : '';
    const text = [visual?.scene, visual?.role, visual?.subject, visual?.description].filter(value => typeof value === 'string').join(' ').toLowerCase();
    if (!text.trim()) return null;
    // Treat the scene label as the strongest signal; role/subject text can contain
    // incidental words such as "entrance" without changing a room-wide scene.
    if (/客房|房间|卧室|酒店房|床铺|窗景|room|bedroom|guest room/.test(sceneText)) return { key: 'environment', score: 1 };
    if (/门头|招牌(?!菜|美食|产品)|店招|门店外观|酒店外观|店铺外景|入口|门脸|storefront|signage|entrance|exterior/.test(sceneText)) return { key: 'establishing', score: 0 };
    if (/客房|房间|卧室|酒店房|床铺|窗景|room|bedroom|guest room/.test(text)) return { key: 'environment', score: 1 };
    if (/门头|招牌(?!菜|美食|产品)|店招|门店外观|酒店外观|店铺外景|入口|门脸|storefront|signage|entrance|exterior/.test(text)) return { key: 'establishing', score: 0 };
    if (/大厅|大堂|环境|全景|空间|客厅|餐厅环境|室内|景观|环境展示|lobby|interior|dining area/.test(text)) return { key: 'environment', score: 1 };
    if (/菜品|美食|商品|产品|床铺|客房|房间|包间|主打|招牌菜|hero|dish|food|product|bedroom|guest room/.test(text)) return { key: 'hero', score: 2 };
    if (/细节|特写|材质|纹理|配料|餐具|卫浴|设施|装饰|detail|close.?up|texture|amenity|bathroom/.test(text)) return { key: 'detail', score: 3 };
    if (/服务|人物|顾客|员工|体验|入住|用餐|互动|service|people|staff|guest experience/.test(text)) return { key: 'experience', score: 4 };
    if (/优惠|活动|地址|电话|预约|到店|购买|下单|欢迎|cta|offer|contact|booking/.test(text)) return { key: 'cta', score: 5 };
    return null;
  };
  const inferSceneMotion = (category, shotIndex) => {
    switch (category?.key) {
      case 'establishing': return shotIndex % 2 ? 'reveal_right_to_left' : 'reveal_left_to_right';
      case 'environment': return shotIndex % 2 ? 'pan_right_to_left' : 'pan_left_to_right';
      case 'hero': return 'cinematic_push_in';
      case 'detail': return shotIndex % 2 ? 'tilt_reveal_up' : 'cinematic_push_in';
      case 'experience': return shotIndex % 2 ? 'pan_left_to_right' : 'pan_right_to_left';
      case 'cta': return 'cinematic_pull_out';
      default: return '';
    }
  };
  let visualAssignments = completeUniqueMapping ? normalized.map(item => ({ fileIndex: item.assetIndex, shotIndex: item.shotIndex })) : assignments;
  let visualOnlyReordered = false;
  if (!normalized.length && count > 2 && visualByAsset.size >= count && assignments.length === count) {
    const candidates = assignments.map(assignment => {
      const visual = visualByAsset.get(Number(assignment.fileIndex));
      const confidence = visual?.confidence === null || visual?.confidence === undefined || visual?.confidence === '' ? null : Number(visual.confidence);
      return { ...assignment, category: classifyVisualStoryRole(visual), confidence };
    });
    const reliable = candidates.every(item => item.category && Number.isFinite(item.confidence) && item.confidence >= 0.65);
    const distinctStoryBeats = new Set(candidates.map(item => item.category?.key)).size >= 2;
    if (reliable && distinctStoryBeats) {
      const sorted = [...candidates].sort((a, b) => a.category.score - b.category.score || a.shotIndex - b.shotIndex);
      visualOnlyReordered = sorted.some((item, index) => item.fileIndex !== candidates[index].fileIndex);
      if (visualOnlyReordered) visualAssignments = sorted.map((item, shotIndex) => ({ fileIndex: item.fileIndex, shotIndex }));
    }
  }
  const directorRoleShots = new Set(normalized.filter(item => item.role && Number.isInteger(item.targetShotIndex)).map(item => item.targetShotIndex));
  const directorFocusShots = new Set(normalized.filter(item => item.focus && Number.isInteger(item.targetShotIndex)).map(item => item.targetShotIndex));
  const directorMotionShots = new Set(normalized.filter(item => item.motion && Number.isInteger(item.targetShotIndex)).map(item => item.targetShotIndex));
  const supportedMotions = new Set(['push_in','pull_out','pan_left_to_right','pan_right_to_left','tilt_up','tilt_down','cinematic_push_in','cinematic_pull_out','reveal_left_to_right','reveal_right_to_left','tilt_reveal_up','tilt_reveal_down']);
  const inferMotion = hint => {
    const value = String(hint || '').trim();
    if (supportedMotions.has(value)) return value;
    if (/左.*右|从左向右|左到右/.test(value)) return 'reveal_left_to_right';
    if (/右.*左|从右向左|右到左/.test(value)) return 'reveal_right_to_left';
    if (/向上|上摇|上移/.test(value)) return 'tilt_reveal_up';
    if (/向下|下摇|下移/.test(value)) return 'tilt_reveal_down';
    if (/拉远|后退|全景/.test(value)) return 'cinematic_pull_out';
    if (/推进|推近|特写/.test(value)) return 'cinematic_push_in';
    return '';
  };
  visualAssignments.forEach(assignment => {
    const fileIndex = Number(assignment?.fileIndex);
    const shotIndex = Number(assignment?.shotIndex);
    const visual = visualByAsset.get(fileIndex);
    const shot = shotPlan[shotIndex];
    if (!visual || !shot) return;
    const role = typeof visual.role === 'string' ? visual.role.trim().slice(0, 80) : '';
    shot.visual_scene = typeof visual.scene === 'string' ? visual.scene.trim().slice(0, 80) : '';
    shot.visual_subject = typeof visual.subject === 'string' ? visual.subject.trim().slice(0, 120) : '';
    shot.visual_description = typeof visual.description === 'string' ? visual.description.trim().slice(0, 300) : '';
    shot.visual_ocr_text = typeof visual.ocr_text === 'string' ? visual.ocr_text.trim().slice(0, 500) : '';
    const hasConfidence = visual.confidence !== null && visual.confidence !== undefined && visual.confidence !== '';
    const confidence = hasConfidence && Number.isFinite(Number(visual.confidence))
      ? Math.max(0, Math.min(1, Number(visual.confidence)))
      : null;
    shot.visual_confidence = confidence;
    // Keep low-confidence observations visible for review, but do not let them
    // override the editor's fallback role, focus point, or camera movement.
    const visualDirectionTrusted = confidence === null || confidence >= 0.55;
    if (visualDirectionTrusted && !directorRoleShots.has(shotIndex) && role) shot.role = role;
    if (visualDirectionTrusted && !directorFocusShots.has(shotIndex) && Number.isFinite(Number(visual.focus_x)) && Number.isFinite(Number(visual.focus_y))) shot.focus = { x: Math.max(0, Math.min(1, Number(visual.focus_x))), y: Math.max(0, Math.min(1, Number(visual.focus_y))) };
    const visualCategory = classifyVisualStoryRole(visual);
    const hintedMotion = visualDirectionTrusted ? inferMotion(visual.motion_hint) : '';
    const inferredMotion = hintedMotion || (visualDirectionTrusted ? inferSceneMotion(visualCategory, shotIndex) : '');
    if (!directorMotionShots.has(shotIndex) && inferredMotion) shot.motion = inferredMotion;
  });
  if (!normalized.length) {
    return { shotPlan, orderedAssignments: visualAssignments, applied: false, reordered: visualOnlyReordered };
  }
  if (!completeUniqueMapping) {
    return { shotPlan, orderedAssignments: assignments, applied: true, reordered: false };
  }

  return {
    shotPlan,
    orderedAssignments: normalized.map(item => ({
      fileIndex: item.assetIndex,
      shotIndex: item.shotIndex
    })),
    applied: true,
    reordered: true
  };
}
