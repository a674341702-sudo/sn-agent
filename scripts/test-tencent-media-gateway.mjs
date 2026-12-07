import assert from 'node:assert/strict';
import {
  imageDataUrl,
  upscaleImageWithTencentTiia,
  submitHunyuanImageToVideo,
  describeHunyuanImageToVideo,
  downloadHunyuanVideo,
  getTencentVoiceCatalog,
  synthesizeTencentTts
} from '../backend/cloudbase-ai/tencent-media.js';
import { main } from '../backend/cloudbase-ai/index.js';

const image = 'data:image/jpeg;base64,' + Buffer.from('fake-jpeg').toString('base64');
assert.equal(imageDataUrl(image).mime, 'image/jpeg');
assert.throws(() => imageDataUrl('https://example.com/image.jpg'), /Base64/);

const tiiaEnv = {
  SN_TENCENT_SECRET_ID: 'test-tencent-secret-id',
  SN_TENCENT_SECRET_KEY: 'test-tencent-secret-key',
  SN_TENCENT_REGION: 'ap-guangzhou'
};
let tiiaAction = '';
const enhanced = await upscaleImageWithTencentTiia({
  dataUrl: image,
  env: tiiaEnv,
  fetchImpl: async (url, options) => {
    assert.equal(url, 'https://tiia.tencentcloudapi.com/');
    assert.equal(options.method, 'POST');
    tiiaAction = options.headers['X-TC-Action'];
    assert.equal(tiiaAction, 'EnhanceImage');
    assert.equal(options.headers['X-TC-Version'], '2019-05-29');
    assert.equal(options.headers['X-TC-Region'], 'ap-shanghai');
    assert.ok(options.headers.Authorization.startsWith('TC3-HMAC-SHA256 Credential=test-tencent-secret-id/'));
    const body = JSON.parse(options.body);
    assert.equal(body.ImageBase64, Buffer.from('fake-jpeg').toString('base64'));
    return new Response(JSON.stringify({
      Response: { EnhancedImage: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64'), RequestId: 'tiia-request-1' }
    }), { status: 200 });
  }
});
assert.equal(tiiaAction, 'EnhanceImage');
assert.ok(enhanced.dataUrl.startsWith('data:image/png;base64,'));

let videoSubmitted = false;
const videoEnv = {
  SN_TENCENT_SECRET_ID: 'test-tencent-secret-id',
  SN_TENCENT_SECRET_KEY: 'test-tencent-secret-key',
  SN_TENCENT_REGION: 'ap-guangzhou'
};
const videoTaskId = '1355169569101660160';
const submitted = await submitHunyuanImageToVideo({
  dataUrl: image,
  prompt: '镜头缓慢推进，门头灯光自然亮起',
  env: videoEnv,
  fetchImpl: async (url, options) => {
    assert.equal(url, 'https://vclm.tencentcloudapi.com/');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['X-TC-Action'], 'SubmitImageToVideoGeneralJob');
    assert.equal(options.headers['X-TC-Version'], '2024-05-23');
    assert.ok(options.headers.Authorization.startsWith('TC3-HMAC-SHA256 Credential=test-tencent-secret-id/'));
    const body = JSON.parse(options.body);
    assert.equal(body.Prompt, '镜头缓慢推进，门头灯光自然亮起');
    assert.equal(body.Resolution, '720p');
    assert.equal(body.Fps, 24);
    assert.equal(body.LogoAdd, 1);
    assert.equal(body.Image.Base64, Buffer.from('fake-jpeg').toString('base64'));
    videoSubmitted = true;
    return new Response(JSON.stringify({ Response: { JobId: videoTaskId, RequestId: 'request-1' } }), { status: 200 });
  }
});
assert.equal(videoSubmitted, true);
assert.equal(submitted.task_id, videoTaskId);

const status = await describeHunyuanImageToVideo({
  jobId: submitted.task_id,
  env: videoEnv,
  fetchImpl: async (url, options) => {
    assert.equal(url, 'https://vclm.tencentcloudapi.com/');
    assert.equal(options.headers['X-TC-Action'], 'DescribeImageToVideoGeneralJob');
    assert.equal(options.headers['X-TC-Version'], '2024-05-23');
    assert.equal(JSON.parse(options.body).JobId, videoTaskId);
    return new Response(JSON.stringify({ Response: { Status: 'RUN', ResultVideoUrl: '' } }), { status: 200 });
  }
});
assert.equal(status.status, 'running');

// When VCLM reports resource exhaustion, verify the TokenHub Hunyuan fallback.
const fallback = await submitHunyuanImageToVideo({
  dataUrl: image,
  prompt: '镜头自然推进，保持招牌文字不变',
  env: {
    SN_TENCENT_SECRET_ID: 'test-tencent-secret-id',
    SN_TENCENT_SECRET_KEY: 'test-tencent-secret-key',
    SN_AI_API_KEY: 'test-tokenhub-key'
  },
  apiKey: 'test-tokenhub-key',
  fetchImpl: async (url, options) => {
    if (url === 'https://vclm.tencentcloudapi.com/') {
      return new Response(JSON.stringify({
        Response: { Error: { Code: 'FailedOperation.ResourceInsufficient', Message: '资源不足' } }
      }), { status: 200 });
    }
    assert.ok(url.endsWith('/wand/hunyuan-video/generation'));
    assert.equal(options.headers.Authorization, 'Bearer test-tokenhub-key');
    assert.equal(JSON.parse(options.body).model, 'hy-video-v1.5');
    return new Response(JSON.stringify({ task_id: 'fallback-task-123456' }), { status: 200 });
  }
});
assert.equal(fallback.task_id, 'th_fallback-task-123456');
const fallbackStatus = await describeHunyuanImageToVideo({
  jobId: fallback.task_id,
  apiKey: 'test-tokenhub-key',
  fetchImpl: async (url, options) => {
    assert.ok(url.endsWith('/wand/hunyuan-video/tasks/fallback-task-123456'));
    return new Response(JSON.stringify({ status: 'running' }), { status: 200 });
  }
});
assert.equal(fallbackStatus.status, 'running');

// TokenHub-only installations must expose and use Hunyuan video without
// requiring a separate Tencent VCLM SecretId/SecretKey pair.
const tokenHubOnly = await submitHunyuanImageToVideo({
  dataUrl: image,
  prompt: '缓慢推进，突出门店真实环境',
  env: { SN_AI_API_KEY: 'tokenhub-only-key' },
  fetchImpl: async (url, options) => {
    assert.ok(url.endsWith('/wand/hunyuan-video/generation'));
    assert.equal(options.headers.Authorization, 'Bearer tokenhub-only-key');
    const request = JSON.parse(options.body);
    assert.equal(request.model, 'hy-video-v1.5');
    assert.ok(request.image.startsWith('data:image/jpeg;base64,'));
    return new Response(JSON.stringify({ task_id: 'tokenhub-only-task-123' }), { status: 200 });
  }
});
assert.equal(tokenHubOnly.task_id, 'th_tokenhub-only-task-123');
assert.match(tokenHubOnly.fallback_reason, /未配置独立 VCLM 凭证/);

// A TokenHub model entitlement failure must be reported as an actionable
// console permission issue rather than a generic upstream failure.
await assert.rejects(() => submitHunyuanImageToVideo({
  dataUrl: image,
  prompt: '缓慢推进，突出门店真实环境',
  env: { SN_AI_API_KEY: 'tokenhub-only-key' },
  fetchImpl: async () => new Response(JSON.stringify({
    error: { message: 'model not in allowed list' }
  }), { status: 403 })
}), /未向当前 API Key 开通 hy-video-v1.5 视觉模型权限/);

const downloaded = await downloadHunyuanVideo({
  url: 'https://bucket.cos.ap-shanghai.myqcloud.com/result.mp4',
  fetchImpl: async () => { throw new Error('CloudBase must return the signed COS URL without buffering MP4'); }
});
assert.equal(downloaded.video_url, 'https://bucket.cos.ap-shanghai.myqcloud.com/result.mp4');
process.env.SN_DIRECTOR_API_KEY = 'test-tokenhub-key';
process.env.SN_TENCENT_SECRET_ID = 'test-tencent-secret-id';
process.env.SN_TENCENT_SECRET_KEY = 'test-tencent-secret-key';
const narration = '门店环境优雅，招牌菜品新鲜。'.repeat(12);
let ttsCalls = 0;
const tts = await synthesizeTencentTts({
  text: narration,
  voice: 'xiaozhi_zh_f_warm',
  env: {
    SN_TENCENT_SECRET_ID: 'test-tencent-secret-id',
    SN_TENCENT_SECRET_KEY: 'test-tencent-secret-key',
    SN_TENCENT_TTS_REGION: 'ap-shanghai'
  },
  fetchImpl: async (url, options = {}) => {
    ttsCalls++;
    assert.equal(url, 'https://tts.tencentcloudapi.com/');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['X-TC-Action'], 'TextToVoice');
    assert.equal(options.headers['X-TC-Version'], '2019-08-23');
    const body = JSON.parse(options.body);
    assert.ok(body.Text.length <= 140);
    assert.equal(body.SampleRate, 16000);
    assert.equal(body.Codec, 'mp3');
    return new Response(JSON.stringify({
      Response: { Audio: Buffer.alloc(2048, 2).toString('base64'), RequestId: 'tts-request-' + ttsCalls }
    }), { status: 200 });
  }
});
assert.equal(tts.success, true);
assert.equal(tts.audio_data_urls.length, ttsCalls);
assert.ok(ttsCalls >= 2, 'long narration should be split into Tencent TTS chunks');
assert.ok(getTencentVoiceCatalog().some(voice => voice.id === 'xiaozhi_zh_f_warm'));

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
assert.equal(providerBody.providers.tts.enabled, true);

// TokenHub API Key alone is sufficient to expose the Hunyuan video route;
// direct VCLM credentials are optional and must not gate this capability.
const savedSecretId = process.env.SN_TENCENT_SECRET_ID;
const savedSecretKey = process.env.SN_TENCENT_SECRET_KEY;
delete process.env.SN_TENCENT_SECRET_ID;
delete process.env.SN_TENCENT_SECRET_KEY;
const tokenHubOnlyProviders = await main({
  httpMethod: 'GET',
  path: '/sn-agent-ai/v1/providers',
  headers: { origin }
});
assert.equal(tokenHubOnlyProviders.statusCode, 200);
assert.equal(JSON.parse(tokenHubOnlyProviders.body).providers.image_to_video.enabled, true);
const tokenHubOnlyCapabilities = await main({
  httpMethod: 'GET',
  path: '/sn-agent-ai/v1/capabilities',
  headers: { origin }
});
assert.equal(JSON.parse(tokenHubOnlyCapabilities.body).provider_slots.image_to_video.enabled, true);
process.env.SN_TENCENT_SECRET_ID = savedSecretId;
process.env.SN_TENCENT_SECRET_KEY = savedSecretKey;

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
