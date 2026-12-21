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

// VCLM resource exhaustion must surface a safe local-motion fallback; never call an unapproved TokenHub video model.
await assert.rejects(
  () => submitHunyuanImageToVideo({
    dataUrl: image,
    prompt: '镜头自然推进，保持招牌文字不变',
    env: {
      SN_TENCENT_SECRET_ID: 'test-tencent-secret-id',
      SN_TENCENT_SECRET_KEY: 'test-tencent-secret-key'
    },
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://vclm.tencentcloudapi.com/');
      assert.equal(options.headers['X-TC-Action'], 'SubmitImageToVideoGeneralJob');
      return new Response(JSON.stringify({
        Response: { Error: { Code: 'FailedOperation.ResourceInsufficient', Message: '资源不足' } }
      }), { status: 200 });
    }
  }),
  /当前资源不足，已保留本地运镜方案/
);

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


process.env.CLOUDBASE_ENV_ID = 'sn-test-env';
process.env.SN_VIDEO_JOB_TOKEN_SECRET = 'test-video-job-signing-secret';
const previousGlobalFetch = global.fetch;
let vclmDescribeCalls = 0;
global.fetch = async (url, options = {}) => {
  if (String(url).includes('/auth/v1/user/me')) {
    const bearer = String(options.headers?.Authorization || '').split(' ').slice(1).join(' ');
    return new Response(JSON.stringify({ sub: bearer === 'user-a-session' ? 'user-a' : 'user-b' }), { status: 200 });
  }
  if (url === 'https://vclm.tencentcloudapi.com/') {
    const action = options.headers?.['X-TC-Action'];
    if (action === 'SubmitImageToVideoGeneralJob') {
      return new Response(JSON.stringify({ Response: { JobId: videoTaskId, RequestId: 'route-submit-request' } }), { status: 200 });
    }
    if (action === 'DescribeImageToVideoGeneralJob') {
      vclmDescribeCalls++;
      return new Response(JSON.stringify({ Response: { Status: 'RUN', RequestId: 'route-status-request' } }), { status: 200 });
    }
  }
  if (url === 'https://api.atlascloud.ai/api/v1/model/uploadMedia') {
    assert.equal(options.headers.Authorization, 'Bearer test-atlas-key');
    assert.ok(options.body.get('file'));
    return new Response(JSON.stringify({ url: 'https://media.atlascloud.ai/source.jpg' }), { status: 200 });
  }
  if (url === 'https://api.atlascloud.ai/api/v1/model/generateVideo') {
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'kling-v2.0');
    assert.equal(body.image_url, 'https://media.atlascloud.ai/source.jpg');
    return new Response(JSON.stringify({ data: { id: 'atlas-prediction-123' } }), { status: 200 });
  }
  if (url === 'https://api.atlascloud.ai/api/v1/model/prediction/atlas-prediction-123') {
    const completed = String(options.headers?.['x-test-completed'] || '') === 'true';
    return new Response(JSON.stringify({
      data: { id: 'atlas-prediction-123', status: completed ? 'completed' : 'processing',
        outputs: completed ? ['https://cdn.atlascloud.ai/sn-result.mp4'] : [] }
    }), { status: 200 });
  }
  throw new Error('Unexpected fetch in video job ownership test: ' + url);
};
const routeEvent = (method, path, bearer, body, ip) => ({
  httpMethod: method,
  path,
  headers: { authorization: 'Bearer ' + bearer, 'x-forwarded-for': ip, origin },
  ...(body === undefined ? {} : { body: JSON.stringify(body) })
});
const submitResponse = await main(routeEvent(
  'POST',
  '/sn-agent-ai/v1/video/generate',
  'user-a-session',
  { image_data_url: image, prompt: '镜头缓慢推进，保持门头文字清晰' },
  '198.51.100.181'
));
assert.equal(submitResponse.statusCode, 202, 'authenticated users should be able to submit a Hunyuan video job');
const issuedJobToken = JSON.parse(submitResponse.body).job_id;
assert.ok(issuedJobToken && issuedJobToken !== videoTaskId, 'the provider JobId must be wrapped in a signed user-bound token');
assert.ok(!issuedJobToken.includes(videoTaskId), 'the raw Tencent JobId must not be exposed to clients');
const crossUserResponse = await main(routeEvent(
  'GET',
  '/sn-agent-ai/v1/video/jobs/' + issuedJobToken,
  'user-b-session',
  undefined,
  '198.51.100.182'
));
assert.equal(crossUserResponse.statusCode, 404, 'a different CloudBase user must not access another user video job');
assert.equal(vclmDescribeCalls, 0, 'cross-user job access must be rejected before calling Tencent');
const tamperedToken = issuedJobToken.slice(0, -1) + (issuedJobToken.endsWith('a') ? 'b' : 'a');
const tamperedResponse = await main(routeEvent(
  'GET',
  '/sn-agent-ai/v1/video/jobs/' + tamperedToken,
  'user-a-session',
  undefined,
  '198.51.100.183'
));
assert.equal(tamperedResponse.statusCode, 404, 'tampered job tokens must be rejected');
assert.equal(vclmDescribeCalls, 0, 'tampered tokens must not trigger Tencent task queries');
const ownerResponse = await main(routeEvent(
  'GET',
  '/sn-agent-ai/v1/video/jobs/' + issuedJobToken,
  'user-a-session',
  undefined,
  '198.51.100.184'
));
assert.equal(ownerResponse.statusCode, 200, 'the job owner should be able to query their own task');
assert.equal(JSON.parse(ownerResponse.body).status, 'running');
assert.equal(vclmDescribeCalls, 1, 'only the authenticated owner may query Tencent');

// Atlas Cloud is selected only after its server-side credentials/model are configured.
process.env.SN_ATLAS_API_KEY = 'test-atlas-key';
process.env.SN_ATLAS_VIDEO_MODEL = 'kling-v2.0';
process.env.SN_ATLAS_VIDEO_MODELS = 'kling-v2.0,bytedance/seedance-2.0';
process.env.SN_VIDEO_PROVIDER = 'atlas_cloud';
const atlasSubmit = await main(routeEvent(
  'POST', '/sn-agent-ai/v1/video/generate', 'user-a-session',
  { image_data_url: image, prompt: '镜头缓慢推进，保持商家门头和商品外观真实', model: 'kling-v2.0' },
  '198.51.100.185'
));
assert.equal(atlasSubmit.statusCode, 202);
const atlasJobToken = JSON.parse(atlasSubmit.body).job_id;
assert.ok(atlasJobToken && !atlasJobToken.includes('atlas-prediction-123'), 'Atlas prediction IDs must remain behind signed user-bound tokens');
assert.equal(JSON.parse(atlasSubmit.body).provider, 'Atlas Cloud');
const atlasStatus = await main(routeEvent(
  'GET', '/sn-agent-ai/v1/video/jobs/' + atlasJobToken, 'user-a-session', undefined, '198.51.100.186'
));
assert.equal(atlasStatus.statusCode, 200);
assert.equal(JSON.parse(atlasStatus.body).status, 'running');
const originalFetch = global.fetch;
global.fetch = async (url, options = {}) => {
  if (String(url).includes('/auth/v1/user/me')) return new Response(JSON.stringify({ sub: 'user-a' }), { status: 200 });
  if (url === 'https://api.atlascloud.ai/api/v1/model/prediction/atlas-prediction-123') {
    return new Response(JSON.stringify({ data: { status: 'completed', outputs: ['https://cdn.atlascloud.ai/sn-result.mp4'] } }), { status: 200 });
  }
  throw new Error('Unexpected fetch for Atlas result: ' + url);
};
const atlasResult = await main(routeEvent(
  'GET', '/sn-agent-ai/v1/video/jobs/' + atlasJobToken + '/result', 'user-a-session', undefined, '198.51.100.187'
));
assert.equal(atlasResult.statusCode, 200);
assert.equal(JSON.parse(atlasResult.body).video_url, 'https://cdn.atlascloud.ai/sn-result.mp4');
global.fetch = originalFetch;

// The new CloudBase multimodal route uses only server-side vision credentials.
process.env.SN_VISION_API_KEY = 'test-vision-key';
process.env.SN_VISION_BASE_URL = 'https://vision.example/v1';
process.env.SN_VISION_MODEL = 'test-vision-model';
process.env.SN_VISION_PROVIDER = 'test-vision';
const visionCapabilities = await main(routeEvent('GET', '/sn-agent-ai/v1/capabilities', 'user-a-session', undefined, '198.51.100.189'));
assert.equal(visionCapabilities.statusCode, 200);
assert.equal(JSON.parse(visionCapabilities.body).video_vision, true);
assert.equal(JSON.parse(visionCapabilities.body).provider_slots.vision_analysis.model, 'test-vision-model');
global.fetch = async (url, options = {}) => {
  if (String(url).includes('/auth/v1/user/me')) {
    return new Response(JSON.stringify({ sub: 'user-a' }), { status: 200 });
  }
  if (url === 'https://vision.example/v1/chat/completions') {
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'test-vision-model');
    assert.equal(body.messages[1].content.filter(item => item.type === 'image_url').length, 3);
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        quality: {
          score: 89, pass: true, identity_preserved: true,
          motion_natural: true, background_consistent: true,
          issues: [], retry_prompt: ''
        }
      }) } }]
    }), { status: 200 });
  }
  throw new Error('Unexpected fetch in CloudBase vision route test: ' + url);
};
const visionResponse = await main(routeEvent(
  'POST', '/sn-agent-ai/v1/video/vision', 'user-a-session',
  {
    task: 'generated_clip_quality',
    source_image_data_url: image,
    keyframes: [image, image],
    timestamps_seconds: [0.2, 1.4],
    duration_seconds: 2,
    shot_context: { role: '酒店客房展示', motion: 'pan_left_to_right' }
  },
  '198.51.100.188'
));
assert.equal(visionResponse.statusCode, 200);
assert.equal(JSON.parse(visionResponse.body).quality.pass, true);
global.fetch = originalFetch;
global.fetch = previousGlobalFetch;

console.log('Tencent Cloud media gateway tests passed.');
