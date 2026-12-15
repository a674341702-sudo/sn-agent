import assert from 'node:assert/strict';
import { analyzeMerchantMedia } from '../src/vision/merchant-media-client.js';

const files = [
  new File([new Uint8Array(4096)], 'hotel-room.jpg', { type: 'image/jpeg' }),
  new File([new Uint8Array(4096)], 'hotel-lobby.jpg', { type: 'image/jpeg' })
];
let captured;
const result = await analyzeMerchantMedia(files, {
  config: { mediaAnalysisEndpoint: 'https://vision.example.com' },
  industry: '酒店民宿',
  fetchImpl: async (url, options) => {
    captured = { url, options };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        assets: [
          { asset_index: 1, media_type: 'video', scene: '酒店大堂', role: '公共空间', subject: '前台与休息区', focus_x: 0.76, focus_y: 0.42, duration_seconds: 8.5, sampled_keyframes: 3, confidence: 1.4 },
          { asset_index: 0, media_type: 'image', scene: '客房', role: '房间全景', ocr_text: 'Room 501', focus_x: 0.63, focus_y: 0.38, confidence: 0.87 }
        ]
      })
    };
  }
});
assert.equal(captured.url, 'https://vision.example.com/v1/media/vision');
assert.equal(captured.options.credentials, 'omit');
assert.equal(captured.options.cache, 'no-store');
assert.equal(captured.options.headers['Content-Type'], undefined, 'browser must set multipart boundary');
assert.equal(captured.options.body.getAll('files').length, 2);
assert.equal(captured.options.body.get('industry'), '酒店民宿');
assert.deepEqual(result.map(item => item.asset_index), [0, 1]);
assert.equal(result[0].role, '房间全景');
assert.equal(result[0].focus_x, 0.63);
assert.equal(result[0].focus_y, 0.38);
assert.equal(result[1].focus_x, 0.76);
assert.equal(result[1].focus_y, 0.42);
assert.equal(result[1].duration_seconds, 8.5);
assert.equal(result[1].sampled_keyframes, 3);
assert.equal(result[1].confidence, 1);

const previousBitmap = globalThis.createImageBitmap;
const previousDocument = globalThis.document;
try {
  globalThis.createImageBitmap = async () => ({ width: 4000, height: 3000, close() {} });
  globalThis.document = {
    createElement() {
      return {
        width: 0, height: 0,
        getContext() { return { drawImage() {} }; },
        toBlob(callback) { callback(new Blob([new Uint8Array(2048)], { type: 'image/jpeg' })); }
      };
    }
  };
  const largePhoto = new File([new Uint8Array(9 * 1024 * 1024)], 'large-shop.png', { type: 'image/png' });
  let compressedUpload;
  await analyzeMerchantMedia([largePhoto], {
    config: { mediaAnalysisEndpoint: 'https://vision.example.com' },
    fetchImpl: async (url, options) => {
      compressedUpload = options.body.get('files');
      return { ok: true, status: 200, json: async () => ({
        success: true, assets: [{ asset_index: 0, media_type: 'image', scene: '门头', confidence: 0.9 }]
      }) };
    }
  });
  assert.equal(compressedUpload.name, 'large-shop.jpg');
  assert.equal(compressedUpload.type, 'image/jpeg');
  assert.ok(compressedUpload.size < 8 * 1024 * 1024, 'oversized photos must be compressed below the backend image limit');
} finally {
  if (previousBitmap === undefined) delete globalThis.createImageBitmap;
  else globalThis.createImageBitmap = previousBitmap;
  if (previousDocument === undefined) delete globalThis.document;
  else globalThis.document = previousDocument;
}

assert.equal(await analyzeMerchantMedia(files, { config: {} }), null);
await assert.rejects(() => analyzeMerchantMedia([], {
  config: { mediaAnalysisEndpoint: 'https://vision.example.com' }
}), /最多分析30个素材/);
await assert.rejects(() => analyzeMerchantMedia(files, {
  config: { mediaAnalysisEndpoint: 'https://vision.example.com' },
  fetchImpl: async () => ({ ok: true, json: async () => ({ success: true, assets: [{ asset_index: 0 }] }) })
}), /不完整/);


const thirtyFiles = Array.from({ length: 30 }, (_, index) =>
  new File([new Uint8Array(1024)], 'merchant-' + index + '.jpg', { type: 'image/jpeg' })
);
const batchSizes = [];
const thirtyAnalysis = await analyzeMerchantMedia(thirtyFiles, {
  config: { mediaAnalysisEndpoint: 'https://vision.example.com' },
  fetchImpl: async (url, options) => {
    const batch = options.body.getAll('files');
    batchSizes.push(batch.length);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        assets: batch.map((file, index) => ({
          asset_index: index,
          media_type: 'image',
          scene: '门店素材',
          confidence: 0.9
        }))
      })
    };
  }
});
assert.deepEqual(batchSizes, [12, 12, 6], '30 photos must be analyzed in endpoint-safe batches');
assert.equal(thirtyAnalysis.length, 30);
assert.deepEqual(thirtyAnalysis.map(item => item.asset_index), Array.from({ length: 30 }, (_, index) => index));
await assert.rejects(() => analyzeMerchantMedia(Array.from({ length: 31 }, (_, index) =>
  new File([new Uint8Array(1024)], 'merchant-' + index + '.jpg', { type: 'image/jpeg' })
), {
  config: { mediaAnalysisEndpoint: 'https://vision.example.com' },
  fetchImpl: async () => { throw new Error('31 files must be rejected before network access'); }
}), /最多分析30个素材/);

console.log('Merchant media analysis tests passed');
