import assert from 'node:assert/strict';
import {
  imageDataUrl,
  upscaleImageWithTencentTiia,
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

const tiiaEnv = {
  SN_TENCENT_SECRET_ID: 'test-tencent-secret-id',
  SN_TENCENT_SECRET_KEY: 'test-tencent-secret-key',
  SN_TENCENT_REGION: 'ap-shanghai'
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
  SN_TENCENT_REGION: 'ap-shanghai'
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

const downloaded = await downloadHunyuanVideo({
  url: 'https://bucket.cos.ap-shanghai.myqcloud.com/result.mp4',
  fetchImpl: async (url, options = {}) => {
    assert.equal(url, 'https://bucket.cos.ap-shanghai.myqcloud.com/result.mp4');
    return new Response(Buffer.alloc(2048, 1), {
      status: 200,
      headers: { 'content-type': 'video/mp4' }
    });
  }
});
assert.equal(downloaded.size, 2048);
assert.ok(downloaded.video_data_url.startsWith('data:video/mp4;base64,'));
process.env.SN_DIRECTOR_API_KEY = 'test-tokenhub-key';
process.env.SN_TENCENT_SECRET_ID = 'test-tencent-secret-id';
process.env.SN_TENCENT_SECRET_KEY = 'test-tencent-secret-key';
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
      assert.equal(body.audio_setting.sample_rate, 16000);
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
process.env.SN_TENCENT_TIIA_ENABLED = 'false';
const disabledUpscale = await main({
  httpMethod: 'GET',
  path: '/sn-agent-ai/v1/providers',
  headers: { origin }
});
const disabledBody = JSON.parse(disabledUpscale.body);
assert.equal(disabledBody.providers.upscale.configured, true);
assert.equal(disabledBody.providers.upscale.enabled, false);
assert.match(disabledBody.providers.upscale.reason, /尚未在控制台启用/);
process.env.SN_TENCENT_TIIA_ENABLED = 'true';
const providers = await main({
  httpMethod: 'GET',
  path: '/sn-agent-ai/v1/providers',
  headers: { origin }
});
assert.equal(providers.statusCode, 200);
const providerBody = JSON.parse(providers.body);
assert.equal(providerBody.success, true);
assert.equal(providerBody.providers.upscale.enabled, true);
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
