import assert from 'node:assert/strict';
import { auditGeneratedVideoClip } from '../src/vision/video-quality-client.js';

const source = new Blob([new Uint8Array(2048)], { type: 'image/jpeg' });
const video = new Blob([new Uint8Array(4096)], { type: 'video/mp4' });
const frames = Array.from({ length: 4 }, () => new Blob([new Uint8Array(2048)], { type: 'image/jpeg' }));
let request;
const result = await auditGeneratedVideoClip(source, video, {
  role: '酒店客房空间展示', story_beat: 'reveal', motion: 'pan_left_to_right'
}, {
  config: { aiEndpoint: 'https://sn.example.com' },
  getAccessToken: async () => 'test-cloudbase-session',
  captureFrames: async () => ({ frames, timestamps: [0.1, 0.8, 1.5, 2.2], duration: 2.5 }),
  fetchImpl: async (url, options) => {
    request = { url, options };
    return {
      ok: true, status: 200,
      json: async () => ({
        success: true, engine: 'vision-model',
        quality: {
          score: 82, pass: true, identity_preserved: true,
          motion_natural: true, background_consistent: true,
          issues: [], retry_prompt: ''
        }
      })
    };
  }
});
assert.equal(request.url, 'https://sn.example.com/v1/video/vision');
assert.equal(request.options.method, 'POST');
assert.equal(request.options.credentials, 'omit');
assert.equal(request.options.headers['Content-Type'], 'application/json');
assert.equal(request.options.headers.Authorization, 'Bearer test-cloudbase-session');
const sentBody = JSON.parse(request.options.body);
assert.equal(sentBody.task, 'generated_clip_quality');
assert.equal(sentBody.keyframes.length, 4);
assert.ok(sentBody.source_image_data_url.startsWith('data:image/jpeg;base64,'));
assert.deepEqual(sentBody.shot_context, {
  role: '酒店客房空间展示', story_beat: 'reveal', visual: '', motion: 'pan_left_to_right'
});
assert.equal(result.quality.score, 82);
assert.equal(result.quality.pass, true);

const failed = await auditGeneratedVideoClip(source, video, {}, {
  config: { aiEndpoint: 'https://sn.example.com' },
  getAccessToken: async () => 'test-cloudbase-session',
  captureFrames: async () => ({ frames, timestamps: [0, 1, 2, 3], duration: 4 }),
  fetchImpl: async () => ({
    ok: true, status: 200,
    json: async () => ({
      success: true,
      quality: {
        score: 46, pass: false, identity_preserved: false,
        motion_natural: false, background_consistent: false,
        issues: ['主体边缘发生融化变形'], retry_prompt: '保持原图主体轮廓，减少运动幅度'
      }
    })
  })
});
assert.equal(failed.quality.pass, false);
assert.equal(failed.quality.score, 46);
assert.match(failed.quality.retry_prompt, /减少运动幅度/);

const notConfigured = await auditGeneratedVideoClip(source, video, {}, { config: {} });
assert.equal(notConfigured.configured, false);
console.log('Generated video visual quality client tests passed.');
