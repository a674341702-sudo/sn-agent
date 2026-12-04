import assert from 'node:assert/strict';
import { applyDirectorStoryboard } from '../src/director-storyboard.js';

const fallbackShotPlan = [
  { role: '门店亮相', caption: '欢迎光临', tip: '展示门头' },
  { role: '产品展示', caption: '特色产品', tip: '展示产品', shot_size: 'medium' },
  { role: '环境展示', caption: '舒适环境', tip: '展示环境' }
];
const fallbackAssignments = [
  { fileIndex: 0, shotIndex: 0 },
  { fileIndex: 1, shotIndex: 1 },
  { fileIndex: 2, shotIndex: 2 }
];

const directed = applyDirectorStoryboard({
  storyboard: [
    { asset_index: 2, role: '房间全景', caption: '宽敞舒适的客房', narration: '推开房门，感受宽敞舒适的客房。', shot_size: 'wide', story_beat: 'reveal', motion: 'reveal_left_to_right', transition_out: 'crossfade', focus_x: 0.72, focus_y: 0.4, duration_seconds: 7.5 },
    { asset_index: 0, role: '外观位置', caption: '酒店外观' },
    { asset_index: 1, role: '设施细节', caption: '精致卫浴细节' }
  ],
  fallbackShotPlan,
  fallbackAssignments,
  assetCount: 3
});
assert.equal(directed.applied, true);
assert.equal(directed.reordered, true);
assert.deepEqual(directed.orderedAssignments, [
  { fileIndex: 2, shotIndex: 0 },
  { fileIndex: 0, shotIndex: 1 },
  { fileIndex: 1, shotIndex: 2 }
]);
assert.equal(directed.shotPlan[0].role, '房间全景');
assert.equal(directed.shotPlan[0].director_caption, '宽敞舒适的客房', 'director-authored captions must remain distinguishable from generic fallback captions');
assert.equal(directed.shotPlan[0].motion, 'reveal_left_to_right');
assert.equal(directed.shotPlan[0].shot_size, 'wide');
assert.equal(directed.shotPlan[1].shot_size, 'medium', 'missing director shot size must preserve the existing fallback size');
assert.equal(directed.shotPlan[0].story_beat, 'reveal');
assert.equal(directed.shotPlan[0].transition_out, 'crossfade');
assert.deepEqual(directed.shotPlan[0].focus, { x: 0.72, y: 0.4 });
assert.equal(directed.shotPlan[0].duration_seconds, 7.5);
assert.equal(directed.shotPlan[0].narration, '推开房门，感受宽敞舒适的客房。');
assert.equal(directed.shotPlan[1].transition_out, undefined, 'an omitted director transition must not synthesize a hard cut');
assert.equal(directed.shotPlan[2].caption, '精致卫浴细节');
assert.equal(fallbackShotPlan[0].role, '门店亮相', 'input plan must not be mutated');

const partial = applyDirectorStoryboard({
  storyboard: [{ asset_index: 1, role: '房间全景' }],
  fallbackShotPlan,
  fallbackAssignments,
  assetCount: 3
});
assert.equal(partial.applied, true);
assert.equal(partial.reordered, false);
assert.deepEqual(partial.orderedAssignments, fallbackAssignments);
assert.equal(partial.shotPlan[0].role, '门店亮相', 'partial plans must not apply a caption/role to a different photo position');
assert.equal(partial.shotPlan[1].role, '房间全景', 'partial shot metadata must attach to its referenced original asset');

const fallbackWithEditorialGrammar = [
  { role: '门头开场', caption: '欢迎光临', story_beat: 'hook', transition_out: 'crossfade' },
  { role: '客房展示', caption: '舒适客房', story_beat: 'reveal', transition_out: 'cut' },
  { role: '设施细节', caption: '精致设施', story_beat: 'detail', transition_out: 'crossfade' }
];
const omittedDirectorFields = applyDirectorStoryboard({
  storyboard: [{ asset_index: 0, role: '导演调整门头' }],
  fallbackShotPlan: fallbackWithEditorialGrammar,
  fallbackAssignments,
  assetCount: 3
});
assert.equal(omittedDirectorFields.shotPlan[0].story_beat, 'hook',
  'omitted director story beats must preserve the fallback hook grammar');
assert.equal(omittedDirectorFields.shotPlan[0].transition_out, 'crossfade',
  'omitted director transitions must preserve the fallback transition');
assert.equal(omittedDirectorFields.shotPlan[1].story_beat, 'reveal',
  'partial director plans must not erase other fallback story beats');
assert.equal(omittedDirectorFields.shotPlan[2].transition_out, 'crossfade',
  'partial director plans must preserve transition choices on untouched shots');

const explicitHardCut = applyDirectorStoryboard({
  storyboard: [{ asset_index: 0, transition_out: 'cut' }],
  fallbackShotPlan: fallbackWithEditorialGrammar,
  fallbackAssignments,
  assetCount: 3
});
assert.equal(explicitHardCut.shotPlan[0].transition_out, 'cut',
  'an explicit director hard cut must still override the fallback dissolve');



const duplicate = applyDirectorStoryboard({
  storyboard: [
    { asset_index: 0, role: '门头' },
    { asset_index: 0, role: '客房' },
    { asset_index: 2, role: '设施' }
  ],
  fallbackShotPlan,
  fallbackAssignments,
  assetCount: 3
});
assert.equal(duplicate.reordered, false);
assert.deepEqual(duplicate.orderedAssignments, fallbackAssignments);

const invalid = applyDirectorStoryboard({
  storyboard: [{ asset_index: 99, role: '不可信镜头' }],
  fallbackShotPlan,
  fallbackAssignments,
  assetCount: 3
});
assert.equal(invalid.reordered, false);
assert.deepEqual(invalid.orderedAssignments, fallbackAssignments);
assert.deepEqual(invalid.shotPlan, fallbackShotPlan, 'out-of-range asset indices must not overwrite unrelated fallback shots');

const absent = applyDirectorStoryboard({
  storyboard: null,
  fallbackShotPlan,
  fallbackAssignments,
  assetCount: 3
});
assert.equal(absent.applied, false);
assert.deepEqual(absent.shotPlan, fallbackShotPlan);

console.log('Director storyboard tests passed');

import { getDirectorShotDurations } from '../src/shot-pacing.js';
const paced = getDirectorShotDurations([
  { role: '门头开场', duration_seconds: 4 },
  { role: '客房全景', duration_seconds: 8 },
  { role: '产品特写', duration_seconds: 6 },
  { role: '到店引导', duration_seconds: 3 }
], 30);
assert.equal(paced.length, 4);
assert.ok(Math.abs(paced.reduce((sum, value) => sum + value, 0) - 30) < 0.02);
assert.ok(paced[1] > paced[0], 'wide environment shot should retain more screen time when director assigns it more weight');
assert.ok(paced.every(value => value >= 2.2 && value <= 30));
const singlePaced = getDirectorShotDurations([{ role: '门头开场', duration_seconds: 12 }], 30);
assert.deepEqual(singlePaced, [30], 'single-shot sequences must still fill the requested runtime');
const twoPaced = getDirectorShotDurations([{ role: '门头开场' }, { role: '产品特写' }], 30);
assert.ok(Math.abs(twoPaced.reduce((sum, value) => sum + value, 0) - 30) < 0.02);
const fallbackPaced = getDirectorShotDurations([{ role: '门头开场' }, { role: '产品特写' }, { role: '到店引导' }], 30);
assert.equal(fallbackPaced.length, 3);
assert.ok(Math.abs(fallbackPaced.reduce((sum, value) => sum + value, 0) - 30) < 0.02);
console.log('Director shot pacing tests passed.');

import { getMerchantShotPlan } from '../src/merchant-templates.js';
const hotelGrammar = getMerchantShotPlan('酒店民宿', 6);
assert.deepEqual(hotelGrammar.map(shot => shot.shot_size), [
  'wide', 'wide', 'detail', 'wide', 'close_up', 'wide'
], 'hotel edits should establish room scale and reserve close detail for facilities');
const restaurantGrammar = getMerchantShotPlan('餐饮探店', 6);
assert.deepEqual(restaurantGrammar.map(shot => shot.shot_size), [
  'wide', 'close_up', 'wide', 'detail', 'close_up', 'wide'
], 'restaurant edits should alternate storefront, food detail, environment and closing context');
assert.ok(hotelGrammar.every(shot => ['wide', 'medium', 'close_up', 'detail'].includes(shot.shot_size)));
console.log('Director shot-size grammar tests passed.');
assert.deepEqual(hotelGrammar.map(shot => shot.motion), [
  'reveal_left_to_right',
  'reveal_right_to_left',
  'cinematic_push_in',
  'reveal_right_to_left',
  'cinematic_pull_out',
  'cinematic_pull_out'
], 'hotel storefront, room-wide and facility-detail shots must use different role-matched camera moves');
assert.deepEqual(restaurantGrammar.map(shot => shot.motion), [
  'reveal_left_to_right',
  'reveal_right_to_left',
  'cinematic_pull_out',
  'cinematic_push_in',
  'tilt_reveal_up',
  'cinematic_pull_out'
], 'restaurant edits should vary consecutive detail moves while retaining the CTA pull-back');
assert.ok(hotelGrammar.every(shot => [
  'push_in','pull_out','pan_left_to_right','pan_right_to_left','tilt_up','tilt_down',
  'cinematic_push_in','cinematic_pull_out','reveal_left_to_right','reveal_right_to_left',
  'tilt_reveal_up','tilt_reveal_down'
].includes(shot.motion)), 'fallback camera moves must stay within supported renderer vocabulary');


const variedDetails = getMerchantShotPlan('餐饮探店', 6);
assert.notEqual(variedDetails[3].motion, variedDetails[4].motion, 'adjacent detail shots must not repeat the same fallback camera move');

const visionOnly = applyDirectorStoryboard({
  storyboard: null,
  fallbackShotPlan,
  fallbackAssignments,
  visualAnalysis: [
    { asset_index: 0, scene: '酒店入口', role: '酒店门头识别', subject: '酒店招牌', description: '入口与招牌清晰可见', ocr_text: '云栖酒店', motion_hint: '从左向右揭示招牌', focus_x: 0.78, focus_y: 0.42, confidence: 0.94 },
    { asset_index: 1, scene: '客房', role: '客房床铺', subject: '双人床', description: '床铺位于画面中央', motion_hint: '缓慢推进', focus_x: 0.52, focus_y: 0.56, confidence: 0.88 }
  ],
  assetCount: 3
});
assert.equal(visionOnly.applied, false, 'vision-only mode must remain clearly distinct from a remote director plan');
assert.equal(visionOnly.shotPlan[0].role, '酒店门头识别', 'visual analysis should enrich local roles even without a director endpoint');
assert.equal(visionOnly.shotPlan[0].visual_subject, '酒店招牌');
assert.equal(visionOnly.shotPlan[0].visual_ocr_text, '云栖酒店');
assert.deepEqual(visionOnly.shotPlan[0].focus, { x: 0.78, y: 0.42 });
assert.equal(visionOnly.shotPlan[0].motion, 'reveal_left_to_right');
assert.equal(visionOnly.shotPlan[1].motion, 'cinematic_push_in');

const visionWithDirector = applyDirectorStoryboard({
  storyboard: [{ asset_index: 1, role: '导演指定客房全景', motion: 'cinematic_pull_out', focus_x: 0.3, focus_y: 0.3 }, { asset_index: 0 } , { asset_index: 2 }],
  fallbackShotPlan,
  fallbackAssignments,
  visualAnalysis: [
    { asset_index: 0, role: '视觉识别门头', subject: '门头招牌', focus_x: 0.9, focus_y: 0.5, motion_hint: '从左向右' },
    { asset_index: 1, role: '视觉识别床铺', subject: '床铺', focus_x: 0.8, focus_y: 0.8, motion_hint: '缓慢推进' }
  ],
  assetCount: 3
});
assert.equal(visionWithDirector.shotPlan[0].role, '导演指定客房全景', 'explicit director role must override visual role');
assert.equal(visionWithDirector.shotPlan[0].motion, 'cinematic_pull_out', 'explicit director motion must override visual motion hint');
assert.deepEqual(visionWithDirector.shotPlan[0].focus, { x: 0.3, y: 0.3 }, 'explicit director focus must override visual focus');
assert.equal(visionWithDirector.shotPlan[0].visual_subject, '床铺', 'visual subject should still be retained for debugging and downstream direction');
assert.equal(visionWithDirector.shotPlan[1].role, '视觉识别门头', 'vision result should map by asset index after director reordering');
console.log('Vision-to-shot director integration tests passed.');
const lowConfidenceVision = applyDirectorStoryboard({
  storyboard: null,
  fallbackShotPlan,
  fallbackAssignments,
  visualAnalysis: [
    { asset_index: 0, scene: '疑似门头', role: '低置信度门头识别', subject: '可能是招牌', description: '模糊画面', motion_hint: '从左向右', focus_x: 0.95, focus_y: 0.1, confidence: 0.31 },
    { asset_index: 1, scene: '客房', role: '高置信度客房识别', subject: '床铺', motion_hint: '缓慢推进', focus_x: 0.6, focus_y: 0.5, confidence: 0.91 },
    { asset_index: 2, scene: '未知场景', role: '未知', motion_hint: '向下', focus_x: 0.2, focus_y: 0.2, confidence: null }
  ],
  assetCount: 3
});
assert.equal(lowConfidenceVision.shotPlan[0].role, fallbackShotPlan[0].role,
  'low-confidence visual roles must not override the fallback director role');
assert.equal(lowConfidenceVision.shotPlan[0].motion, fallbackShotPlan[0].motion,
  'low-confidence motion hints must not override fallback camera movement');
assert.equal(lowConfidenceVision.shotPlan[0].focus, undefined,
  'low-confidence focus coordinates must not override fallback composition');
assert.equal(lowConfidenceVision.shotPlan[0].visual_confidence, 0.31,
  'low-confidence analysis should remain visible for review');
assert.equal(lowConfidenceVision.shotPlan[1].role, '高置信度客房识别',
  'high-confidence visual roles should still guide the shot');
assert.equal(lowConfidenceVision.shotPlan[1].motion, 'cinematic_push_in',
  'high-confidence visual motion hints should still guide camera movement');
assert.deepEqual(lowConfidenceVision.shotPlan[1].focus, { x: 0.6, y: 0.5 });
assert.equal(lowConfidenceVision.shotPlan[2].visual_confidence, null,
  'missing confidence should preserve legacy provider compatibility');
console.log('Visual confidence gating tests passed.');

const localVisualStorySequence = applyDirectorStoryboard({
  storyboard: null, fallbackShotPlan, fallbackAssignments,
  visualAnalysis: [
    { asset_index: 0, scene: '精致卫浴细节', role: '卫浴设施特写', subject: '洗手台与淋浴', confidence: 0.92 },
    { asset_index: 1, scene: '酒店门头', role: '酒店入口招牌', subject: '酒店外观', confidence: 0.97 },
    { asset_index: 2, scene: '客房全景', role: '宽敞客房', subject: '床铺与窗景', confidence: 0.89 }
  ], assetCount: 3
});
assert.equal(localVisualStorySequence.reordered, true, 'reliable local visual analysis should create a story-led order');
assert.deepEqual(localVisualStorySequence.orderedAssignments, [{ fileIndex: 1, shotIndex: 0 }, { fileIndex: 2, shotIndex: 1 }, { fileIndex: 0, shotIndex: 2 }]);
assert.equal(localVisualStorySequence.shotPlan[0].visual_subject, '酒店外观');
assert.equal(localVisualStorySequence.shotPlan[1].visual_subject, '床铺与窗景');
assert.equal(localVisualStorySequence.shotPlan[2].visual_subject, '洗手台与淋浴');

const uncertainLocalVisualSequence = applyDirectorStoryboard({
  storyboard: null, fallbackShotPlan, fallbackAssignments,
  visualAnalysis: [
    { asset_index: 0, scene: '疑似卫浴', role: '可能是卫浴', subject: '模糊设施', confidence: 0.42 },
    { asset_index: 1, scene: '酒店门头', role: '酒店入口招牌', subject: '酒店外观', confidence: 0.97 },
    { asset_index: 2, scene: '客房全景', role: '宽敞客房', subject: '床铺与窗景', confidence: 0.89 }
  ], assetCount: 3
});
assert.equal(uncertainLocalVisualSequence.reordered, false, 'low-confidence visual analysis must preserve upload order');
assert.deepEqual(uncertainLocalVisualSequence.orderedAssignments, fallbackAssignments);

const unclassifiedLocalVisualSequence = applyDirectorStoryboard({
  storyboard: null, fallbackShotPlan, fallbackAssignments,
  visualAnalysis: [
    { asset_index: 0, scene: '未知', role: '未知', subject: '未知', confidence: 0.99 },
    { asset_index: 1, scene: '未知', role: '未知', subject: '未知', confidence: 0.99 },
    { asset_index: 2, scene: '未知', role: '未知', subject: '未知', confidence: 0.99 }
  ], assetCount: 3
});
assert.equal(unclassifiedLocalVisualSequence.reordered, false, 'unclassified assets must preserve upload order');
assert.deepEqual(unclassifiedLocalVisualSequence.orderedAssignments, fallbackAssignments);
console.log('Local visual story sequencing tests passed.');

const roleDrivenMotions = applyDirectorStoryboard({
  storyboard: null,
  fallbackShotPlan,
  fallbackAssignments,
  visualAnalysis: [
    { asset_index: 0, scene: '酒店门头招牌', role: '酒店入口', subject: '发光招牌', confidence: 0.94 },
    { asset_index: 1, scene: '客房全景', role: '酒店房间环境', subject: '床铺与窗景', confidence: 0.91 },
    { asset_index: 2, scene: '招牌菜品', role: '餐饮主打菜', subject: '菜品摆盘', confidence: 0.93 }
  ],
  assetCount: 3
});
assert.equal(roleDrivenMotions.shotPlan[0].motion, 'reveal_left_to_right', 'storefront/sign shots should use a deliberate reveal scan');
assert.equal(roleDrivenMotions.shotPlan[1].motion, 'pan_right_to_left', 'room-wide shots should use a spatial environment pan');
assert.equal(roleDrivenMotions.shotPlan[2].motion, 'cinematic_push_in', 'hero food/product shots should use a detail push-in');

const explicitMotionWins = applyDirectorStoryboard({
  storyboard: [{ asset_index: 0, motion: 'cinematic_pull_out' }, { asset_index: 1 }, { asset_index: 2 }],
  fallbackShotPlan,
  fallbackAssignments,
  visualAnalysis: [
    { asset_index: 0, scene: '酒店门头招牌', role: '酒店入口', subject: '发光招牌', confidence: 0.94 },
    { asset_index: 1, scene: '客房全景', role: '酒店房间环境', subject: '床铺与窗景', confidence: 0.91 },
    { asset_index: 2, scene: '招牌菜品', role: '餐饮主打菜', subject: '菜品摆盘', confidence: 0.93 }
  ],
  assetCount: 3
});
assert.equal(explicitMotionWins.shotPlan[0].motion, 'cinematic_pull_out', 'explicit director motion must outrank scene-derived camera language');
console.log('Scene-driven camera language tests passed.');
