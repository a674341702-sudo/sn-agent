import assert from 'node:assert/strict';
import {
  imageDataUrl,
  upscaleImageWithTokenHub,
  submitHunyuanImageToVideo,
  describeHunyuanImageToVideo,
  downloadHunyuanVideo,
  getTenlaiVoiceCatalog,
  synthesizeTenlaiTts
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

let videoSubmitted = false;
const videoEnv = { SN_DIRECTOR_API_KEY: 'test-tokenhub-key' };
const videoTaskId = '251435731-WandVideo-05c42d57d3a74c1fa39d56ff59b31e20';
const submitted = await submitHunyuanImageToVideo({
  dataUrl: image,
  prompt: '镜头缓慢推进，门头灯光自然亮起',
  env: videoEnv,
  apiKey: 'test-tokenhub-key',
  fetchImpl: async (url, options) => {
    assert.ok(url.endsWith('/wand/hunyuan-video/generation'));
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer test-tokenhub-key');
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'hy-video-v1.5');
    assert.equal(body.prompt, '镜头缓慢推进，门头灯光自然亮起');
    assert.match(body.image, /^data:image\/jpeg;base64,/);
    videoSubmitted = true;
    return new Response(JSON.stringify({ task_id: videoTaskId, request_id: 'request-1' }), { status: 200 });
  }
});
assert.equal(videoSubmitted, true);
assert.equal(submitted.job_id, videoTaskId);

const status = await describeHunyuanImageToVideo({
  jobId: submitted.job_id,
  apiKey: 'test-tokenhub-key',
  fetchImpl: async (url, options) => {
    assert.ok(url.endsWith('/wand/hunyuan-video/tasks/' + videoTaskId));
    assert.equal(options.headers.Authorization, 'Bearer test-tokenhub-key');
    return new Response(JSON.stringify({ task_id: videoTaskId, status: 'running' }), { status: 200 });
  }
});
assert.equal(status.status, 'running');

const downloaded = await downloadHunyuanVideo({
  jobId: submitted.job_id,
  apiKey: 'test-tokenhub-key',
  fetchImpl: async (url, options = {}) => {
    if (url.endsWith('/wand/hunyuan-video/tasks/' + videoTaskId)) {
      return new Response(JSON.stringify({
        task_id: videoTaskId,
        status: 'succeeded',
        videos: [{ url: 'https://bucket.cos.ap-shanghai.myqcloud.com/result.mp4' }]
      }), { status: 200 });
    }
    return new Response(Buffer.alloc(2048, 1), {
      status: 200,
      headers: { 'content-type': 'video/mp4' }
    });
  }
});
assert.equal(downloaded.video_url, 'https://bucket.cos.ap-shanghai.myqcloud.com/result.mp4');
process.env.SN_DIRECTOR_API_KEY = 'test-tokenhub-key';
const narration = '门店环境优雅，招牌菜品新鲜。'.repeat(12);
let ttsCalls = 0;
const tts = await synthesizeTenlaiTts({
  text: narration,
  voice: 'xiaozhi_zh_f_warm',
  apiKey: 'test-tokenhub-key',
  fetchImpl: async (url, options = {}) => {
    if (url.endsWith('/tenlai/ttsproxy/text_to_voice')) {
      ttsCalls++;
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Authorization, 'Bearer test-tokenhub-key');
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'tenlai-tts-v1.0');
      assert.equal(body.voice_setting.voice_id, 502001);
      assert.ok([...body.text].length <= 95);
      return new Response(JSON.stringify({
        status: 'completed',
        data: { audio_url: 'https://bucket.cos.ap-shanghai.myqcloud.com/voice.mp3' }
      }), { status: 200 });
    }
    return new Response(Buffer.alloc(2048, 2), {
      status: 200,
      headers: { 'content-type': 'audio/mpeg' }
    });
  }
});
assert.equal(tts.success, true);
assert.equal(tts.audio_data_urls.length, ttsCalls);
assert.ok(ttsCalls >= 2, 'long narration should be split under the Tenlai 100-character limit');
assert.ok(getTenlaiVoiceCatalog().some(voice => voice.id === 'xiaozhi_zh_f_warm'));

const origin = 'https://a674341702-sudo.github.io';
process.env.SN_IMAGE_UPSCALE_ENABLED = 'false';
const restrictedProviders = await main({
  httpMethod: 'GET',
  path: '/sn-agent-ai/v1/providers',
  headers: { origin }
});
const restrictedBody = JSON.parse(restrictedProviders.body);
assert.equal(restrictedBody.providers.upscale.configured, true);
assert.equal(restrictedBody.providers.upscale.enabled, false);
assert.match(restrictedBody.providers.upscale.reason, /未授权/);
process.env.SN_IMAGE_UPSCALE_ENABLED = 'true';
const providers = await main({
  httpMethod: 'GET',
  path: '/sn-agent-ai/v1/providers',
  headers: { origin }
});
assert.equal(providers.statusCode, 200);
const providerBody = JSON.parse(providers.body);
assert.equal(providerBody.success, true);
assert.ok('upscale' in providerBody.providers);
assert.equal(providerBody.providers.tts.enabled, true);

const voices = await main({ httpMethod: 'GET', path: '/sn-agent-ai/v1/voices', headers: { origin } });
assert.equal(voices.statusCode, 200);
assert.equal(JSON.parse(voices.body).voices.length, 6);

const capabilities = await main({
  httpMethod: 'GET',
  path: '/sn-agent-ai/v1/capabilities',
  headers: { origin }
});
assert.equal(capabilities.statusCode, 200);
assert.equal(JSON.parse(capabilities.body).success, true);

console.log('Tencent Cloud media gateway tests passed.');
