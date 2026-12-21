import assert from 'node:assert/strict';
import { getAiServiceContract } from '../src/ai-service-client.js';
import { getImageToVideoCapabilities, generateImageToVideoClip } from '../src/image-to-video-client.js';

assert.ok(getAiServiceContract().includes('imageToVideo'));

const config = { aiEndpoint: 'https://sn.example.com' };
const capability = await getImageToVideoCapabilities({
  config,
  fetchImpl: async (url, options) => {
    assert.equal(url, 'https://sn.example.com/v1/capabilities');
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'omit');
    return { ok: true, status: 200, json: async () => ({
      success: true, image_to_video: true, image_to_video_engine: 'wan2.2-ti2v-5b', image_to_video_provider: 'atlas_cloud', video_model_catalog: ['kling-v2.0', 'bytedance/seedance-2.0'], provider_slots: { image_to_video: { configured: true, enabled: true, status: 'configured_adapter_ready_unverified', provider: 'atlas_cloud', model: 'kling-v2.0' } }
    }) };
  }
});
assert.deepEqual(capability, { configured: true, available: true, engine: 'wan2.2-ti2v-5b', reason: null, providerConfigured: true, providerEnabled: true, providerStatus: 'configured_adapter_ready_unverified', provider: 'atlas_cloud', model: 'kling-v2.0', models: ['kling-v2.0', 'bytedance/seedance-2.0'], vramGb: null });

const unavailable = await getImageToVideoCapabilities({
  config: { aiEndpoint: 'https://sn.example.com' },
  fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({
    success: true, image_to_video: false, image_to_video_engine: null, image_to_video_reason: '尚未接入可执行的视频生成适配器', provider_slots: { image_to_video: { configured: false, enabled: false, status: 'awaiting_credentials' } }
  }) })
});
assert.equal(unavailable.available, false);
assert.equal(unavailable.reason, '尚未接入可执行的视频生成适配器');
assert.equal(unavailable.providerConfigured, false);
assert.equal(unavailable.providerEnabled, false);
assert.equal(unavailable.providerStatus, 'awaiting_credentials');


const source = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });
source.name = 'shop.jpg';
const configuredButDisabled = await getImageToVideoCapabilities({
  config,
  fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({
    success: true, image_to_video: false, image_to_video_engine: null,
    provider_slots: { image_to_video: { configured: true, enabled: false, status: 'disabled_by_admin' } }
  }) })
});
assert.equal(configuredButDisabled.configured, true);
assert.equal(configuredButDisabled.available, false);
assert.equal(configuredButDisabled.providerEnabled, false);
await assert.rejects(() => generateImageToVideoClip({
  image: source, prompt: '镜头缓慢推进，保持门店主体稳定', config,
  capabilities: configuredButDisabled, enabled: true,
  fetchImpl: async () => { throw new Error('must not call'); }
}), /尚未启用/);

let request;
let resultRequest;
const testVideoUrl = 'https://bucket.cos.ap-shanghai.myqcloud.com/result.mp4';
const getAccessToken = async () => 'test-cloudbase-session-token';
const mp4Bytes = new Uint8Array(2048);
mp4Bytes.set([0x66, 0x74, 0x79, 0x70], 4);
const fetchVideoResult = async (url) => {
  if (url === testVideoUrl) return { ok: true, headers: { get: () => 'video/mp4' }, blob: async () => new Blob([mp4Bytes], { type: 'video/mp4' }) };
  throw new Error('unexpected video URL: ' + url);
};
const video = await generateImageToVideoClip({
  image: source, prompt: '镜头缓慢推进，保持门店主体稳定', model: 'kling-v2.0', config,
  capabilities: capability, enabled: true, getAccessToken,
  fetchImpl: async (url, options) => {
    request = { url, options };
    if (options.method === 'POST') { assert.equal(JSON.parse(options.body).model, 'kling-v2.0'); return { ok: true, status: 202, json: async () => ({ success: true, task_id: 'job-123', status: 'pending' }) }; }
    if (url.endsWith('/v1/video/jobs/job-123')) return { ok: true, status: 200, json: async () => ({ success: true, status: 'succeeded' }) };
    if (url.endsWith('/v1/video/jobs/job-123/result')) { resultRequest = { url, options }; return { ok: true, status: 200, json: async () => ({ success: true, video_url: testVideoUrl }) }; }
    return fetchVideoResult(url);
  }
});
assert.equal(resultRequest.url, 'https://sn.example.com/v1/video/jobs/job-123/result');
assert.equal(resultRequest.options.method, 'GET');
assert.equal(resultRequest.options.credentials, 'omit');
assert.equal(resultRequest.options.headers.Authorization, 'Bearer test-cloudbase-session-token');
assert.equal(video.type, 'video/mp4');
assert.equal(video.name, 'sn-ai-hero-shot.mp4');

let asyncCalls = [];
const asyncVideo = await generateImageToVideoClip({
  image: source, prompt: '镜头缓慢推进，保持门店主体稳定', config,
  capabilities: capability, enabled: true, getAccessToken, pollIntervalMs: 1000, maxWaitMs: 10000,
  fetchImpl: async (url, options) => {
    asyncCalls.push({ url, method: options.method });
    if (options.method === 'POST') return { ok: true, status: 202, json: async () => ({ job_id: 'job-456', status: 'pending' }) };
    if (url.endsWith('/v1/video/jobs/job-456')) return { ok: true, status: 200, json: async () => ({ status: 'completed' }) };
    if (url.endsWith('/v1/video/jobs/job-456/result')) return { ok: true, status: 200, json: async () => ({ video_url: testVideoUrl }) };
    return fetchVideoResult(url);
  }
});
assert.deepEqual(asyncCalls.slice(0, 3).map(call => call.method), ['POST', 'GET', 'GET']);
assert.equal(asyncCalls[1].url, 'https://sn.example.com/v1/video/jobs/job-456');
assert.equal(asyncCalls[2].url, 'https://sn.example.com/v1/video/jobs/job-456/result');
assert.equal(asyncVideo.type, 'video/mp4');

await assert.rejects(() => generateImageToVideoClip({
  image: source, prompt: '镜头缓慢推进，保持门店主体稳定', config,
  capabilities: capability, enabled: true, getAccessToken, pollIntervalMs: 1000, maxWaitMs: 5000,
  fetchImpl: async (url, options) => {
    if (options.method === 'POST') return { ok: true, status: 202, json: async () => ({ task_id: 'job-err-1' }) };
    return { ok: true, status: 200, json: async () => ({ status: 'failed', error: { message: '资源不足，请稍后重试' } }) };
  }
}), /资源不足，请稍后重试/);

await assert.rejects(() => generateImageToVideoClip({
  image: source, prompt: '太短', config, capabilities: capability, enabled: true,
  fetchImpl: async () => { throw new Error('must not call'); }
}), /至少需要8个字符/);
await assert.rejects(() => generateImageToVideoClip({
  image: source, prompt: '镜头缓慢推进，保持门店主体稳定', config,
  capabilities: unavailable, enabled: true, fetchImpl: async () => { throw new Error('must not call'); }
}), /尚未启用/);


import { readFileSync } from 'node:fs';
import { selectImageToVideoHeroShot, buildImageToVideoPrompt } from '../src/image-to-video-director.js';

const mainSource = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const htmlSource = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
assert.match(mainSource, /getImageToVideoCapabilities/);
assert.match(mainSource, /generateImageToVideoClip/);
const nativeSaverSource = readFileSync(new URL('../scripts/install-android-media-saver.mjs', import.meta.url), 'utf8');
const androidSaverSource = readFileSync(new URL('../src/android-media-saver.js', import.meta.url), 'utf8');
const imageToVideoSource = readFileSync(new URL('../src/image-to-video-client.js', import.meta.url), 'utf8');
assert.match(nativeSaverSource, /downloadVideoToCache/);
assert.match(nativeSaverSource, /isTrustedCosUrl/);
assert.match(nativeSaverSource, /host\.endsWith\(\"\.atlascloud\.ai\"\)/);
assert.match(nativeSaverSource, /80L \* 1024L \* 1024L/);
assert.match(nativeSaverSource, /deleteCachedVideo/);
assert.match(androidSaverSource, /Capacitor\.convertFileSrc\(path\)/);
assert.match(androidSaverSource, /MediaSaver\.deleteCachedVideo/);
assert.match(imageToVideoSource, /downloadTencentVideoBlob/);
assert.match(imageToVideoSource, /signature\[7\] !== 0x70/);
assert.doesNotMatch(mainSource, /sn-image-motion-optin/, 'AI motion generation must not require a merchant opt-in');
assert.match(mainSource, /enabled:\s*true/);
assert.match(mainSource, /selectImageToVideoShots/);
assert.match(mainSource, /maxShots:\s*Math\.min\(capabilities\.provider === 'atlas_cloud' \? 5 : 3, selectedFiles\.length\)/);
assert.match(mainSource, /selectedFiles\[candidate\.fileIndex\]\s*=\s*acceptedVideoFile/);
assert.match(mainSource, /auditGeneratedVideoClip\(candidate\.file, acceptedVideoFile, candidate\.shot, \{ signal: controller\.signal \}\)/);
assert.match(mainSource, /自动修正一次/);
assert.match(mainSource, /retryAudit\.quality\?\.pass === true/);
assert.match(mainSource, /保留商家原始照片/);
assert.match(mainSource, /for \(let index = 0; index < dynamicShots\.length; index \+= 1\)/);
assert.match(mainSource, /16 \* 60 \* 1000/, 'outer image-to-video timeout must not cancel the 15-minute GPU job polling window');
assert.match(mainSource, /不会把本地运镜冒充成 AI 视频/);
assert.doesNotMatch(htmlSource, /id="sn-image-motion-optin"/, 'Merchant should not need to enable AI motion manually');
assert.match(htmlSource, /自动挑选最多3个关键镜头/);
const heroShot = selectImageToVideoHeroShot({
  files: [source, { name: 'shop.mp4', type: 'video/mp4' }],
  orderedAssignments: [{ fileIndex: 0, shotIndex: 0 }, { fileIndex: 1, shotIndex: 1 }],
  shotPlan: [{ role: '门店外观', story_beat: 'hook', caption: '门店开场' }, { role: '店内视频', story_beat: 'detail' }]
});
assert.equal(heroShot?.fileIndex, 0);
assert.match(buildImageToVideoPrompt({ shot: heroShot.shot, industry: '餐饮探店' }), /保持/);

console.log('Image-to-video client and SN integration tests passed');
