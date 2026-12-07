import assert from 'node:assert/strict';
import {
  imageDataUrl,
  upscaleImageWithTokenHub,
  submitHunyuanImageToVideo,
  describeHunyuanImageToVideo,
  downloadHunyuanVideo
} from '../backend/cloudbase-ai/tencent-media.js';
import { main } from '../backend/cloudbase-ai/index.js';

const image = 'data:image/jpeg;base64,' + Buffer.from('fake-jpeg').toString('base64');
assert.equal(imageDataUrl(image).mime, 'image/jpeg');
assert.throws(() => imageDataUrl('https://example.com/image.jpg'), /Base64/);

let upscaleCalls = 0;
const enhanced = await upscaleImageWithTokenHub({
  dataUrl: image,
  apiKey: 'test-tokenhub-key',
  fetchImpl: async (url, options) => {
    upscaleCalls++;
    if (url.endsWith('/wand/tool/image-super-resolution')) {
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Authorization, 'Bearer test-tokenhub-key');
      const body = JSON.parse(options.body);
      assert.equal(body.mode, 'percent');
      assert.equal(body.percent, 2);
      assert.match(body.image_url, /^data:image\/jpeg;base64,/);
      return new Response(JSON.stringify({ task_id: 'task_123456', status: 'queued' }), { status: 200 });
    }
    if (url.endsWith('/tasks/task_123456')) {
      return new Response(JSON.stringify({
        task_id: 'task_123456',
        status: 'completed',
        output: { file_url: 'https://bucket.cos.ap-shanghai.myqcloud.com/enhanced.png' }
      }), { status: 200 });
    }
    if (url.startsWith('https://bucket.cos.ap-shanghai.myqcloud.com/')) {
      return new Response(Buffer.from([0x89, 0x50, 0x4e, 0x47]), {
        status: 200,
        headers: { 'content-type': 'image/png' }
      });
    }
    throw new Error('Unexpected TokenHub URL: ' + url);
  }
});
assert.equal(upscaleCalls, 3);
assert.match(enhanced.dataUrl, /^data:image\/png;base64,/);

let videoAction = '';
const videoEnv = { TENCENTCLOUD_SECRET_ID: 'test-secret-id', TENCENTCLOUD_SECRET_KEY: 'test-secret-key', TENCENTCLOUD_REGION: 'ap-shanghai' };
const submitted = await submitHunyuanImageToVideo({
  dataUrl: image,
  prompt: '镜头缓慢推进，门头灯光自然亮起',
  env: videoEnv,
  fetchImpl: async (url, options) => {
    videoAction = options.headers['X-TC-Action'];
    assert.match(options.headers.Authorization, /^TC3-HMAC-SHA256 Credential=test-secret-id\//);
    assert.equal(options.headers['X-TC-Region'], 'ap-shanghai');
    const body = JSON.parse(options.body);
    assert.ok(body.Image.Base64);
    assert.equal(body.Prompt, '镜头缓慢推进，门头灯光自然亮起');
    return new Response(JSON.stringify({ Response: { JobId: '1234567890123456789', RequestId: 'request-1' } }), { status: 200 });
  }
});
assert.equal(videoAction, 'SubmitImageToVideoGeneralJob');
assert.equal(submitted.job_id, '1234567890123456789');

const status = await describeHunyuanImageToVideo({
  jobId: submitted.job_id,
  env: videoEnv,
  fetchImpl: async (url, options) => {
    assert.equal(options.headers['X-TC-Action'], 'DescribeImageToVideoGeneralJob');
    return new Response(JSON.stringify({ Response: { Status: 'RUN' } }), { status: 200 });
  }
});
assert.equal(status.status, 'running');

const downloaded = await downloadHunyuanVideo({
  jobId: submitted.job_id,
  env: videoEnv,
  fetchImpl: async (url, options) => {
    if (options.headers?.['X-TC-Action'] === 'DescribeImageToVideoGeneralJob') {
      return new Response(JSON.stringify({
        Response: { Status: 'DONE', ResultVideoUrl: 'https://bucket.cos.ap-shanghai.myqcloud.com/result.mp4' }
      }), { status: 200 });
    }
    return new Response(Buffer.alloc(2048, 1), {
      status: 200,
      headers: { 'content-type': 'video/mp4' }
    });
  }
});
assert.equal(downloaded.size, 2048);
assert.match(downloaded.video_data_url, /^data:video\/mp4;base64,/);

const origin = 'https://a674341702-sudo.github.io';
const providers = await main({
  httpMethod: 'GET',
  path: '/sn-agent-ai/v1/providers',
  headers: { origin }
});
assert.equal(providers.statusCode, 200);
const providerBody = JSON.parse(providers.body);
assert.equal(providerBody.success, true);
assert.ok('upscale' in providerBody.providers);

const capabilities = await main({
  httpMethod: 'GET',
  path: '/sn-agent-ai/v1/capabilities',
  headers: { origin }
});
assert.equal(capabilities.statusCode, 200);
assert.equal(JSON.parse(capabilities.body).success, true);

console.log('Tencent Cloud media gateway tests passed.');
