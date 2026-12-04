import assert from 'node:assert/strict';
import { isSignageShotRole, getSignageScanKeyframes, getImageDimensions } from '../src/merchant-ocr.js';

assert.equal(isSignageShotRole('门店亮相'), true);
assert.equal(isSignageShotRole('房间全景'), false);
assert.equal(isSignageShotRole('外观位置'), true);

const scan = getSignageScanKeyframes({
  imageWidth: 1200,
  imageHeight: 800,
  frameWidth: 720,
  frameHeight: 1280,
  startTime: 2,
  duration: 5,
  items: [
    { text: '欢迎', score: 0.96, poly: [[120, 260], [320, 260], [320, 340], [120, 340]] },
    { text: '光临', score: 0.91, poly: [[350, 260], [560, 260], [560, 340], [350, 340]] },
    { text: '噪声', score: 0.42, poly: [[700, 260], [900, 260], [900, 340], [700, 340]] }
  ]
});
assert.ok(scan);
assert.equal(scan.signageOcr.text.length, 2);
assert.equal(scan.signageOcr.text[0], '欢迎');
assert.equal(scan.scale.length, 2);
assert.equal(scan.x[0].time, 2);
assert.equal(scan.x[1].time, 7);
assert.ok(scan.x[0].value > scan.x[1].value, 'left-to-right scan should move the crop rightward');
assert.ok(Number.isFinite(scan.y[0].value));
assert.equal(scan.y[0].value, scan.y[1].value);

assert.equal(getSignageScanKeyframes({
  imageWidth: 1200, imageHeight: 800, frameWidth: 720, frameHeight: 1280,
  items: [{ text: '门头', score: 0.4, poly: [[1,1],[20,1],[20,20],[1,20]] }]
}), null);
assert.equal(getSignageScanKeyframes({ items: [], imageWidth: 0, imageHeight: 0, frameWidth: 720, frameHeight: 1280 }), null);

let closed = false;
const dimensions = await getImageDimensions(
  { name: 'storefront.jpg' },
  async file => ({ width: 1600, height: 1200, close() { closed = true; } })
);
assert.deepEqual(dimensions, { imageWidth: 1600, imageHeight: 1200 });
assert.equal(closed, true, 'decoded bitmap should be released after reading dimensions');

await assert.rejects(
  () => getImageDimensions({ name: 'broken.jpg' }, async () => ({ width: 0, height: 0 })),
  /无法读取照片尺寸/
);

console.log('Merchant signage OCR camera-scan tests passed.');
