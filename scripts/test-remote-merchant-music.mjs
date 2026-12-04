import assert from 'node:assert/strict';
import { generateMerchantMusic } from '../src/music/remote-music-client.js';

const wav = new Uint8Array(4096);
wav.set(new TextEncoder().encode('RIFF'), 0);
wav.set(new TextEncoder().encode('WAVE'), 8);
const headers = new Map([
  ['content-type', 'audio/wav'],
  ['x-music-license', 'CC0-1.0'],
  ['x-music-commercial-use', 'true']
]);
let captured;
const file = await generateMerchantMusic({
  industry: '酒店',
  durationSeconds: 90,
  config: { musicEndpoint: 'https://music.example.com' },
  fetchImpl: async (url, options) => {
    captured = { url, options };
    return { ok: true, status: 200, headers: { get: key => headers.get(key) || '' }, blob: async () => new Blob([wav], { type: 'audio/wav' }) };
  }
});
assert.equal(captured.url, 'https://music.example.com/v1/music/generate');
assert.equal(captured.options.credentials, 'omit');
assert.equal(captured.options.cache, 'no-store');
const request = JSON.parse(captured.options.body);
assert.equal(request.duration_seconds, 60);
assert.equal(request.commercial_use_required, true);
assert.equal(file.name, 'sn-original-酒店-music.wav');
assert.equal(file.type, 'audio/wav');

assert.equal(await generateMerchantMusic({ config: {} }), null);
await assert.rejects(() => generateMerchantMusic({
  config: { musicEndpoint: 'https://music.example.com' },
  fetchImpl: async () => ({ ok: true, headers: { get: key => key === 'content-type' ? 'audio/wav' : '' }, blob: async () => new Blob([wav]) })
}), /可商用授权/);
await assert.rejects(() => generateMerchantMusic({
  config: { musicEndpoint: 'https://music.example.com' },
  fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({ code: 'quota_exceeded', message: '免费额度已用完' }) })
}), /免费额度已用完/);

console.log('Remote merchant music tests passed');
