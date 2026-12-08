import assert from 'node:assert/strict';
import { MAX_MOBILE_DATA_URL_FILE_SIZE, shouldReadMobileImageAsDataUrl } from '../src/mobile-image-read-policy.js';

assert.equal(MAX_MOBILE_DATA_URL_FILE_SIZE, 12 * 1024 * 1024);
assert.equal(shouldReadMobileImageAsDataUrl({ size: 0 }), true);
assert.equal(shouldReadMobileImageAsDataUrl({ size: MAX_MOBILE_DATA_URL_FILE_SIZE }), true);
assert.equal(shouldReadMobileImageAsDataUrl({ size: MAX_MOBILE_DATA_URL_FILE_SIZE + 1 }), false,
  'large photos should use blob URLs rather than a second Base64 copy');
assert.equal(shouldReadMobileImageAsDataUrl({ size: Number.NaN }), false);
assert.equal(shouldReadMobileImageAsDataUrl(null), false);

console.log('Android mobile image read memory policy tests passed.');
