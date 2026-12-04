import assert from 'node:assert/strict';
import { normalizeNarrationForAlignment, narrationMatchesShotPlan } from '../src/narration-alignment.js';

assert.equal(normalizeNarrationForAlignment('欢迎来到！小智视频。'), '欢迎来到小智视频');
assert.equal(narrationMatchesShotPlan(
  ['欢迎来到这家酒店。', '房间宽敞，采光明亮！', '欢迎提前预订。'],
  '欢迎来到这家酒店，房间宽敞，采光明亮！欢迎提前预订。'
), true, 'punctuation differences should not disable aligned per-shot narration');
assert.equal(narrationMatchesShotPlan(
  ['欢迎来到这家酒店。', '房间宽敞，采光明亮！'],
  '欢迎来到这家酒店，房间宽敞，采光明亮！欢迎提前预订。'
), false, 'missing spoken words must fall back to full-story TTS');
assert.equal(narrationMatchesShotPlan(
  ['欢迎来到这家酒店。', '房间宽敞。'],
  '欢迎来到这家酒店，房间明亮。'
), false, 'different words must never be treated as aligned');
assert.equal(narrationMatchesShotPlan([], '欢迎来到这家酒店。'), false);
assert.equal(narrationMatchesShotPlan(['   '], '欢迎来到这家酒店。'), false);

console.log('narration alignment tests passed');
