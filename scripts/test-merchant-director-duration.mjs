import assert from 'node:assert/strict';
import { getMerchantShotPlan } from '../src/merchant-templates.js';
import { readFile } from 'node:fs/promises';

const [html, main, bridge, backend, vision] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../src/main.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/merchant-director-bridge.js', import.meta.url), 'utf8'),
  readFile(new URL('../backend/cloudbase-ai/index.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/vision/merchant-media-client.js', import.meta.url), 'utf8')
]);

assert.ok(
  html.includes('<select id="sn-director-duration">') &&
  html.includes('<option value="30"') &&
  html.includes('<option value="45"') &&
  html.includes('<option value="60"'),
  'SN director UI must offer 30, 45 and 60 second durations'
);
assert.ok(
  main.includes('const targetSeconds = [30, 45, 60].includes'),
  'Selected duration must be validated and read from the SN director UI'
);
assert.ok(main.includes('duration: targetSeconds,'), 'Cloud director request must receive selected duration');
assert.ok(
  main.includes('        targetSeconds\n      });'),
  'Director quality audit must receive the same selected duration'
);

console.log('Merchant director duration regression tests passed (30/45/60 seconds).');

const thirtyShotPlan = getMerchantShotPlan('餐饮探店', 30);
assert.equal(thirtyShotPlan.length, 30, 'Local fallback director must create a shot for all 30 assets');
assert.ok(thirtyShotPlan.every(shot => shot && typeof shot.role === 'string'), 'All 30 fallback shots must be valid');
assert.ok(main.includes('selectedAssets.slice(0, 30)'), 'SN home workflow must retain up to 30 selected assets');
assert.ok(main.includes('directorImages.length > 0 && directorImages.length === selectedFiles.length'), 'Cloud director must accept image-only projects smaller than five photos');
assert.ok(bridge.includes('files || []).slice(0, 30)'), 'Cloud director client must send up to 30 photos');
assert.ok(bridge.includes('请提供 1–30 张照片'), 'Cloud director client must validate the 1–30 photo range');
assert.ok(backend.includes('body.media.slice(0, 30)'), 'Cloud director backend must accept up to 30 photos');
assert.ok(backend.includes('media.length < 1 || media.length > 30'), 'Cloud director backend must validate 1–30 photos');
assert.ok(vision.includes('MAX_TOTAL_FILES = 30'), 'Visual analysis must support up to 30 assets');
assert.ok(vision.includes('for (let offset = 0; offset < media.length; offset += MAX_FILES)'), 'Visual analysis must batch assets to respect its 12-file endpoint limit');

console.log('SN 1–30 photo intake and batching regression tests passed.');
