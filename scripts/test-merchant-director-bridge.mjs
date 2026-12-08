import assert from 'node:assert/strict';
import { requestMerchantDirectorPlan, applyMerchantDirectorPlan } from '../src/merchant-director-bridge.js';

const fallback = [
  { role: '门店开场', caption: '看看这家店', duration_seconds: 4 },
  { role: '环境展示', caption: '舒适环境', duration_seconds: 5 },
  { role: '产品细节', caption: '真实细节', duration_seconds: 6 },
  { role: '服务体验', caption: '服务过程', duration_seconds: 7 },
  { role: '到店引导', caption: '欢迎到店', duration_seconds: 8 }
];
const notConfigured = await requestMerchantDirectorPlan({
  files: [], config: {}, fetchImpl: async () => { throw new Error('must not call fetch'); }
});
assert.equal(notConfigured.configured, false, 'missing endpoint/token must fail closed without a network request');


let statusOnlyCalls = [];
const notReady = await requestMerchantDirectorPlan({
  files: Array.from({ length: 5 }, (_, index) => ({ name: 'unused-' + index + '.jpg', type: 'image/jpeg' })),
  config: { aiEndpoint: 'https://sn.example.test' },
  fetchImpl: async (url, options) => {
    statusOnlyCalls.push({ url, method: options.method, body: options.body });
    return { ok: true, status: 200, json: async () => ({ providers: { director_llm: { configured: false } } }) };
  }
});
assert.equal(notReady.configured, false);
assert.equal(statusOnlyCalls.length, 1);
assert.equal(statusOnlyCalls[0].url, 'https://sn.example.test/v1/providers');
assert.equal(statusOnlyCalls[0].method, 'GET');
assert.equal(statusOnlyCalls[0].body, undefined);

const files = Array.from({ length: 5 }, (_, index) => ({
  name: 'merchant-' + index + '.jpg',
  type: 'image/jpeg'
}));
globalThis.createImageBitmap = async () => ({
  width: 1200, height: 800,
  close() {}
});
globalThis.document = {
  createElement() {
    return {
      width: 0, height: 0,
      getContext() { return { drawImage() {} }; },
      toDataURL() { return 'data:image/jpeg;base64,AAAA'; }
    };
  }
};

let providerStatusCalls = 0;
let safeStatusPostCalls = 0;
const recoveredProviderStatus = await requestMerchantDirectorPlan({
  files: Array.from({ length: 5 }, (_, index) => ({ name: 'status-' + index + '.jpg', type: 'image/jpeg' })),
  brief: '供应商状态503恢复',
  config: { aiEndpoint: 'https://sn.example.test' },
  fetchImpl: async (url, options) => {
    if (options.method === 'GET') {
      providerStatusCalls++;
      if (providerStatusCalls === 1) {
        return { ok: false, status: 503, json: async () => ({ message: 'gateway waking' }) };
      }
      return { ok: true, status: 200, json: async () => ({ providers: { director_llm: { enabled: true } } }) };
    }
    safeStatusPostCalls++;
    return {
      ok: true, status: 200,
      json: async () => ({
        success: true, script: '欢迎到店。',
        storyboard: fallback.map((shot, index) => ({
          asset_index: index, role: shot.role, caption: shot.caption,
          narration: '欢迎到店。', duration_seconds: shot.duration_seconds
        }))
      })
    };
  }
});
assert.equal(recoveredProviderStatus.configured, true, 'provider status GET should recover from one transient 503');
assert.equal(providerStatusCalls, 2, 'provider status GET retries only once');
assert.equal(safeStatusPostCalls, 1, 'a recovered provider status must send exactly one director request');

// Android Photo Picker may report a generic MIME type even for a real JPG.
const genericMimeFiles = Array.from({ length: 5 }, (_, index) => ({
  name: 'android-photo-' + index + '.jpg',
  type: 'application/octet-stream',
  size: 4096
}));
let genericMimeBody;
const genericMimeResult = await requestMerchantDirectorPlan({
  files: genericMimeFiles,
  brief: '安卓照片兼容',
  config: { directorEndpoint: 'https://example.invalid/sn-agent-ai', cloudBasePublishableKey: 'publishable-test-key' },
  getAccessToken: async () => 'cloudbase-user-jwt',
  fetchImpl: async (_url, options) => {
    genericMimeBody = JSON.parse(options.body);
    return { ok: true, status: 200, json: async () => ({
      success: true, script: '欢迎到店。',
      storyboard: fallback.map((shot, index) => ({
        asset_index: index, role: shot.role, caption: shot.caption,
        narration: '欢迎到店。', duration_seconds: shot.duration_seconds
      }))
    }) };
  }
});
assert.equal(genericMimeResult.configured, true, 'JPG extension must remain eligible when Android returns a generic MIME type');
assert.ok(genericMimeBody.assets.every(asset => asset.media_type === 'image'),
  'generic Android image MIME must not be misclassified as video');
assert.ok(genericMimeBody.media.every(media => media.dataUrl.startsWith('data:image/jpeg;base64,')));

let sentBody;
const response = await requestMerchantDirectorPlan({
  files,
  brief: '昆明门店宣传',
  industry: '餐饮探店',
  duration: 30,
  visualAnalysis: [{ asset_index: 0, scene: '门头', role: '门店外观', confidence: 0.93 }],
  // Even with the legacy shared gateway configured, director requests must use
  // the dedicated CloudBase endpoint and must not query the legacy provider registry.
  config: {
    aiEndpoint: 'https://legacy-gateway.example.test',
    directorEndpoint: 'https://example.invalid/sn-agent-ai',
    cloudBasePublishableKey: 'publishable-test-key'
  },
  getAccessToken: async () => 'cloudbase-user-jwt',
  fetchImpl: async (url, options) => {
    assert.equal(url, 'https://example.invalid/sn-agent-ai');
    assert.equal(options.headers.Authorization, 'Bearer cloudbase-user-jwt');
    sentBody = JSON.parse(options.body);
    return {
      ok: true, status: 200,
      json: async () => ({
        success: true, model: 'mock',
        script: '欢迎到店。',
        storyboard: [
          { asset_index: 0, role: '门头开场', caption: '欢迎光临', narration: '欢迎来到门店。', duration_seconds: 4, shot_size: 'wide', story_beat: 'hook', motion: 'reveal_left_to_right' },
          { asset_index: 2, role: '产品展示', caption: '招牌产品', narration: '看看招牌产品。', duration_seconds: 6, shot_size: 'close_up', story_beat: 'reveal', motion: 'cinematic_push_in' },
          { asset_index: 1, role: '环境展示', caption: '店内环境', narration: '环境舒适明亮。', duration_seconds: 5, shot_size: 'wide', story_beat: 'setup', motion: 'cinematic_pull_out' },
          { asset_index: 3, role: '细节展示', caption: '细节呈现', narration: '细节值得看看。', duration_seconds: 7, shot_size: 'detail', story_beat: 'proof', motion: 'tilt_reveal_up' },
          { asset_index: 4, role: '到店引导', caption: '欢迎到店', narration: '欢迎到店了解。', duration_seconds: 8, shot_size: 'wide', story_beat: 'cta', motion: 'cinematic_pull_out' }
        ]
      })
    };
  }
});
assert.equal(response.configured, true);
assert.equal(sentBody.brief.shop, '昆明门店宣传');
let directorAttempts = 0;
const retriedDirector = await requestMerchantDirectorPlan({
  files,
  brief: '503恢复测试',
  config: { directorEndpoint: 'https://example.invalid/sn-agent-ai', cloudBasePublishableKey: 'publishable-test-key' },
  getAccessToken: async () => 'cloudbase-user-jwt',
  fetchImpl: async () => {
    directorAttempts++;
    if (directorAttempts === 1) {
      return { ok: false, status: 503, json: async () => ({ message: 'CloudBase gateway temporarily unavailable' }) };
    }
    return {
      ok: true, status: 200,
      json: async () => ({
        success: true, model: 'mock',
        script: '欢迎到店。',
        storyboard: fallback.map((shot, index) => ({
          asset_index: index, role: shot.role, caption: shot.caption,
          narration: '欢迎到店。', duration_seconds: shot.duration_seconds
        }))
      })
    };
  }
});
assert.equal(retriedDirector.configured, true, 'one transient CloudBase 503 should be retried');
assert.equal(directorAttempts, 2, 'retry at most once for a gateway 503');

let providerFailureAttempts = 0;
await assert.rejects(
  () => requestMerchantDirectorPlan({
    files,
    brief: '不要重试模型错误',
    config: { directorEndpoint: 'https://example.invalid/sn-agent-ai', cloudBasePublishableKey: 'publishable-test-key' },
    getAccessToken: async () => 'cloudbase-user-jwt',
    fetchImpl: async () => {
      providerFailureAttempts++;
      return { ok: false, status: 502, json: async () => ({ error: 'model_request_failed' }) };
    }
  }),
  /model_request_failed/
);
assert.equal(providerFailureAttempts, 1, 'provider 502 must not be retried because model execution may already have occurred');

assert.equal(sentBody.brief.industry, '餐饮探店');
assert.equal(sentBody.media.length, 5);
assert.equal(sentBody.assets.length, 5);
assert.equal(sentBody.assets[0].asset_index, 0);
assert.equal(sentBody.assets[0].media_type, 'image');
assert.equal(sentBody.visual_analysis[0].scene, '门头');
assert.match(sentBody.creativeDirection, /第一帧必须直接给出视觉钩子/);
assert.match(sentBody.creativeDirection, /照片轮播/);
assert.ok(sentBody.creativeDirection.includes('\n\n'), 'director prompt sections must be separated by real newlines');
assert.ok(sentBody.media.every(item => item.dataUrl.startsWith('data:image/jpeg;base64,')));

const applied = applyMerchantDirectorPlan({
  result: response,
  fallbackShotPlan: fallback,
  assetCount: 5,
  visualAnalysis: [{ asset_index: 0, scene: '门头', role: '视觉识别门头', confidence: 0.96 }]
});
assert.equal(applied.applied, true);
assert.equal(applied.reordered, true);
assert.deepEqual(applied.orderedAssignments, [
  { fileIndex: 0, shotIndex: 0 },
  { fileIndex: 2, shotIndex: 1 },
  { fileIndex: 1, shotIndex: 2 },
  { fileIndex: 3, shotIndex: 3 },
  { fileIndex: 4, shotIndex: 4 }
]);
assert.equal(applied.shotPlan[1].duration_seconds, 6);
assert.equal(applied.shotPlan[1].narration, '看看招牌产品。');
assert.equal(applied.shotPlan[1].motion, 'cinematic_push_in');

// A cloud failure must leave every original file in the local plan, in order.
const cloudFailureFallback = applyMerchantDirectorPlan({
  result: { configured: false, reason: 'HTTP 503' },
  fallbackShotPlan: fallback,
  assetCount: 5
});
assert.equal(cloudFailureFallback.applied, false, 'cloud failure must be identified as local fallback');
assert.equal(cloudFailureFallback.shotPlan.length, 5, 'local fallback must retain every shot');
assert.deepEqual(cloudFailureFallback.orderedAssignments, [
  { fileIndex: 0, shotIndex: 0 },
  { fileIndex: 1, shotIndex: 1 },
  { fileIndex: 2, shotIndex: 2 },
  { fileIndex: 3, shotIndex: 3 },
  { fileIndex: 4, shotIndex: 4 }
], 'cloud failure must preserve original upload order and every asset');
assert.deepEqual(cloudFailureFallback.shotPlan.map(shot => shot.role), fallback.map(shot => shot.role),
  'cloud failure must preserve the local director shot plan');

const visionFallback = applyMerchantDirectorPlan({
  result: { configured: false, reason: 'director provider not configured' },
  fallbackShotPlan: fallback,
  assetCount: 5,
  visualAnalysis: [
    { asset_index: 0, scene: '门头', role: '视觉门头识别', subject: '门店招牌', confidence: 0.96, motion_hint: '从左向右' },
    { asset_index: 1, scene: '店内环境', role: '视觉环境识别', subject: '大厅', confidence: 0.94 },
    { asset_index: 2, scene: '商品', role: '视觉商品识别', subject: '招牌商品', confidence: 0.92 },
    { asset_index: 3, scene: '细节特写', role: '视觉细节识别', subject: '材质细节', confidence: 0.91 },
    { asset_index: 4, scene: '服务体验', role: '视觉服务识别', subject: '服务人员', confidence: 0.93 }
  ]
});
assert.equal(visionFallback.applied, false, 'vision-only fallback must not be reported as a remote director result');
assert.equal(visionFallback.shotPlan[0].role, '视觉门头识别', 'local director fallback must consume visual analysis');
assert.equal(visionFallback.shotPlan[0].motion, 'reveal_left_to_right', 'vision motion hints must reach local fallback camera moves');

delete globalThis.createImageBitmap;
delete globalThis.document;
console.log('Merchant director bridge tests passed.');
