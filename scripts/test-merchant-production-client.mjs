import assert from 'node:assert/strict';
import { generateMerchantProductionPlan } from '../src/merchant-production-client.js';

const oldConfig = globalThis.XIAOZHI_CONFIG;
const oldFetch = globalThis.fetch;
let request;
try {
  globalThis.XIAOZHI_CONFIG = { aiEndpoint: 'https://sn.example.test' };
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return {
      ok: true, status: 200,
      json: async () => ({
        success: true,
        script: '欢迎来到门店。',
        content: { narration: '欢迎来到门店。', captions: ['门店外观', '招牌产品'] },
        storyboard: [{ asset_index: 0, caption: '门店外观', narration: '欢迎来到门店。' }]
      })
    };
  };
  const result = await generateMerchantProductionPlan({
    brief: { shop: '测试门店', industry: '餐饮' },
    assets: [{ name: 'front.jpg', media_type: 'image', size: 2048 }],
    visualAnalysis: [{ asset_index: 0, scene: '门头' }],
    targetSeconds: 30
  });
  assert.equal(request.url, 'https://sn.example.test/v1/director/generate');
  assert.equal(request.options.credentials, 'omit');
  const body = JSON.parse(request.options.body);
  assert.equal(body.brief.shop, '测试门店');
  assert.equal(body.visual_analysis[0].scene, '门头');
  assert.equal(result.content.narration, '欢迎来到门店。');
  assert.deepEqual(result.content.captions, ['门店外观', '招牌产品']);
  assert.equal(result.storyboard.length, 1);
} finally {
  globalThis.XIAOZHI_CONFIG = oldConfig;
  globalThis.fetch = oldFetch;
}
console.log('Merchant production client unified director contract tests passed.');
