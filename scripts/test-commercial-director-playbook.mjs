import assert from 'node:assert/strict';
import { buildCommercialDirectorBrief, COMMERCIAL_DIRECTOR_STANDARD_VERSION } from '../src/commercial-director-playbook.js';

const brief = buildCommercialDirectorBrief({
  industry: '酒店民宿',
  duration: 30,
  ratio: '9:16',
  brief: '昆明精品民宿，真实展示客房与窗景',
  referenceNotes: '0-2秒强钩子；2-6秒空间揭示；结尾行动提示'
});
assert.equal(COMMERCIAL_DIRECTOR_STANDARD_VERSION, '2026.12.1');
assert.match(brief, /照片轮播/);
assert.match(brief, /短视频留存与商业广告导演层/);
assert.match(brief, /开头0–2秒/);
assert.match(brief, /每1.5–2.5秒/);
assert.match(brief, /assetIndex必须引用实际素材索引/);
assert.match(brief, /2条可替换的开场钩子文案/);
assert.match(brief, /画面是否无拉伸\/花屏\/错误素材/);
assert.match(brief, /第一帧必须直接给出视觉钩子/);
assert.match(brief, /内部构思3种不同钩子/);
assert.match(brief, /3秒留存、完播率、互动率/);
assert.match(brief, /30秒成片单镜头通常约3–7秒/);
assert.match(brief, /不要为了追求快切把真实素材切得无法看清/);
assert.match(brief, /不得生成虚构顾客/);
assert.match(brief, /先门头\/入口建立地点/);
assert.match(brief, /9:16/);
assert.match(brief, /cinematic_push_in/);
assert.match(brief, /旁白始终清晰优先/);
assert.match(brief, /不复制原片素材/);
assert.match(brief, /全片风格锁/);
assert.match(brief, /双视角分镜审稿/);
assert.match(brief, /摄影指导视角/);
assert.match(brief, /剪辑指导视角/);
assert.match(brief, /六项成片预检/);
assert.match(brief, /运动真实性/);
assert.match(brief, /商家事实与宣传边界/);
assert.match(brief, /不得编造价格、折扣、奖项/);
assert.match(brief, /商家主体真实性/);
assert.match(brief, /不得凭空增加不存在的设备/);
assert.match(brief, /昆明精品民宿/);
assert.match(brief, /0-2秒强钩子/);
assert.doesNotMatch(buildCommercialDirectorBrief({ duration: 999, ratio: 'bad' }), /999秒/);
console.log('Commercial director playbook tests passed.');
