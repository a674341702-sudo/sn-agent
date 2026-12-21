import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { getVisionConfig, analyzeGeneratedClipQuality, analyzeReferenceVideoKeyframes } = require('../backend/cloudbase-ai/vision-analysis.js');

const env = {
  SN_DIRECTOR_API_KEY: 'vision-test-key',
  SN_DIRECTOR_BASE_URL: 'https://tokenhub.example/v1',
  SN_VISION_MODEL: 'vision-capable-model',
  SN_VISION_PROVIDER: 'test-vision'
};
assert.equal(getVisionConfig(env).model, 'vision-capable-model');
assert.equal(getVisionConfig({ ...env, SN_VISION_BASE_URL: 'http://unsafe.example' }), null);
assert.equal(getVisionConfig({ SN_DIRECTOR_API_KEY: 'key' }), null);
assert.equal(getVisionConfig({ SN_DIRECTOR_API_KEY: 'key', SN_DIRECTOR_MODEL: 'hy4-flash' }).model, 'hy4-flash');
assert.equal(getVisionConfig({ SN_AI_API_KEY: 'key', SN_AI_MODEL: 'hy4-flash' }).model, 'hy4-flash');
assert.equal(getVisionConfig({ SN_DIRECTOR_API_KEY: 'key', SN_DIRECTOR_MODEL: 'deepseek-v4.1-flash' }), null);

const image = 'data:image/jpeg;base64,' + Buffer.from('image-payload').toString('base64');
let sent;
const quality = await analyzeGeneratedClipQuality({
  sourceImageDataUrl: image,
  keyframes: [image, image, image],
  timestamps: [0.1, 1.2, 2.3],
  durationSeconds: 3,
  shotContext: { role: '酒店客房展示', motion: 'pan_left_to_right' },
  env,
  fetchImpl: async (url, options) => {
    sent = { url, options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        quality: {
          score: 91, pass: true, identity_preserved: true,
          motion_natural: true, background_consistent: true,
          issues: [], retry_prompt: ''
        }
      }) } }]
    }), { status: 200 });
  }
});
assert.equal(sent.url, 'https://tokenhub.example/v1/chat/completions');
assert.equal(sent.options.headers.Authorization, 'Bearer vision-test-key');
assert.equal(sent.body.model, 'vision-capable-model');
assert.equal(sent.body.messages[1].content.filter(x => x.type === 'image_url').length, 4);
assert.match(sent.body.messages[0].content, /严格输出JSON/);
assert.equal(quality.quality.pass, true);
assert.equal(quality.quality.score, 91);

const unsafeQuality = await analyzeGeneratedClipQuality({
  sourceImageDataUrl: image, keyframes: [image, image], timestamps: [0.1, 1.2], durationSeconds: 2,
  env,
  fetchImpl: async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({
      quality: {
        score: 92, pass: true, identity_preserved: true,
        motion_natural: false, background_consistent: true,
        issues: ['运动不自然'], retry_prompt: '降低运镜幅度'
      }
    }) } }]
  }), { status: 200 })
});
assert.equal(unsafeQuality.quality.pass, false, 'all critical quality gates must pass even when model score is high');

const reference = await analyzeReferenceVideoKeyframes({
  keyframes: [image, image], timestamps: [0.5, 2.5], durationSeconds: 4, env,
  fetchImpl: async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({
      segments: [
        { start_seconds: 0, end_seconds: 2, scene: '开场', shot_size: '远景', camera_motion: '推进', caption_rhythm: '短句' },
        { start_seconds: 2, end_seconds: 4, scene: '产品', shot_size: '特写', camera_motion: '微距', caption_rhythm: '说明' }
      ]
    }) } }]
  }), { status: 200 })
});
assert.equal(reference.segments.length, 2);
assert.equal(reference.segments[1].scene, '产品');
console.log('CloudBase vision analysis adapter tests passed.');
