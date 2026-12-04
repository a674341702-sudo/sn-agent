'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createHappyHorseTask, getHappyHorseTask, validateImageUrl, validateOptions
} = require('../happyhorse');

const env = {
  DASHSCOPE_API_KEY: 'test-key-never-real',
  DASHSCOPE_VIDEO_ENDPOINT: 'https://ws-example.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis'
};

test('validates public HTTPS image URLs and rejects local/private URLs', () => {
  assert.equal(validateImageUrl('https://cdn.example.com/photo.jpg'), 'https://cdn.example.com/photo.jpg');
  for (const url of ['http://cdn.example.com/a.jpg', 'https://localhost/a.jpg', 'https://192.168.1.2/a.jpg']) {
    assert.throws(() => validateImageUrl(url));
  }
});

test('uses safe free-first defaults and validates duration/resolution', () => {
  assert.deepEqual(validateOptions({ prompt: '镜头缓慢推进，保持门店主体稳定' }), {
    prompt: '镜头缓慢推进，保持门店主体稳定', resolution: '480P', duration: 5
  });
  assert.throws(() => validateOptions({ prompt: '短', duration: 5 }));
  assert.throws(() => validateOptions({ prompt: '足够长的提示词', duration: 20 }));
});

test('submits the exact HappyHorse I2V async request and returns task id', async () => {
  let request;
  const result = await createHappyHorseTask({
    imageUrl: 'https://cdn.example.com/shop.jpg',
    prompt: '镜头缓慢推进，保持门店主体稳定',
    env,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, status: 200, json: async () => ({
        output: { task_id: 'task_123', task_status: 'PENDING' }
      }) };
    }
  });
  assert.equal(request.url, env.DASHSCOPE_VIDEO_ENDPOINT);
  assert.equal(request.options.headers.Authorization, 'Bearer test-key-never-real');
  assert.equal(request.options.headers['X-DashScope-Async'], 'enable');
  const body = JSON.parse(request.options.body);
  assert.equal(body.model, 'happyhorse-1.1-i2v');
  assert.deepEqual(body.input.media, [{ type: 'first_frame', url: 'https://cdn.example.com/shop.jpg' }]);
  assert.deepEqual(body.parameters, { resolution: '480P', duration: 5 });
  assert.equal(result.task_id, 'task_123');
});

test('queries task status and exposes the temporary result URL only after success', async () => {
  let requestedUrl = '';
  const result = await getHappyHorseTask({
    taskId: 'task_123',
    env,
    fetchImpl: async (url, options) => {
      requestedUrl = url;
      assert.equal(options.method, 'GET');
      return { ok: true, status: 200, json: async () => ({
        output: { task_status: 'SUCCEEDED', video_url: 'https://video.example.com/result.mp4' }
      }) };
    }
  });
  assert.equal(requestedUrl, 'https://ws-example.cn-beijing.maas.aliyuncs.com/api/v1/tasks/task_123');
  assert.equal(result.task_status, 'SUCCEEDED');
  assert.equal(result.video_url, 'https://video.example.com/result.mp4');
});

test('never sends a request when image URL is invalid', async () => {
  let called = false;
  await assert.rejects(() => createHappyHorseTask({
    imageUrl: 'http://127.0.0.1/image.jpg',
    prompt: '镜头缓慢推进，保持门店主体稳定',
    env,
    fetchImpl: async () => { called = true; }
  }));
  assert.equal(called, false);
});
