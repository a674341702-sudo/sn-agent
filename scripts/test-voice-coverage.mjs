import assert from 'node:assert/strict';
import { getVoiceCoverageNote, getVoiceClipDuration } from '../src/voice-coverage.js';
import { auditMerchantTimeline } from '../src/merchant-timeline-audit.js';

assert.equal(getVoiceCoverageNote(29.8, 30), '', 'small duration differences should not warn');
assert.equal(getVoiceCoverageNote(20, 30), '配音比视频短约 10.0 秒，结尾可能出现无配音画面；建议补录或缩短成片。');
assert.equal(getVoiceCoverageNote(35, 30), '配音比视频长约 5.0 秒，超出部分不会进入成片。');
assert.equal(getVoiceCoverageNote(0, 30), '');
assert.equal(getVoiceCoverageNote(NaN, 30), '');
assert.equal(getVoiceCoverageNote(30, 0), '');

console.log('voice coverage tests passed');

assert.equal(getVoiceClipDuration(35, 30), 30, 'long narration should stop at the end of the main story');
assert.equal(getVoiceClipDuration(20, 30), 20, 'short narration should keep its original duration');
assert.equal(getVoiceClipDuration(0, 30), 0);
assert.equal(getVoiceClipDuration(30, 0), 0);

const timeline = {
  shots: [{ start: 0, duration: 4 }, { start: 4, duration: 5 }],
  visuals: [{ startTime: 0, duration: 4 }, { startTime: 4, duration: 5 }],
  subtitles: [{ startTime: 0, duration: 4 }, { startTime: 4, duration: 5 }],
  totalDuration: 9,
  storyDuration: 9
};
assert.equal(auditMerchantTimeline({
  ...timeline,
  narrationWindows: [
    { start: 0, end: 3.5, shotIndex: 0 },
    { start: 4, end: 8.7, shotIndex: 1 }
  ]
}).valid, true, 'each per-shot voice segment should fit its assigned shot');
assert.ok(auditMerchantTimeline({
  ...timeline,
  narrationWindows: [{ start: 0, end: 4.2, shotIndex: 0 }]
}).errors.some(error => error.includes('对应镜头内')),
'voice that runs into the next shot must fail timeline validation');
assert.ok(auditMerchantTimeline({
  ...timeline,
  narrationWindows: [
    { start: 0, end: 3, shotIndex: 0 },
    { start: 2.8, end: 4.5, shotIndex: 1 }
  ]
}).errors.some(error => error.includes('时间重叠')),
'overlapping narration segments must fail timeline validation');
assert.equal(auditMerchantTimeline({
  ...timeline,
  narrationWindows: [{ start: 0, end: 8.5 }]
}).valid, true, 'legacy full-story narration remains supported');
