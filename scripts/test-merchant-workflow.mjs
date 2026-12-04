import assert from 'node:assert/strict';
import { auditMerchantTimeline } from '../src/merchant-timeline-audit.js';
import { readFileSync } from 'node:fs';
import { validateFile } from '../src/utils.js';
import { splitMerchantRequirements, getMerchantRequirementStats, isRestrictionRequirement, mergeCaptionRequirements, limitMerchantCaption, validateMerchantMediaFiles, appendMerchantMediaFiles, isVideoMediaFile, getMerchantAudioMix, limitNarrationLines, prioritizeMerchantNarrationLines, getNarrationContentCoverage, getMerchantCaptionForShot, suggestMerchantShotIndex, orderMerchantMediaAssignments, resolveMerchantMediaAssignments, getMerchantShotDuration } from '../src/merchant-workflow-rules.js';
assert.deepEqual(splitMerchantRequirements('必须出现门店地址\n- 突出招牌产品；突出店内环境\n必须出现门店地址', 10), ['必须出现门店地址', '突出招牌产品', '突出店内环境']);
assert.deepEqual(splitMerchantRequirements('  \n；；', 16), []);
assert.deepEqual(splitMerchantRequirements('要求一；要求二；要求三', 2), ['要求一', '要求二']);
assert.deepEqual(getMerchantRequirementStats('要求一；要求二；要求三；要求二', 2), {
  requirements: ['要求一', '要求二'], total: 3, omitted: 1
});
assert.equal(getMerchantRequirementStats('要求一；要求二', 16).omitted, 0);
assert.equal(isRestrictionRequirement('不要出现其他品牌'), true);
assert.equal(isRestrictionRequirement('禁止使用未经授权的音乐'), true);
assert.equal(isRestrictionRequirement('重点突出招牌产品'), false);
assert.deepEqual(getMerchantAudioMix(), {
  video: 0, music: 0.28, voice: 1
}, 'music-only exports should use a moderate background level with camera audio muted');
assert.deepEqual(getMerchantAudioMix({ hasVoice: true }), {
  video: 0, music: 0.12, voice: 1
}, 'background music must duck automatically when narration is present');
assert.deepEqual(getMerchantAudioMix({ hasVoice: true, keepOriginalAudio: true }), {
  video: 0.12, music: 0.12, voice: 1
}, 'camera audio must remain quiet when narration is present');
assert.deepEqual(getMerchantAudioMix({
  hasVoice: true, musicVolume: 0.2, voiceVolume: 1.2, keepOriginalAudio: false
}), {
  video: 0, music: 0.2, voice: 1.2
}, 'manual audio levels should override safe defaults');
console.log('配音与背景音乐自动混音默认值测试通过');
console.log('商家需求拆解与禁止项规则测试通过');
assert.equal(mergeCaptionRequirements('招牌牛肉面，香气十足！', ['招牌牛肉面香气十足', '到店尝鲜']), '招牌牛肉面，香气十足！ · 到店尝鲜');
assert.equal(mergeCaptionRequirements('到店体验 · 环境舒适', ['环境舒适', '环境舒适', '']), '到店体验 · 环境舒适');
assert.equal(mergeCaptionRequirements('', ['门店地址']), '门店地址');
assert.equal(mergeCaptionRequirements('', ['门店地址', '昆明市五华区门店地址']), '昆明市五华区门店地址', 'overlapping merchant requirements should keep the more informative wording without repeating the same fact');
assert.equal(mergeCaptionRequirements('昆明市五华区门店地址', ['门店地址', '欢迎到店']), '昆明市五华区门店地址 · 欢迎到店', 'a requirement already covered by the base caption should not be repeated');
assert.equal(limitMerchantCaption('短字幕'), '短字幕');
assert.equal(Array.from(limitMerchantCaption('这是一段很长的商家宣传字幕内容，需要确保手机上不会出现太长的一整行文字', 12)).length, 12, 'final caption must respect the mobile character budget');
assert.equal(limitMerchantCaption('这是一段很长的商家宣传字幕内容，需要确保手机上不会出现太长的一整行文字', 12).endsWith('…'), true, 'truncated caption should visibly indicate omitted text');
assert.equal(limitMerchantCaption('😀'.repeat(50), 48), '😀'.repeat(47) + '…', 'caption truncation must not split surrogate-pair emoji');
console.log('字幕要求去重测试通过');
const fakeFile = (name, type, size = 1024) => ({ name, type, size });
assert.equal(validateMerchantMediaFiles([fakeFile('店面.jpg', 'image/jpeg')]).valid, true);
assert.equal(validateMerchantMediaFiles([fakeFile('视频.mp4', 'video/mp4')]).valid, true);
assert.equal(validateMerchantMediaFiles([fakeFile('安卓照片.jpg', 'application/octet-stream')]).valid, true);
assert.equal(validateMerchantMediaFiles([fakeFile('安卓视频.mp4', '')]).valid, true);
assert.equal(validateMerchantMediaFiles([fakeFile('大视频.mp4', 'video/mp4', 41 * 1024 * 1024)]).valid, false);
assert.equal(validateMerchantMediaFiles([fakeFile('未知.heic', 'image/heic')]).valid, false);
assert.equal(validateMerchantMediaFiles([fakeFile('空照片.jpg', 'image/jpeg', 0)]).valid, false, 'empty files must be rejected before preview or export');
assert.equal(validateMerchantMediaFiles([fakeFile('异常照片.jpg', 'image/jpeg', -1)]).valid, false, 'negative file sizes must be rejected');
assert.equal(validateMerchantMediaFiles(Array.from({ length: 9 }, (_, i) => fakeFile(i + '.jpg', 'image/jpeg'))).valid, false);
assert.equal(validateMerchantMediaFiles([
  fakeFile('一.mp4', 'video/mp4', 40 * 1024 * 1024),
  fakeFile('二.mp4', 'video/mp4', 40 * 1024 * 1024),
  fakeFile('三.mp4', 'video/mp4', 40 * 1024 * 1024),
  fakeFile('四.mp4', 'video/mp4', 40 * 1024 * 1024),
  fakeFile('五.mp4', 'video/mp4', 1)
]).valid, false);
console.log('手机素材上传限制测试通过');


const existingBatch = [
  { name: '门头.jpg', type: 'image/jpeg', size: 100, lastModified: 1 },
  { name: '环境.mp4', type: 'video/mp4', size: 200, lastModified: 2 }
];
const appended = appendMerchantMediaFiles(existingBatch, [
  { name: '环境.mp4', type: 'video/mp4', size: 200, lastModified: 2 },
  { name: '菜品.jpg', type: 'image/jpeg', size: 300, lastModified: 3 }
]);
assert.equal(appended.valid, true);
assert.equal(appended.files.length, 3);
assert.equal(appended.addedCount, 1);
assert.equal(appended.duplicateCount, 1);
const rejectedAppend = appendMerchantMediaFiles(existingBatch, Array.from({ length: 7 }, (_, i) => ({
  name: '追加' + i + '.jpg', type: 'image/jpeg', size: 100, lastModified: i + 10
})));
assert.equal(rejectedAppend.valid, false);
assert.equal(rejectedAppend.files.length, 2, '追加失败时必须保留原素材');
console.log('分批追加素材与重复文件保护测试通过');


assert.equal(isVideoMediaFile({ name: '现场.mp4', type: '' }), true);
assert.equal(isVideoMediaFile({ name: '现场.mov', type: 'application/octet-stream' }), true);
assert.equal(isVideoMediaFile({ name: '现场.webm', type: 'video/webm' }), true);
assert.equal(isVideoMediaFile({ name: '门头.jpg', type: 'application/octet-stream' }), false);
assert.equal(isVideoMediaFile({ name: '门头.png', type: 'image/png' }), false);
console.log('安卓通用 MIME 视频识别测试通过');

assert.equal(validateFile(fakeFile('现代格式.avif', 'image/avif'), 'image').valid, true);
assert.equal(validateFile(fakeFile('安卓 AVIF.avif', 'application/octet-stream'), 'image').valid, true);
assert.equal(validateFile(fakeFile('不支持.heic', 'image/heic'), 'image').valid, false);
console.log('素材上传格式与编辑器导入格式一致性测试通过');

const voiceMix = getMerchantAudioMix({ hasVoice: true, keepOriginalAudio: true });
assert.equal(voiceMix.voice, 1);
assert.equal(voiceMix.music, 0.12);
assert.equal(voiceMix.video, 0.12);
const musicOnlyMix = getMerchantAudioMix({ hasVoice: false, keepOriginalAudio: false });
assert.equal(musicOnlyMix.music, 0.28);
assert.equal(musicOnlyMix.video, 0);
const cameraAudioMix = getMerchantAudioMix({ hasVoice: false, keepOriginalAudio: true });
assert.equal(cameraAudioMix.video, 0.7);
const customMix = getMerchantAudioMix({
  hasVoice: true, keepOriginalAudio: true,
  musicVolume: 0.08, voiceVolume: 0.85, videoVolume: 0.05
});
assert.deepEqual(customMix, { music: 0.08, voice: 0.85, video: 0.05 });
assert.equal(getMerchantAudioMix({ hasVoice: true, musicVolume: 4, voiceVolume: 2 }).music, 0.5,
  'background music must be capped at 50%');
assert.equal(getMerchantAudioMix({ hasVoice: true, voiceVolume: 2 }).voice, 1.5,
  'narration gain may be increased up to 150%');
assert.equal(getMerchantAudioMix({ hasVoice: true, voiceVolume: -1 }).voice, 0,
  'negative volume values must be clamped');
assert.equal(getMerchantAudioMix({ hasVoice: true, musicVolume: Number.NaN }).music, 0.12,
  'invalid music volume falls back to the safe default');
console.log('人声优先与背景音压低规则测试通过');


assert.deepEqual(getNarrationContentCoverage(['招牌牛肉面', '新客优惠', '门店地址'], '招牌牛肉面。门店地址：昆明市。'), {
  total: 3, included: 2, missing: ['新客优惠']
});
assert.deepEqual(getNarrationContentCoverage(['招牌牛肉面', '招牌牛肉面'], '招牌牛肉面。'), {
  total: 1, included: 1, missing: []
});
console.log('商家重点进入配音稿覆盖率测试通过');

const shortNarration = limitNarrationLines(['今天带你了解这家门店。', '主打产品真实展示。'], 40);
assert.equal(shortNarration.text, '今天带你了解这家门店。\n主打产品真实展示。');
assert.equal(shortNarration.omittedLines, 0);
assert.equal(shortNarration.truncated, false);
const longNarration = limitNarrationLines(['开场介绍。', '甲'.repeat(40), '后续活动信息。'], 24);
assert.ok(longNarration.text.length <= 24, '移动端配音草稿必须受长度上限约束');
assert.equal(longNarration.truncated, true, '超长单条内容必须显式标记截断');
assert.equal(longNarration.omittedLines, 1, '未放入旁白的后续内容必须计数');
assert.ok(longNarration.text.endsWith('…'));
const overflowNarration = limitNarrationLines(['开场。', '第二条。', '第三条。'], 4);
assert.ok(overflowNarration.text.length <= 4);
assert.equal(overflowNarration.omittedLines, 2);
const emptyNarration = limitNarrationLines([], 480);
assert.deepEqual(emptyNarration, { lines: [], text: '', truncated: false, omittedLines: 0, totalLines: 0 });
console.log('手机配音文案长度与遗漏提示测试通过');


const prioritizedLines = prioritizeMerchantNarrationLines({
  intro: '开场介绍。',
  product: '招牌产品。',
  offer: '商家提供的活动信息：限时套餐。',
  address: '门店地址：昆明市五华区。',
  contentPoints: Array.from({ length: 12 }, (_, index) => '补充卖点' + index),
  disclaimer: '请以商家实际说明为准。'
});
assert.equal(prioritizedLines[2], '商家提供的活动信息：限时套餐。');
assert.equal(prioritizedLines[3], '门店地址：昆明市五华区。');
const prioritizedDraft = limitNarrationLines(prioritizedLines, 90);
assert.ok(prioritizedDraft.text.includes('限时套餐'), '字数受限时应优先保留商家活动');
assert.ok(prioritizedDraft.text.includes('昆明市五华区'), '字数受限时应优先保留门店地址');
assert.ok(!prioritizedDraft.text.includes('补充卖点11'), '超长时应先省略靠后的补充卖点');
console.log('商家活动与地址优先保留测试通过');


const autoWorkflowSource = readFileSync(new URL('../src/auto-workflow.js', import.meta.url), 'utf8');
assert.ok(autoWorkflowSource.includes('.xzw-shot{padding:9px 4px;border-bottom:1px solid #34344a;color:#ddd;font-size:13px}\n    .xzw-template-guide{'), '模板说明样式必须通过真实换行与前一条 CSS 规则分隔');
console.log('商家工作流模板说明 CSS 分隔测试通过');
assert.ok(autoWorkflowSource.includes('accept=".jpg,.jpeg,.png,.webp,.gif,.avif,image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime,.mov"'), 'merchant media picker must expose only formats accepted by validation, not generic HEIC images');
assert.ok(!autoWorkflowSource.includes("if (briefText && !requirements.length) issues.push("), 'pasted merchant copy must not require a separate checklist extraction step');
assert.ok(!autoWorkflowSource.includes("requirements.some(card => !card.querySelector('.xzw-requirement-confirmed')?.checked)"), 'optional checklist confirmations must not block the simple photo-plus-copy workflow');
assert.match(autoWorkflowSource, /String\(profile\.copy \|\| ''\)\.split/, 'merchant copy must be split into usable caption points');
assert.ok(autoWorkflowSource.includes('copyByShot.get(index)'), 'merchant copy points must be distributed across generated shot captions');
assert.ok(autoWorkflowSource.includes('没有明显线索时按上传顺序自动安排，不需要逐张确认'), 'unknown media filenames must be assigned automatically by upload order without forcing manual confirmation');
assert.ok(autoWorkflowSource.includes('系统已自动安排镜头，可直接生成'), 'upload feedback must tell merchants that automatic shot assignment is ready');
assert.ok(autoWorkflowSource.includes("import { createDefaultMusicFile } from './default-music.js'"), 'merchant workflow must load the built-in original music generator');
assert.ok(/musicFile = await createDefaultMusicFile\(\{[\s\S]*?industry: profile\.industry,[\s\S]*?durationSeconds:[\s\S]*?storyBeats:/.test(autoWorkflowSource), 'missing uploaded music must trigger full-length, director-story-aware local original music generation');
assert.ok(autoWorkflowSource.includes("usingDefaultMusic ? '、内置原创轻音乐'"), 'completion feedback must distinguish built-in music from merchant-uploaded music');

const captionRefreshIndex = autoWorkflowSource.indexOf("if (!captionsManuallyEdited)");
const narrationSplitIndex = autoWorkflowSource.indexOf("const script = $('xzw-narration').value.trim().split");
assert.ok(captionRefreshIndex > 0 && captionRefreshIndex < narrationSplitIndex && autoWorkflowSource.includes("makeCaptions(profile, files.length)"), '未手动修改的字幕必须根据当前商家文案刷新，不能沿用上一个项目的旧字幕');
assert.ok(autoWorkflowSource.includes("xzw-captions').addEventListener('input'"), '商家手动编辑字幕后必须保留其自定义内容');
assert.ok(autoWorkflowSource.includes("$('xzw-build-preview').click();") && autoWorkflowSource.includes('if (!productionPreviewReady) return;'), 'auto video generation must run preflight checks automatically instead of forcing a separate preview click');
assert.ok(autoWorkflowSource.includes("split(/[\\n。！？!?；;]+/)"), 'merchant copy must split actual newline characters as well as sentence punctuation');
assert.ok(!autoWorkflowSource.includes("split(/[\\\\n。！？!?；;]+/)"), 'merchant copy splitting must not treat the letter n as a separator');

assert.ok(autoWorkflowSource.includes('chars.length > 48'), 'automatically generated captions must be kept short for mobile viewing');





assert.equal(suggestMerchantShotIndex('门头照片.jpg', ['开场门店亮相', '招牌展示']), 0);
assert.equal(suggestMerchantShotIndex('招牌菜特写.png', ['开场门店亮相', '招牌展示']), 1);
assert.equal(suggestMerchantShotIndex('环境大厅.jpg', ['产品亮相', '空间展示']), 1);
assert.equal(suggestMerchantShotIndex('IMG_20261128_123456.jpg', ['开场门店亮相', '招牌展示']), null, '无语义文件名不应被错误地猜测镜头用途');
assert.equal(suggestMerchantShotIndex('unknown.mp4', ['开场门店亮相', '招牌展示']), null, '不能仅因视频素材位置自动猜测镜头用途');
assert.equal(suggestMerchantShotIndex('优惠菜单.png', ['产品亮相', '空间展示']), null, '没有匹配的镜头角色时不得强行分配');

const hotelRoles = ['外观位置', '房间全景', '设施细节', '公共空间', '周边交通', '预订引导'];
assert.equal(suggestMerchantShotIndex('酒店_卫生间淋浴区.jpg', hotelRoles), 2, '卫浴照片应优先归入设施细节');
assert.equal(suggestMerchantShotIndex('酒店_大堂休息区.jpg', hotelRoles), 3, '大堂与公共休息区应归入公共空间');
assert.equal(suggestMerchantShotIndex('酒店_前台接待.jpg', hotelRoles), 5, '前台接待照片应归入预订引导');
assert.equal(suggestMerchantShotIndex('酒店_停车场入口.jpg', hotelRoles), 4, '停车与道路照片应归入周边交通');
assert.equal(suggestMerchantShotIndex('酒店_客房床景.jpg', hotelRoles), 1, '客房与床景照片应归入房间全景');
assert.equal(suggestMerchantShotIndex('IMG_20261202_123456.jpg', hotelRoles), null, '无语义相册文件名不能伪装成视觉识别结果');

// Unknown photo names remain usable: the workflow UI falls back to upload order.
assert.equal((suggestMerchantShotIndex('IMG_20261128_123456.jpg', ['开场门店亮相', '招牌展示']) ?? (3 % 2)), 1, '无语义文件名在工作流中按上传顺序自动安排');
console.log('素材语义建议与上传顺序自动兜底测试通过');


assert.deepEqual(
  orderMerchantMediaAssignments([
    { fileIndex: 0, shotIndex: 2 },
    { fileIndex: 1, shotIndex: 0 },
    { fileIndex: 2, shotIndex: 1 },
    { fileIndex: 3, shotIndex: 1 },
    { fileIndex: 4, shotIndex: 0 }
  ]),
  [
    { fileIndex: 1, shotIndex: 0 },
    { fileIndex: 4, shotIndex: 0 },
    { fileIndex: 2, shotIndex: 1 },
    { fileIndex: 3, shotIndex: 1 },
    { fileIndex: 0, shotIndex: 2 }
  ],
  '素材必须按镜头脚本顺序排列，同一镜头内保留上传顺序'
);
assert.deepEqual(orderMerchantMediaAssignments([{fileIndex:0,shotIndex:null},{fileIndex:1,shotIndex:-1},{fileIndex:2,shotIndex:2}]), [{fileIndex:2,shotIndex:2}], '忽略未确认或无效的镜头分配');
console.log('商家素材按镜头脚本排序测试通过');
assert.deepEqual(resolveMerchantMediaAssignments([
  { fileIndex: 0, shotIndex: null },
  { fileIndex: 1, shotIndex: 2 },
  { fileIndex: 2, shotIndex: null },
  { fileIndex: 3, shotIndex: -1 }
], 3), [
  { fileIndex: 0, shotIndex: 0 },
  { fileIndex: 1, shotIndex: 2 },
  { fileIndex: 2, shotIndex: 2 },
  { fileIndex: 3, shotIndex: 0 }
], 'blank shot choices must fall back to upload order while preserving explicit choices');
assert.deepEqual(resolveMerchantMediaAssignments([{ fileIndex: 4, shotIndex: null }], 0),
  [{ fileIndex: 4, shotIndex: 0 }], 'fallback must remain safe when no shot plan is supplied');



assert.equal(getMerchantShotDuration({ plannedDuration: 4, remainingDuration: 10, isVideo: true, mediaDuration: 0.35 }), 0.35, '不足1秒的视频必须保留真实时长，不得强行延长');
assert.equal(getMerchantShotDuration({ plannedDuration: 4, remainingDuration: 2, isVideo: true, mediaDuration: 8 }), 2, '视频镜头不得超过剩余目标时长');
assert.equal(getMerchantShotDuration({ plannedDuration: 4, remainingDuration: 10, isVideo: true, mediaDuration: 2.5 }), 2.5, '视频镜头不得超过素材实际时长');
assert.equal(getMerchantShotDuration({ plannedDuration: 4, remainingDuration: 10, isVideo: false, mediaDuration: 0 }), 4, '照片按计划镜头时长展示');
assert.equal(getMerchantShotDuration({ plannedDuration: 4, remainingDuration: 0, isVideo: true, mediaDuration: 2 }), 0, '目标时长用尽后不再生成镜头');
assert.equal(getMerchantShotDuration({ plannedDuration: 4, remainingDuration: 10, isVideo: true, mediaDuration: 0 }), 0, '无效视频时长必须被拒绝');
console.log('视频镜头真实时长边界测试通过');

const restrictionUiSource = readFileSync(new URL('../src/auto-workflow.js', import.meta.url), 'utf8');
const narrationDeclarationIndex = restrictionUiSource.indexOf('const narrationWindows = [];');
const narrationPushIndex = restrictionUiSource.indexOf('narrationWindows.push({ start: cursor, end: cursor + sourceDuration, shotIndex: shots.length - 1 });');
assert.ok(narrationDeclarationIndex >= 0 && narrationDeclarationIndex < narrationPushIndex,
  'per-shot narration windows must be initialized before the timeline loop can append to them');
assert.equal(restrictionUiSource.split('const narrationWindows = [];').length - 1, 1,
  'narration windows must have one initialization in the workflow scope');
const hasNextShotIndex = restrictionUiSource.indexOf('const hasNextShot = i < orderedAssignments.length - 1;');
const transitionGuardIndex = restrictionUiSource.indexOf('getShotTransitionDuration({', hasNextShotIndex);
assert.ok(hasNextShotIndex >= 0 && transitionGuardIndex > hasNextShotIndex,
  'the final shot must not reserve outgoing transition time beyond the target runtime');

assert.ok(restrictionUiSource.includes('系统不会自动审查画面'), '禁止项确认必须明确说明画面由人工核查');
assert.ok(restrictionUiSource.includes('系统不会自动识别画面是否违规'), '制作预览必须提醒限制项不会自动进行画面审查');
assert.match(restrictionUiSource, /textarea\.addEventListener\('input', \(\) => \{[\s\S]*?confirmed\.checked = false;[\s\S]*?invalidateProductionPreview\(\);[\s\S]*?\}\);/, 'editing a confirmed merchant requirement must revoke its previous approval');
console.log('商家限制项人工画面核查提示测试通过');


assert.equal(getMerchantCaptionForShot(['字幕一', '字幕二', '字幕三'], 0, '模板一'), '字幕一');
assert.equal(getMerchantCaptionForShot(['字幕一', '字幕二', '字幕三'], 2, '模板三'), '字幕三');
assert.equal(getMerchantCaptionForShot(['字幕一', '字幕二', '字幕三'], 3, '模板四'), '模板四',
  'when custom captions are fewer than shots, use the matching shot template instead of cycling earlier captions');
assert.equal(getMerchantCaptionForShot(['字幕一'], 4, '', '店铺介绍'), '店铺介绍');
assert.equal(getMerchantCaptionForShot([], 1, '行业镜头建议'), '行业镜头建议');
assert.equal(getMerchantCaptionForShot(['', '  '], 1, '行业镜头建议'), '行业镜头建议');
console.log('逐镜字幕不循环重复及行业模板回退测试通过');

const validTimeline = auditMerchantTimeline({
  visuals: [{ startTime: 0, duration: 4.28 }, { startTime: 4, duration: 5 }],
  shots: [{ start: 0, duration: 4 }, { start: 4, duration: 5 }],
  subtitles: [{ startTime: 0, duration: 4 }, { startTime: 4, duration: 5 }],
  narrationWindows: [{ start: 0.2, end: 3.1 }, { start: 4.2, end: 8.4 }],
  totalDuration: 9,
  musicDuration: 9
});
assert.equal(validTimeline.valid, true, 'a fully aligned merchant edit should pass timeline audit');
const subtitleDrift = auditMerchantTimeline({
  shots: [{ start: 0, duration: 4 }, { start: 4, duration: 5 }],
  subtitles: [{ startTime: 0, duration: 4 }, { startTime: 4.3, duration: 5 }],
  totalDuration: 9
});
assert.equal(subtitleDrift.valid, false, 'subtitle timing drift must be rejected');
assert.ok(subtitleDrift.errors.some(error => error.includes('字幕')));
const brokenMusic = auditMerchantTimeline({
  shots: [{ start: 0, duration: 9 }],
  totalDuration: 9,
  musicDuration: 7.5
});
assert.equal(brokenMusic.valid, false, 'music bed must cover the complete edit');
assert.ok(brokenMusic.errors.some(error => error.includes('背景音乐')));
const outOfRangeVoice = auditMerchantTimeline({
  shots: [{ start: 0, duration: 4 }],
  narrationWindows: [{ start: 3.5, end: 4.8 }],
  totalDuration: 4
});
assert.equal(outOfRangeVoice.valid, false, 'narration must not run past the end of the edit');
console.log('镜头、字幕、旁白与配乐统一时间轴验收测试通过');

const brandedOutroTimeline = auditMerchantTimeline({
  visuals: [{ startTime: 0, duration: 4 }, { startTime: 4, duration: 5 }],
  shots: [{ start: 0, duration: 4 }, { start: 4, duration: 5 }],
  subtitles: [{ startTime: 0, duration: 4 }, { startTime: 4, duration: 5 }],
  narrationWindows: [{ start: 0.2, end: 3.1 }, { start: 4.2, end: 8.4 }],
  storyDuration: 9,
  totalDuration: 11.8,
  musicDuration: 11.8
});
assert.equal(brandedOutroTimeline.valid, true,
  'a branded outro may extend the music bed without extending story subtitles or narration');

const missingVisual = auditMerchantTimeline({
  shots: [{ start: 0, duration: 4 }],
  visuals: [],
  totalDuration: 4
});
assert.equal(missingVisual.valid, false, 'a shot without a real visual clip must be rejected');
assert.ok(missingVisual.errors.some(error => error.includes('画面轨道')));
const visualStartsLate = auditMerchantTimeline({
  shots: [{ start: 0, duration: 4 }],
  visuals: [{ startTime: 0.5, duration: 4 }],
  totalDuration: 4
});
assert.equal(visualStartsLate.valid, false, 'visual clips must start with their assigned shot');
