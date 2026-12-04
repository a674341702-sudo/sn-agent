import assert from 'node:assert/strict';
import { selectImageToVideoHeroShot, buildImageToVideoPrompt, resolveAssignedMerchantFile, isStillImageFile } from '../src/image-to-video-director.js';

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
assert.match(prompt, /微距推进/);
assert.match(prompt, /不生成虚构文字/);
assert.match(prompt, /保持原照片/);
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
