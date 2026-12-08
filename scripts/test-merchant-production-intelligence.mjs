import assert from 'node:assert/strict';
import { buildMerchantProductionContract, auditMerchantDirectorPlan } from '../src/merchant-production-intelligence.js';

const contract = buildMerchantProductionContract({
  industry: '餐饮探店',
  duration: 30,
  ratio: '9:16',
  assetCount: 5,
  visualAnalysis: [
    { scene: '门头', subject: '店招', confidence: 0.96 },
    { scene: '菜品', subject: '牛肉面', confidence: 0.91 }
  ],
  referenceNotes: '参考片只学习镜头节奏'
});
assert.match(contract, /分阶段制作执行契约/);
assert.match(contract, /内部比较/);
assert.match(contract, /asset_index/);
assert.match(contract, /不复制参考视频/);
assert.match(contract, /门头/);
assert.doesNotMatch(buildMerchantProductionContract({ duration: 99, ratio: 'bad' }), /99秒/);

const valid = auditMerchantDirectorPlan({
  assetCount: 4,
  targetSeconds: 30,
  orderedAssignments: [
    { fileIndex: 0, shotIndex: 0 }, { fileIndex: 1, shotIndex: 1 },
    { fileIndex: 2, shotIndex: 2 }, { fileIndex: 3, shotIndex: 3 }
  ],
  shotPlan: [
    { story_beat: 'hook', shot_size: 'wide', motion: 'reveal_left_to_right', caption: '门店亮相', duration_seconds: 5 },
    { story_beat: 'setup', shot_size: 'medium', motion: 'pan_left_to_right', caption: '舒适环境', duration_seconds: 8 },
    { story_beat: 'detail', shot_size: 'detail', motion: 'cinematic_push_in', caption: '招牌细节', duration_seconds: 9 },
    { story_beat: 'cta', shot_size: 'close_up', motion: 'cinematic_pull_out', caption: '欢迎到店', duration_seconds: 8 }
  ]
});
assert.equal(valid.passed, true);
assert.deepEqual(valid.blockingErrors, []);
assert.deepEqual(valid.warnings, []);

const invalid = auditMerchantDirectorPlan({
  assetCount: 3,
  orderedAssignments: [
    { fileIndex: 0, shotIndex: 0 }, { fileIndex: 0, shotIndex: 1 }, { fileIndex: 2, shotIndex: 2 }
  ],
  shotPlan: [{ role: '门头' }, { role: '环境' }, { role: '产品' }]
});
assert.equal(invalid.passed, false);
assert.match(invalid.blockingErrors.join(' '), /素材映射/);
assert.ok(invalid.warnings.length > 0);
assert.ok(invalid.repairHints.length > 0);

console.log('Merchant production intelligence tests passed.');
