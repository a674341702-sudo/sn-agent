/**
 * Commercial short-video directing standard distilled from platform creative
 * guidance and repeatable high-performing ad structures.
 *
 * This is a prompt contract for the existing SN director, not a replacement
 * editor or a claim that still photos become real camera footage.
 */
import { buildViralCommercialDirection } from './viral-commercial-direction.js';

export const COMMERCIAL_DIRECTOR_STANDARD_VERSION = '2026.12.1';

const INDUSTRY_DIRECTION = {
  '餐饮探店': '先建立门店真实位置感，再用招牌菜/饮品作为欲望镜头，补充制作或上桌细节，最后回到门头或真实到店信息。食物镜头强调色泽、热气、质地和摆盘；不得虚构食材、口味、销量。',
  '酒店民宿': '先门头/入口建立地点，再展示房间整体空间，接着床品、卫浴、窗景等真实设施细节，最后给出真实预订咨询入口。空间镜头优先稳定广角和缓慢横移。',
  '商品宣传': '先用最有辨识度的商品外观抓住注意力，再展示材质、结构、使用场景和包装规格，最后引导了解或进店。所有功能和参数必须来自商家资料。',
  '美容美发': '先呈现干净专业的空间，再展示真实服务准备、操作细节和经授权的案例，最后引导预约。不得作医疗化、保证性效果承诺。',
  '服装穿搭': '先呈现完整上身轮廓，再用面料、版型、走线等细节建立质感，补充真实搭配场景，最后引导到店试穿。',
  '休闲娱乐': '先展示最有吸引力的真实体验场景，再说明项目内容，补充设施和现场氛围，最后给出真实预约或到店方式。',
  '其他门店': '先交代门店主体，再呈现核心产品/服务、真实细节和体验场景，最后以门头、品牌或真实联系方式收尾。'
};

export function buildCommercialDirectorBrief({
  industry = '其他门店',
  duration = 30,
  ratio = '9:16',
  brief = '',
  referenceNotes = ''
} = {}) {
  const seconds = [30, 45, 60].includes(Number(duration)) ? Number(duration) : 30;
  const format = ['9:16', '16:9', '1:1'].includes(ratio) ? ratio : '9:16';
  const industryPlan = INDUSTRY_DIRECTION[industry] || INDUSTRY_DIRECTION['其他门店'];
  const notes = String(referenceNotes || '').trim().slice(0, 3000);
  return [
    '【SN商业宣传片导演标准 v' + COMMERCIAL_DIRECTOR_STANDARD_VERSION + '】',
    buildViralCommercialDirection({ industry, duration: seconds, ratio: format }),
    '最终交付必须像一条有明确创意、镜头设计和声音节奏的商业宣传片，不得做成照片轮播、模板字幕堆叠或全片同一种推拉。',
    '目标平台：抖音/视频号/小红书竖屏优先；画幅：' + format + '；总时长：' + seconds + '秒。',
    '第一帧必须直接给出视觉钩子：使用最有吸引力且真实的门店/产品画面，不要先放大Logo、黑场或片头标题卡。前1–2秒建立“这是什么/为什么值得看”。',
    '开头创意策略：先在内部构思3种不同钩子（产品/场景直接展示、顾客痛点提问、反差或细节揭示），根据目标客群和商家真实卖点选出最有说服力的一种；不得为了吸睛编造事实。选中的钩子必须落实到第一个镜头画面、字幕和旁白。',
    '运营策略：成片必须让观众在前3秒知道主题，前6秒看到核心价值；结尾行动引导具体到咨询、预约、到店或了解产品。建议同一素材后续测试不同开头和CTA版本，观察3秒留存、完播率、互动率、点击/咨询转化，不把播放量当唯一指标；表现疲劳时优先替换开头、节奏和卖点顺序。',
    '真实感策略：商家真实环境、真实商品、真实服务和可验证信息优先；如果缺少人物素材，不得生成虚构顾客或假装真实体验。',
    '叙事采用“钩子→建立场景→核心卖点→细节证据/真实体验→明确行动引导”。每一镜头必须推进信息，不得重复展示同一卖点。',
    '行业导演策略：' + industryPlan,
    '镜头语言：按内容选择远景/中景/近景/细节特写；相邻镜头必须有景别或视角变化。门头用揭示/轻推，空间用稳定横移或缓慢拉开，产品/菜品用克制微距推进，人物/服务用自然中景；禁止所有镜头统一慢推。',
    '运镜约束：只使用当前系统支持的 cinematic_push_in、cinematic_pull_out、reveal_left_to_right、reveal_right_to_left、tilt_reveal_up、tilt_reveal_down、pan_left_to_right、pan_right_to_left、push_in、pull_out、tilt_up、tilt_down。照片不能展示原图之外的新空间，不能假装真实移动摄影。',
    '剪辑节奏：开头镜头短而有力；信息密集处使用干净硬切；只有空间连续、情绪铺垫或揭示镜头才使用短叠化。不要每个镜头都转场，不要无意义闪白、旋转、抖动和花屏特效。',
    '节奏原则：按实际素材数量安排5–10个有功能的镜头；30秒成片单镜头通常约3–7秒，45/60秒按总时长和素材数量同比放宽。开头钩子与CTA可以更短，核心卖点和空间展示可以稍长；不要为了追求快切把真实素材切得无法看清。所有镜头时长总和必须精确等于总时长。',
    '字幕：每镜头一句短句，尽量不超过14个汉字；避免遮挡主体、招牌、商品关键细节；竖屏底部和右侧避开平台交互安全区。不要整段旁白逐字铺满画面。',
    '旁白：口语化、像专业品牌片解说；开头不要“大家好”；只说素材和商家资料能够证明的事实。30秒旁白约90–130汉字，45秒约130–190汉字，60秒约180–250汉字；镜头旁白拼接后语义连贯，不重复、不喊口号。',
    '声音：旁白始终清晰优先；音乐只做情绪底色，不盖过人声；开场可用轻微真实环境声/节奏起音，卖点切换处与画面节奏对齐。不要把参考片音乐、配音或音效直接搬入成片。',
    '色彩与质感：保持真实商业摄影观感，统一白平衡、曝光和饱和度；避免过度锐化、过曝、荧光色、AI塑料感。不同素材之间优先统一色温和明暗。',
    '素材规则：每张商家素材恰好使用一次；第一张素材固定作为门店/品牌开场依据；不新增不存在的人物、菜品、家具、设施、文字、商标、价格、评价、资质或优惠。',
    '交付检查：镜头顺序有故事、景别变化明显、字幕可读、旁白与画面对应、结尾有行动引导；任何不确定信息标记“需商家确认”。',
    notes ? '【参考片观察笔记，仅学习抽象方法，不复制原片素材】\n' + notes : '',
    '【商家需求】' + String(brief || '').trim().slice(0, 1500)
  ].filter(Boolean).join('\n');
}
