import assert from 'node:assert/strict';
import { analyzeReferenceVideoKeyframes } from '../src/vision/reference-video-client.js';

const frames = Array.from({ length: 2 }, () => new Blob([new Uint8Array(2048)], { type: 'image/jpeg' }));
let captured;
const segments = await analyzeReferenceVideoKeyframes(frames, [1.2, 5.5], 12, {
  config: { videoAnalysisEndpoint: 'https://video.example.com' },
  getAccessToken: async () => 'reference-session',
  fetchImpl: async (url, options) => {
    captured = { url, options };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        segments: [
          { start_seconds: 0, end_seconds: 3, scene: '门头', shot_size: '远景', camera_motion: '缓慢推进' },
          { start_seconds: 3, end_seconds: 8, scene: '产品', caption_rhythm: '短句快切' }
        ]
      })
    };
  }
});
assert.equal(captured.url, 'https://video.example.com/v1/video/vision');
assert.equal(captured.options.credentials, 'omit');
assert.equal(captured.options.cache, 'no-store');
assert.equal(captured.options.headers['Content-Type'], 'application/json');
assert.equal(captured.options.headers.Authorization, 'Bearer reference-session');
const referenceBody = JSON.parse(captured.options.body);
assert.equal(referenceBody.task, 'reference_video');
assert.equal(referenceBody.keyframes.length, 2);
assert.deepEqual(referenceBody.timestamps_seconds, [1.2, 5.5]);
assert.deepEqual(segments.map(s => s.scene), ['门头', '产品']);
assert.equal(await analyzeReferenceVideoKeyframes(frames, [1, 2], 10, { config: {} }), null);
await assert.rejects(() => analyzeReferenceVideoKeyframes(frames, [1], 10, {
  config: { videoAnalysisEndpoint: 'https://video.example.com' }
}), /数量或时间/);
await assert.rejects(() => analyzeReferenceVideoKeyframes(frames, [1.2, 5.5], 12, {
  config: { videoAnalysisEndpoint: 'https://video.example.com' },
  getAccessToken: async () => 'reference-session',
  fetchImpl: async () => ({ ok: true, json: async () => ({ success: true, segments: [{ start_seconds: 5, end_seconds: 2 }] }) })
}), /无效时间段/);
console.log('Reference video keyframe analysis tests passed');
