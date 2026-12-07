import assert from 'node:assert/strict';
import { getMerchantShotPlan, inferMerchantIndustry, MERCHANT_SHOT_TEMPLATES } from '../src/merchant-templates.js';

for (const industry of Object.keys(MERCHANT_SHOT_TEMPLATES)) {
  const plan = getMerchantShotPlan(industry, 10);
  assert.equal(plan.length, 10, industry + ': should produce ten shots');
  assert.equal(new Set(plan.map(shot => shot.role)).size, 10,
    industry + ': ten-photo plan must not recycle generic shot roles');
  assert.equal(plan[0].story_beat, 'hook', industry + ': first shot should hook');
  assert.equal(plan[9].story_beat, 'cta', industry + ': final shot should be CTA');
  assert.equal(plan[5].story_beat, 'experience', industry + ': sixth shot should add experience');
  assert.equal(plan[7].story_beat, 'atmosphere', industry + ': eighth shot should add atmosphere');
  assert.equal(plan[8].story_beat, 'trust', industry + ': ninth shot should add trust');
}
const food = getMerchantShotPlan('餐饮探店', 10);
assert.match(food[0].role, /开场/);
assert.match(food[7].role, /用餐体验/);
assert.match(food[9].role, /品牌收尾/);
const five = getMerchantShotPlan('酒店民宿', 5);
assert.equal(five.length, 5);
assert.equal(new Set(five.map(shot => shot.role)).size, 5);
console.log('Merchant 5–10 photo story expansion tests passed.');

assert.equal(inferMerchantIndustry('昆明瑜伽健身工作室'), '健身运动');
assert.equal(inferMerchantIndustry('女装服饰门店，欢迎试穿'), '服装穿搭');
assert.equal(inferMerchantIndustry('酒店客房和民宿预订'), '酒店民宿');
assert.equal(inferMerchantIndustry('美容美甲护理'), '美容美发');
assert.equal(inferMerchantIndustry('火锅餐饮门店'), '餐饮探店');
assert.equal(inferMerchantIndustry('手机数码零售专卖店'), '商品宣传');
assert.equal(inferMerchantIndustry('社区综合服务门店'), '其他门店',
  'generic merchants must not be incorrectly assigned restaurant scripts');
assert.equal(getMerchantShotPlan('健身运动', 10).length, 10);
assert.match(getMerchantShotPlan('健身运动', 10)[0].role, /训练空间/);
assert.match(getMerchantShotPlan('健身运动', 10)[9].role, /品牌收尾/);
console.log('Merchant industry inference tests passed.');
