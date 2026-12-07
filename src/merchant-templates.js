import { MERCHANT_SHOT_EXTENSIONS } from './merchant-shot-expansion.js';

/**
 * 小智商家短视频行业镜头模板。
 * 模板提供拍摄建议和字幕草稿，不伪造门店事实；商家具体卖点仍以用户填写内容为准。
 */
export const MERCHANT_SHOT_TEMPLATES = {
  '餐饮探店': [
    { role: '开场吸引', caption: '今天带你看看这家店', tip: '先拍门头或最有辨识度的招牌菜' },
    { role: '招牌展示', caption: '招牌特色，近距离看细节', tip: '拍菜品全景，再补一段食材或摆盘特写' },
    { role: '环境氛围', caption: '用餐环境与店内氛围', tip: '横向扫过用餐区，尽量保持镜头稳定' },
    { role: '制作过程', caption: '看看美味是怎样呈现的', tip: '拍制作、出餐或服务过程，注意征得工作人员同意' },
    { role: '活动信息', caption: '到店活动以商家现场说明为准', tip: '拍菜单、价目牌或真实活动信息' },
    { role: '到店引导', caption: '收藏起来，下次到店看看', tip: '最后拍门头、定位标识或交通指引' }
  ],
  '商品宣传': [
    { role: '产品亮相', caption: '先来看看这款产品', tip: '用干净背景拍产品整体外观' },
    { role: '核心细节', caption: '细节之处，也值得认真看看', tip: '靠近拍材质、做工和关键功能' },
    { role: '使用场景', caption: '放进真实场景里看看效果', tip: '拍实际使用过程，不夸大产品能力' },
    { role: '规格展示', caption: '规格与信息看清楚', tip: '拍包装、参数或标签，避免信息模糊' },
    { role: '优势说明', caption: '适合自己的，才是值得选的', tip: '用真实对比或细节支撑卖点' },
    { role: '购买引导', caption: '想了解更多，可以进店咨询', tip: '拍陈列位置、门店招牌或购买方式' }
  ],
  '服装穿搭': [
    { role: '整体穿搭', caption: '今天分享一组穿搭灵感', tip: '拍完整上身效果，人物尽量自然站立' },
    { role: '面料细节', caption: '面料和做工，近距离看看', tip: '拍布料纹理、走线和细节' },
    { role: '上身效果', caption: '不同角度看看实际版型', tip: '拍正面、侧面和背面，避免过度滤镜' },
    { role: '搭配建议', caption: '换个搭配，呈现不同感觉', tip: '展示鞋包或配饰等搭配组合' },
    { role: '店内陈列', caption: '店内还有更多款式可以挑选', tip: '拍整洁的货架和当季陈列' },
    { role: '到店引导', caption: '欢迎到店试穿，找到适合自己的风格', tip: '拍门头或试衣区，注意顾客肖像授权' }
  ],
  '美容美发': [
    { role: '空间展示', caption: '先看看门店环境', tip: '拍接待区、护理区或造型区' },
    { role: '服务项目', caption: '了解门店提供的服务项目', tip: '拍项目介绍或设备，避免医疗化承诺' },
    { role: '操作细节', caption: '服务过程与细节展示', tip: '拍工作人员操作，先取得顾客同意' },
    { role: '产品工具', caption: '常用产品与工具一览', tip: '拍产品标签、工具和卫生细节' },
    { role: '效果展示', caption: '实际效果以个人情况为准', tip: '使用真实案例并取得肖像与作品授权' },
    { role: '预约引导', caption: '想了解项目，可以先预约咨询', tip: '拍门店联系方式或预约方式' }
  ],
  '酒店民宿': [
    { role: '外观位置', caption: '先看看住宿空间的位置与外观', tip: '拍入口、楼栋或周边环境' },
    { role: '房间全景', caption: '房间布局一镜看清', tip: '从门口缓慢推进，展示整体布局' },
    { role: '设施细节', caption: '常用设施与细节展示', tip: '拍床品、卫浴、窗景和实际设施' },
    { role: '公共空间', caption: '公共区域与休闲空间', tip: '拍真实可使用的公共区域' },
    { role: '周边交通', caption: '周边交通与出行信息', tip: '拍周边道路、入口或真实地图指引' },
    { role: '预订引导', caption: '入住日期与房态请提前咨询', tip: '拍前台或预订方式，不展示住客隐私' }
  ],
  '休闲娱乐': [
    { role: '氛围开场', caption: '周末来看看这里有什么新体验', tip: '先拍门头或最有氛围的区域' },
    { role: '项目展示', caption: '主要体验项目一览', tip: '拍实际开放的体验项目' },
    { role: '现场过程', caption: '跟着镜头看看现场体验', tip: '拍操作过程，注意安全规范' },
    { role: '空间环境', caption: '场地环境与设施细节', tip: '拍空间全景和关键设施' },
    { role: '消费信息', caption: '价格与规则以现场公示为准', tip: '拍清晰价目和服务规则' },
    { role: '到店引导', caption: '收藏起来，计划一次体验', tip: '拍地址标识和预约入口' }
  ],
  '健身运动': [
    { role: '训练空间', caption: '先看看训练空间与整体环境', tip: '用全景展示真实训练区域与动线' },
    { role: '核心器械', caption: '常用训练器械与设施一览', tip: '拍摄实际开放使用的器械与设施' },
    { role: '训练动作', caption: '不同训练动作的现场展示', tip: '使用规范动作示范，避免危险模仿' },
    { role: '课程体验', caption: '课程内容与训练氛围', tip: '只展示实际开设的课程与真实场景' },
    { role: '教练指导', caption: '专业指导与训练细节', tip: '展示真实指导过程，先取得出镜者同意' },
    { role: '体验引导', caption: '想了解课程，可以预约到店体验', tip: '展示真实前台、联系方式或预约方式' }
  ],
  '其他门店': [
    { role: '门店亮相', caption: '今天带你认识这家门店', tip: '拍门头和店内整体环境' },
    { role: '核心产品', caption: '看看门店的特色产品', tip: '选择最能代表门店的产品拍特写' },
    { role: '服务过程', caption: '真实服务过程展示', tip: '拍摄前先征得工作人员及顾客同意' },
    { role: '细节特色', caption: '从细节了解门店特色', tip: '拍设备、陈列、包装或制作细节' },
    { role: '顾客价值', caption: '适合自己的服务，可以到店了解', tip: '只展示真实服务信息，不编造评价' },
    { role: '到店引导', caption: '欢迎到店了解更多', tip: '拍门头、地址标识或联系方式' }
  ]
};


/** Infer the closest merchant template from the user's brief; generic shops never default to restaurants. */
export function inferMerchantIndustry(brief = '') {
  const text = String(brief || '').toLowerCase();
  if (/酒店|民宿|客房|住宿|入住|旅馆/.test(text)) return '酒店民宿';
  if (/美容|美发|美甲|美睫|护肤|美业|理发|造型/.test(text)) return '美容美发';
  if (/服装|穿搭|鞋包|女装|男装|童装|服饰|试穿/.test(text)) return '服装穿搭';
  if (/健身|健身房|瑜伽|普拉提|力量训练|私教|运动馆|训练馆/.test(text)) return '健身运动';
  if (/餐饮|饭店|餐厅|火锅|烧烤|咖啡|奶茶|小吃|菜品|美食|烘焙/.test(text)) return '餐饮探店';
  if (/商品|零售|电商|产品上新|数码|家居|百货|专卖店/.test(text)) return '商品宣传';
  if (/娱乐|游乐|桌游|KTV|电玩|密室|体验馆/.test(text)) return '休闲娱乐';
  return '其他门店';
}

const FALLBACK_STORY_BEATS = ['hook', 'reveal', 'setup', 'detail', 'proof', 'experience', 'detail', 'atmosphere', 'trust', 'cta'];
const FALLBACK_SHOT_SIZES = ['wide', 'close_up', 'medium', 'detail', 'close_up', 'wide', 'detail', 'wide', 'medium', 'wide'];
const FALLBACK_CAMERA_MOTIONS = [
  'cinematic_push_in',
  'reveal_left_to_right',
  'cinematic_pull_out',
  'tilt_reveal_up',
  'cinematic_push_in',
  'cinematic_pull_out'
];
// Reserve soft dissolves for story reveals and proof beats; keep the hook,
// setup, detail and CTA crisp so the edit has contrast instead of fading every cut.
const FALLBACK_TRANSITIONS = ['cut', 'crossfade', 'cut', 'cut', 'crossfade', 'cut', 'cut', 'crossfade', 'cut', 'cut'];

// Match the camera move to what the shot is trying to communicate.
// These are restrained 2D moves; they do not invent unseen room geometry.
function getFallbackCameraMotion(role, shotSize, beatIndex, finalBeatIndex = 5) {
  const label = String(role || '');
  if (/门头|店招|招牌|外观|门店亮相|开场吸引/.test(label)) {
    return beatIndex % 2 === 0 ? 'reveal_left_to_right' : 'reveal_right_to_left';
  }
  // Finish by widening back out to the complete venue or its booking cue.
  if (/结尾|引导|优惠|到店|行动|预订|预约/.test(label) || beatIndex === finalBeatIndex) {
    return 'cinematic_pull_out';
  }
  if (/房间|客房|空间|环境|公共区域|大厅|全景|交通|周边|位置/.test(label) || shotSize === 'wide') {
    return beatIndex % 2 === 0 ? 'cinematic_pull_out' : 'reveal_right_to_left';
  }
  if (/细节|菜品|产品|设施|制作|操作|材质/.test(label) || shotSize === 'detail' || shotSize === 'close_up') {
    return 'cinematic_push_in';
  }
  if (beatIndex === 3) return 'tilt_reveal_up';
  return beatIndex % 2 === 0 ? 'cinematic_push_in' : 'reveal_right_to_left';
}

function varyRepeatedFallbackMotion(motion, role, shotSize, beatIndex, previousMotion, finalBeatIndex = 5) {
  if (!motion || motion !== previousMotion) return motion;
  const label = String(role || '');
  // Keep the final pull-back as a deliberate visual landing for the CTA.
  if (/结尾|引导|优惠|到店|行动|预订|预约/.test(label) || beatIndex === finalBeatIndex) return motion;
  // Consecutive close details should not feel like the same digital zoom.
  if (/细节|菜品|产品|设施|制作|操作|材质/.test(label) || shotSize === 'detail' || shotSize === 'close_up') {
    return beatIndex % 2 === 0 ? 'tilt_reveal_up' : 'reveal_left_to_right';
  }
  // For repeated wide/environment moves, change the axis rather than reversing
  // the same zoom; this creates a clearer change of viewpoint between photos.
  if (/房间|客房|空间|环境|公共区域|大厅|全景|交通|周边|位置/.test(label) || shotSize === 'wide') {
    return beatIndex % 2 === 0 ? 'tilt_reveal_down' : 'cinematic_push_in';
  }
  return beatIndex % 2 === 0 ? 'tilt_reveal_up' : 'cinematic_pull_out';
}

export function getMerchantShotPlan(industry, count = 6) {
  const base = MERCHANT_SHOT_TEMPLATES[industry] || MERCHANT_SHOT_TEMPLATES['其他门店'];
  const source = [...base, ...(MERCHANT_SHOT_EXTENSIONS[industry] || MERCHANT_SHOT_EXTENSIONS['其他门店'])];
  const requestedCount = Math.max(1, Math.min(10, Math.floor(Number(count) || 1)));
  // Preserve the proven six-photo story. Only use the extended beats when
  // the merchant has supplied seven to ten photos.
  const storyBeats = requestedCount > 6 ? FALLBACK_STORY_BEATS : ['hook', 'reveal', 'setup', 'detail', 'proof', 'cta'];
  const finalBeatIndex = storyBeats.length - 1;
  const plan = Array.from({ length: requestedCount }, (_, index) => {
    const item = source[index % source.length];
    const beatIndex = index % storyBeats.length;
    const shotSize = item.shot_size || (/门头|外观|全景|空间|环境|房间/.test(item.role) ? 'wide' :
      /细节|特写|菜品|产品|设施/.test(item.role) ? 'detail' : FALLBACK_SHOT_SIZES[beatIndex]);
    return {
      ...item,
      role: item.role + (index >= source.length ? '（补充镜头）' : ''),
      // Even without a remote director service, fallback shots follow a
      // recognizable hook → reveal → setup → detail → proof → CTA rhythm.
      story_beat: item.story_beat || storyBeats[beatIndex],
      shot_size: shotSize,
      motion: item.motion || getFallbackCameraMotion(item.role, shotSize, beatIndex, finalBeatIndex),
      transition_out: item.transition_out || FALLBACK_TRANSITIONS[beatIndex]
    };
  });
  // Only adjust locally generated fallback moves. Explicit template/director
  // motions remain untouched, and the CTA pull-back remains a purposeful ending.
  return plan.map((shot, index) => {
    const previous = plan[index - 1];
    if (shot.motion !== previous?.motion || shot.motion !== getFallbackCameraMotion(
      shot.role.replace('（补充镜头）', ''), shot.shot_size, index % storyBeats.length, finalBeatIndex
    ) || shot.motion === 'cinematic_pull_out' && (index % storyBeats.length) === finalBeatIndex) return shot;
    return {
      ...shot,
      motion: varyRepeatedFallbackMotion(
        shot.motion, shot.role, shot.shot_size,
        index % storyBeats.length, previous.motion, finalBeatIndex
      )
    };
  });
}
