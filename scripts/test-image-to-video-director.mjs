import assert from 'node:assert/strict';
import { selectImageToVideoHeroShot, selectImageToVideoShots, buildImageToVideoPrompt, resolveAssignedMerchantFile, isStillImageFile, selectVideoModelForShot } from '../src/image-to-video-director.js';

const files = [
  new File(['a'], 'storefront.jpg', { type: 'image/jpeg' }),
  new File(['b'], 'room.mp4', { type: 'video/mp4' }),
  new File(['c'], 'dish.png', { type: 'image/png' })
];
const shotPlan = [
  { role: '门店门头开场', story_beat: 'hook', narration: '欢迎来到小店' },
  { role: '客房展示', story_beat: 'reveal', narration: '舒适的休息空间' },
  { role: '招牌菜品特写', story_beat: 'detail', caption: '每日现做' }
];
const selected = selectImageToVideoHeroShot({
  files,
  orderedAssignments: [
    { fileIndex: 0, shotIndex: 0 },
    { fileIndex: 1, shotIndex: 1 },
    { fileIndex: 2, shotIndex: 2 }
  ],
  shotPlan
});
assert.equal(selected.fileIndex, 0);
assert.equal(selected.shot.story_beat, 'hook');
const prompt = buildImageToVideoPrompt({ shot: shotPlan[2], industry: '餐饮探店', shop: '示例小店' });
assert.match(prompt, /微距.*推进/);
assert.match(prompt, /虚构文字/);
assert.match(prompt, /保持原图主体外观/);
assert.equal(selectImageToVideoHeroShot({ files: [], orderedAssignments: [], shotPlan: [] }), null);
console.log('Image-to-video director tests passed');

const original = new File(['original'], 'room.jpg', { type: 'image/jpeg' });
const generated = new File(['generated'], 'room-motion.mp4', { type: 'video/mp4' });
const generatedFiles = new Map([[1, generated]]);
assert.equal(resolveAssignedMerchantFile({ files: [files[0], original], generatedFiles, assignment: { fileIndex: 1, shotIndex: 1 } }), generated);
assert.equal(resolveAssignedMerchantFile({ files: [files[0], original], generatedFiles, assignment: { fileIndex: 0, shotIndex: 0 } }), files[0]);
assert.equal(resolveAssignedMerchantFile({ files, assignment: { fileIndex: -1 } }), null);
assert.equal(isStillImageFile(new File(['x'], 'photo.jpg', { type: '' })), true);
assert.equal(isStillImageFile(generated), false);
console.log('Generated-media timeline assignment tests passed.');

const multiFiles = [
  new File(['1'], 'hook.jpg', { type: 'image/jpeg' }),
  new File(['2'], 'reveal.jpg', { type: 'image/jpeg' }),
  new File(['3'], 'detail.jpg', { type: 'image/jpeg' }),
  new File(['4'], 'proof.jpg', { type: 'image/jpeg' }),
  new File(['5'], 'setup.jpg', { type: 'image/jpeg' })
];
const multiShots = [
  { role: '门店门头开场', story_beat: 'hook' },
  { role: '店内环境展示', story_beat: 'reveal' },
  { role: '招牌菜品特写', story_beat: 'detail' },
  { role: '食材品质展示', story_beat: 'proof' },
  { role: '顾客体验氛围', story_beat: 'setup' }
];
const selectedShots = selectImageToVideoShots({
  files: multiFiles,
  orderedAssignments: multiFiles.map((file, index) => ({ fileIndex: index, shotIndex: index })),
  shotPlan: multiShots,
  maxShots: 3
});
assert.equal(selectedShots.length, 3, 'Director should select multiple real-motion shots');
assert.deepEqual(selectedShots.map(item => item.fileIndex), [0, 1, 2], 'Prefer hook, reveal and detail story beats');
assert.equal(new Set(selectedShots.map(item => item.fileIndex)).size, 3, 'Never generate the same source twice');
assert.equal(selectImageToVideoShots({ files: multiFiles, orderedAssignments: multiFiles.map((file, index) => ({ fileIndex: index, shotIndex: index })), shotPlan: multiShots, maxShots: 30 }).length, 5, 'Never select more stills than available');
console.log('Multi-shot image-to-video director tests passed.');

assert.ok([...prompt].length <= 200, 'Hunyuan prompt must fit the provider 200-character limit');
assert.match(prompt, /保持原图主体外观/);
assert.match(prompt, /禁止变形/);
const roomPrompt = buildImageToVideoPrompt({ shot: { role: '酒店客房空间展示', story_beat: 'reveal' }, industry: '酒店', shop: '示例酒店' });
assert.ok([...roomPrompt].length <= 200);
assert.match(roomPrompt, /沿原空间缓慢横移并轻推/);
assert.match(roomPrompt, /禁止变形/);
const dishPrompt = buildImageToVideoPrompt({ shot: { role: '招牌菜品细节特写', story_beat: 'detail' } });
assert.ok([...dishPrompt].length <= 200);
assert.match(dishPrompt, /微距.*推进/);
assert.match(dishPrompt, /主体清晰稳定/);
console.log('Hunyuan prompt length and motion-fidelity guardrail tests passed.');

const directedMotionPrompt = buildImageToVideoPrompt({
  shot: {
    role: '酒店客房展示',
    motion: 'reveal_left_to_right',
    tip: '窗边落地窗与整洁床铺'
  },
  industry: '酒店民宿'
});
assert.match(directedMotionPrompt, /从左向右平滑揭示主体/);
assert.match(directedMotionPrompt, /窗边落地窗与整洁床铺/);
assert.ok([...directedMotionPrompt].length <= 200);
const fallbackMotionPrompt = buildImageToVideoPrompt({
  shot: { role: '菜品特写', motion: 'unsupported_motion', visual_description: '真实菜品纹理' }
});
assert.match(fallbackMotionPrompt, /微距缓慢推进/);
assert.match(fallbackMotionPrompt, /真实菜品纹理/);
console.log('Director motion and visual intent propagation tests passed.');

const videoModels = ['kling-v2.0', 'bytedance/seedance-2.0', 'wan2.2'];
assert.equal(selectVideoModelForShot({ role: '招牌菜品细节特写', story_beat: 'detail' }, videoModels), 'kling-v2.0');
assert.equal(selectVideoModelForShot({ role: '酒店客房空间展示', story_beat: 'reveal' }, videoModels), 'bytedance/seedance-2.0');
assert.equal(selectVideoModelForShot({ role: '顾客体验服务动作' }, videoModels), 'kling-v2.0');
assert.equal(selectVideoModelForShot({ role: '普通门店介绍' }, []), '');
console.log('Role-aware multi-model selection tests passed.');

const correctedPrompt = buildImageToVideoPrompt({
  shot: {
    role: '酒店客房空间展示',
    motion: 'pan_left_to_right',
    qualityCorrection: '保持窗框和床铺边缘稳定，减少镜头运动幅度'
  }
});
assert.match(correctedPrompt, /质检修正/);
assert.ok([...correctedPrompt].length <= 200);
console.log('Visual-QC correction prompt tests passed.');
