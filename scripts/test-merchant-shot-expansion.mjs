import assert from 'node:assert/strict';
import { getMerchantShotPlan, MERCHANT_SHOT_TEMPLATES } from '../src/merchant-templates.js';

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
assert.match(food[6].role, /用餐体验/);
assert.match(food[9].role, /品牌收尾/);
const five = getMerchantShotPlan('酒店民宿', 5);
assert.equal(five.length, 5);
assert.equal(new Set(five.map(shot => shot.role)).size, 5);
console.log('Merchant 5–10 photo story expansion tests passed.');
