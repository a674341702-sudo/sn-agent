import assert from 'node:assert/strict';
import { getRemoteTtsEndpoint } from '../src/tts/remote-tts-client.js';
import {
  getAiServiceBaseUrl,
  getAiServiceUrl,
  getDedicatedAiServiceUrl,
  getAiServiceContract,
  requestAiServiceJson,
  getAiProviderRegistry,
  getAiCapabilities
} from '../src/ai-service-client.js';

assert.equal(getAiServiceBaseUrl({ aiEndpoint: 'https://ai.example.com/' }), 'https://ai.example.com');
assert.equal(getAiServiceBaseUrl({ ttsEndpoint: 'https://legacy.example.com' }), 'https://legacy.example.com');
assert.equal(getAiServiceBaseUrl({}), '');
assert.equal(getAiServiceUrl('director', { directorEndpoint: 'https://director-only.example.com' }), 'https://director-only.example.com/v1/director/generate');
assert.equal(getDedicatedAiServiceUrl('director', { directorEndpoint: 'https://director-only.example.com' }), 'https://director-only.example.com/v1/director/generate');
globalThis.XIAOZHI_CONFIG = { aiEndpoint: 'https://ai.example.com/' };
assert.equal(getRemoteTtsEndpoint(), 'https://ai.example.com');
globalThis.XIAOZHI_CONFIG = { ttsEndpoint: 'https://legacy.example.com/' };
assert.equal(getRemoteTtsEndpoint(), 'https://legacy.example.com');
globalThis.XIAOZHI_CONFIG = { aiEndpoint: 'https://director.example.com', ttsEndpoint: 'https://tts.example.com' };
assert.equal(getAiServiceUrl('director'), 'https://director.example.com/v1/director/generate');
assert.equal(getAiServiceUrl('tts'), 'https://tts.example.com/v1/tts');
assert.equal(getAiServiceUrl('capabilities'), 'https://director.example.com/v1/capabilities');
assert.equal(getAiServiceUrl('imageToVideo', { aiEndpoint: 'https://director.example.com' }), 'https://director.example.com/v1/video/generate');
assert.equal(getAiServiceUrl('videoJob', { aiEndpoint: 'https://director.example.com' }), 'https://director.example.com/v1/video/jobs/{job_id}');
assert.equal(getAiServiceUrl('videoResult', { aiEndpoint: 'https://director.example.com' }), 'https://director.example.com/v1/video/jobs/{job_id}/result');
assert.equal(getAiServiceUrl('directorModel', { aiEndpoint: 'https://director.example.com' }), 'https://director.example.com/v1/director/generate');
assert.equal(getAiServiceUrl('imageGeneration', { aiEndpoint: 'https://director.example.com' }), 'https://director.example.com/v1/images/generate');
assert.equal(getAiServiceUrl('imageUpscale', { aiEndpoint: 'https://director.example.com' }), 'https://director.example.com/v1/images/upscale');
assert.equal(getAiServiceUrl('asr', { aiEndpoint: 'https://director.example.com' }), 'https://director.example.com/v1/audio/transcriptions');
assert.equal(getAiServiceUrl('capabilities', { ttsEndpoint: 'https://tts-only.example.com' }), '');
assert.equal(getAiServiceUrl('imageToVideo', { ttsEndpoint: 'https://tts-only.example.com' }), '');
assert.equal(getAiServiceUrl('capabilities', { aiEndpoint: 'https://gpu.example.com', ttsEndpoint: 'https://tts.example.com' }), 'https://gpu.example.com/v1/capabilities');
assert.equal(getAiServiceUrl('imageToVideo', { aiEndpoint: 'https://gpu.example.com', ttsEndpoint: 'https://tts.example.com' }), 'https://gpu.example.com/v1/video/generate');
assert.equal(getRemoteTtsEndpoint(), 'https://tts.example.com');
globalThis.XIAOZHI_CONFIG = {};
assert.equal(getAiServiceUrl('director', { aiEndpoint: 'https://ai.example.com' }), 'https://ai.example.com/v1/director/generate');
assert.equal(getAiServiceUrl('mediaAnalysis', { aiEndpoint: 'https://ai.example.com' }), 'https://ai.example.com/v1/media/analyze');
assert.equal(getAiServiceUrl('mediaVision', { aiEndpoint: 'https://ai.example.com' }), 'https://ai.example.com/v1/media/vision');
assert.equal(getAiServiceUrl('videoVision', { aiEndpoint: 'https://ai.example.com' }), 'https://ai.example.com/v1/video/vision');
assert.equal(getAiServiceUrl('videoAnalysis', { aiEndpoint: 'https://ai.example.com' }), 'https://ai.example.com/v1/video/analyze');
assert.equal(getDedicatedAiServiceUrl('mediaAnalysis', { mediaAnalysisEndpoint: 'https://vision.example.com' }), 'https://vision.example.com/v1/media/analyze');
assert.equal(getDedicatedAiServiceUrl('mediaAnalysis', { aiEndpoint: 'https://ai.example.com' }), '');
assert.equal(getAiServiceUrl('music', { aiEndpoint: 'https://ai.example.com' }), 'https://ai.example.com/v1/music/generate');
assert.deepEqual(getAiServiceContract(), ['health','capabilities','providers','director','mediaAnalysis','mediaVision','videoVision','videoAnalysis','voices','tts','music','imageToVideo','videoJob','videoResult','directorModel','imageGeneration','imageUpscale','asr']);
assert.throws(() => getAiServiceBaseUrl({ aiEndpoint: 'http://ai.example.com' }), /HTTPS/);
assert.throws(() => getAiServiceBaseUrl({ aiEndpoint: 'https://user:pass@ai.example.com' }), /不能包含账号/);
assert.throws(() => getAiServiceUrl('not-a-service', { aiEndpoint: 'https://ai.example.com' }), /未知的 AI 服务/);

let captured;
const payload = await requestAiServiceJson('director', {
  body: { brief: { shop: '测试门店' }, assets: [] },
  config: { aiEndpoint: 'https://ai.example.com' },
  fetchImpl: async (url, options) => {
    captured = { url, options };
    return { ok: true, status: 200, json: async () => ({ success: true, content: {}, storyboard: [] }) };
  }
});
assert.equal(payload.success, true);
assert.equal(captured.url, 'https://ai.example.com/v1/director/generate');
assert.equal(captured.options.credentials, 'omit');
assert.equal(captured.options.cache, 'no-store');
assert.equal(captured.options.headers.Accept, 'application/json');
assert.deepEqual(JSON.parse(captured.options.body), { brief: { shop: '测试门店' }, assets: [] });

await assert.rejects(() => requestAiServiceJson('director', {
  config: { aiEndpoint: 'https://ai.example.com' },
  fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({ detail: '额度暂不可用' }) })
}), /额度暂不可用/);
await assert.rejects(() => requestAiServiceJson('director', {
  config: { aiEndpoint: 'https://ai.example.com' },
  fetchImpl: async () => ({ ok: true, status: 200, json: async () => 'not-an-object' })
}), /数据格式不正确/);

console.log('AI service client tests passed');

const registryPayload = await getAiProviderRegistry({
  config: { aiEndpoint: 'https://ai.example.com' },
  fetchImpl: async (url, options) => {
    assert.equal(url, 'https://ai.example.com/v1/providers');
    assert.equal(options.method, 'GET');
    return { ok: true, status: 200, json: async () => ({ success: true, providers: {} }) };
  }
});
assert.equal(registryPayload.success, true);
const capabilityPayload = await getAiCapabilities({
  config: { aiEndpoint: 'https://ai.example.com' },
  fetchImpl: async (url, options) => {
    assert.equal(url, 'https://ai.example.com/v1/capabilities');
    assert.equal(options.method, 'GET');
    return { ok: true, status: 200, json: async () => ({ success: true, image_to_video: false }) };
  }
});
assert.equal(capabilityPayload.image_to_video, false);
