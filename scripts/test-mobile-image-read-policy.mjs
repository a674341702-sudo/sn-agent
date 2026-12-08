import assert from 'node:assert/strict';
import {
  MAX_MOBILE_DATA_URL_FILE_SIZE,
  MAX_MOBILE_DATA_URL_EDGE,
  shouldReadMobileImageAsDataUrl,
  prepareMobileImageForDataUrl
} from '../src/mobile-image-read-policy.js';

assert.equal(MAX_MOBILE_DATA_URL_FILE_SIZE, 12 * 1024 * 1024);
assert.equal(MAX_MOBILE_DATA_URL_EDGE, 2560);
assert.equal(shouldReadMobileImageAsDataUrl({ size: 0 }), true);
assert.equal(shouldReadMobileImageAsDataUrl({ size: MAX_MOBILE_DATA_URL_FILE_SIZE }), true);
assert.equal(shouldReadMobileImageAsDataUrl({ size: MAX_MOBILE_DATA_URL_FILE_SIZE + 1 }), false);
assert.equal(shouldReadMobileImageAsDataUrl({ size: Number.NaN }), false);
assert.equal(shouldReadMobileImageAsDataUrl(null), false);

const small = new Blob(['small'], { type: 'image/jpeg' });
assert.equal(await prepareMobileImageForDataUrl(small), small);

const originalCreateImageBitmap = globalThis.createImageBitmap;
const originalOffscreenCanvas = globalThis.OffscreenCanvas;
let drawArgs;
let closed = false;
try {
  globalThis.createImageBitmap = async () => ({
    width: 6000, height: 4000, close() { closed = true; }
  });
  globalThis.OffscreenCanvas = class {
    constructor(width, height) { this.width = width; this.height = height; }
    getContext() { return { drawImage(...args) { drawArgs = args; } }; }
    async convertToBlob(options) {
      assert.equal(options.type, 'image/jpeg');
      assert.equal(options.quality, 0.86);
      return new Blob([new Uint8Array(2048)], { type: 'image/jpeg' });
    }
  };
  const reduced = await prepareMobileImageForDataUrl({ size: 30 * 1024 * 1024 });
  assert.equal(reduced.type, 'image/jpeg');
  assert.equal(reduced.size, 2048);
  assert.equal(drawArgs[3], 2560);
  assert.equal(drawArgs[4], 1707);
  assert.equal(closed, true);
} finally {
  if (originalCreateImageBitmap === undefined) delete globalThis.createImageBitmap;
  else globalThis.createImageBitmap = originalCreateImageBitmap;
  if (originalOffscreenCanvas === undefined) delete globalThis.OffscreenCanvas;
  else globalThis.OffscreenCanvas = originalOffscreenCanvas;
}
console.log('Android mobile image read memory policy tests passed.');
