import assert from 'node:assert/strict';
import { invokeDirectorModel, generateAiImage, transcribeMerchantAudio, upscaleMerchantImage } from '../src/provider-adapter-client.js';
const config = { aiEndpoint: 'https://sn.example.com' };
const jsonFetch = async (url, options) => {
  assert.equal(options.method, 'POST');
  assert.equal(options.credentials, 'omit');
  return { ok: true, status: 200, json: async () => ({ success: true, url }) };
};
assert.equal((await invokeDirectorModel({}, { config, fetchImpl: jsonFetch })).url, 'https://sn.example.com/v1/director/generate');
assert.equal((await generateAiImage({}, { config, fetchImpl: jsonFetch })).url, 'https://sn.example.com/v1/images/generate');
const file = new Blob(['audio'], { type: 'audio/wav' });
Object.defineProperty(file, 'name', { value: 'sample.wav' });
const uploadFetch = async (url, options) => {
  assert.equal(options.method, 'POST');
  assert.ok(options.body instanceof FormData);
  if (url.endsWith('/v1/audio/transcriptions')) return { ok: true, status: 200, headers: { get: () => 'application/json' }, blob: async () => new Blob(['{"text":"你好"}']) };
  return { ok: true, status: 200, headers: { get: () => 'image/png' }, blob: async () => new Blob(['png'], { type: 'image/png' }) };
};
assert.equal((await transcribeMerchantAudio(file, { config, fetchImpl: uploadFetch })).text, '你好');
await assert.rejects(() => transcribeMerchantAudio(new Blob([], { type: 'audio/wav' }), { config, fetchImpl: uploadFetch }), /有效的录音/);
await assert.rejects(() => transcribeMerchantAudio(new Blob(['x'], { type: 'text/plain' }), { config, fetchImpl: uploadFetch }), /仅支持/);
const emptyTranscriptFetch = async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, blob: async () => new Blob(['{"success":true,"text":"  "}']) });
await assert.rejects(() => transcribeMerchantAudio(file, { config, fetchImpl: emptyTranscriptFetch }), /没有返回有效文字/);
assert.equal((await upscaleMerchantImage(file, { config, fetchImpl: uploadFetch })).type, 'image/png');
console.log('SN provider adapter client tests passed.');
