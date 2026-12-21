import assert from 'node:assert/strict';
import { buildReferenceVideoRecipe, formatReferenceVideoRecipe } from '../src/vision/reference-video-recipe.js';

const recipe = buildReferenceVideoRecipe({
  duration: 18,
  cuts: {
    shot_count: 4,
    average_shot_seconds: 3.5,
    duration_seconds: 18,
    cuts: [
      { start_seconds: 0, end_seconds: 2.2, duration_seconds: 2.2 },
      { start_seconds: 2.2, end_seconds: 6, duration_seconds: 3.8 },
      { start_seconds: 6, end_seconds: 11, duration_seconds: 5 },
      { start_seconds: 11, end_seconds: 18, duration_seconds: 7 }
    ]
  },
  visualSegments: [
    { start_seconds: 0, end_seconds: 2.2, scene: '开场产品', shot_size: '特写', camera_motion: '快速推近', caption_rhythm: '短句钩子' },
    { start_seconds: 2.2, end_seconds: 6, scene: '环境展示', shot_size: '远景', camera_motion: '横移', caption_rhythm: '短句' },
    { start_seconds: 6, end_seconds: 11, scene: '使用细节', shot_size: '近景', camera_motion: '微距推进', caption_rhythm: '信息说明' }
  ]
});
assert.equal(recipe.shot_count, 4);
assert.equal(recipe.opening_hook_seconds, 2.2);
assert.equal(recipe.average_shot_seconds, 3.5);
assert.match(recipe.pacing, /中速节奏/);
assert.ok(recipe.camera_language.includes('快速推近'));
assert.ok(recipe.shot_sizes.includes('特写'));
const notes = formatReferenceVideoRecipe(recipe);
assert.match(notes, /可迁移的导演策略/);
assert.match(notes, /不复制原视频画面/);
assert.ok(notes.length <= 2600);
console.log('Reference video adaptation recipe tests passed.');
