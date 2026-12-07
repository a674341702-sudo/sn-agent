import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { enhanceMerchantHeroImage } from '../src/image-enhancement-client.js';

const config = { aiEndpoint: 'https://sn.example.com' };
const original = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0x01])], { type: 'image/jpeg' });
Object.defineProperty(original, 'name', { value: '门店门头.jpg' });

let calls = 0;
const unusedFetch = async () => { calls += 1; throw new Error('should not call'); };
const optedOut = await enhanceMerchantHeroImage(original, { config, fetchImpl: unusedFetch });
assert.equal(optedOut.status, 'skipped_opt_out');
assert.equal(optedOut.file, original);
assert.equal(calls, 0);

const disabledFetch = async (url, options) => {
  calls += 1;
  assert.equal(options.method, 'GET');
  return { ok: true, status: 200, json: async () => ({ success: true, providers: { upscale: { configured: true, enabled: false } } }) };
};
const disabled = await enhanceMerchantHeroImage(original, { enabled: true, config, fetchImpl: disabledFetch });
assert.equal(disabled.status, 'skipped_provider_disabled');
assert.equal(disabled.file, original);
assert.equal(calls, 1);

const enabledFetch = async (url, options = {}) => {
  calls += 1;
  if (url.endsWith('/v1/providers')) {
    assert.equal(options.method, 'GET');
    return { ok: true, status: 200, json: async () => ({ success: true, providers: { upscale: { configured: true, enabled: true } } }) };
  }
  if (url.endsWith('/v1/images/upscale')) {
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer test-session');
    const body = JSON.parse(options.body);
    assert.match(body.image_data_url, /^data:image\/jpeg;base64,/);
    assert.equal(body.scale, 2);
    return { ok: true, status: 200, json: async () => ({ success: true, data_url: 'data:image/png;base64,aGVsbG8=' }) };
  }
  if (url === 'data:image/png;base64,aGVsbG8=') {
    return { ok: true, status: 200, blob: async () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' }) };
  }
  throw new Error('unexpected image enhancement request: ' + url);
};
const enhanced = await enhanceMerchantHeroImage(original, { enabled: true, config, fetchImpl: enabledFetch, getAccessToken: async () => 'test-session' });
assert.equal(enhanced.status, 'enhanced');
assert.equal(enhanced.file.type, 'image/png');
assert.equal(enhanced.file.name, '门店门头-增强.png');
assert.equal(calls, 4);

const mainSource = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const htmlSource = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
assert.match(mainSource, /enhanceMerchantHeroImage/);
assert.match(mainSource, /sn-image-enhance-optin/);
assert.match(mainSource, /selectedFiles\[heroImageIndex\] = enhancement\.file/);
assert.match(htmlSource, /id="sn-image-enhance-optin" type="checkbox"/);
assert.doesNotMatch(htmlSource.match(/<input id="sn-image-enhance-optin"[^>]*>/)?.[0] || '', /checked/);

console.log('SN image enhancement opt-in tests passed.');
