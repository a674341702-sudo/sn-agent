/**
 * Viral short-form commercial direction layer for the existing SN director.
 * Inspired by public workflows (OpenMontage reference-video breakdown and
 * Vedit's shot analysis / edit-decision pipeline); no upstream source code copied.
 * Converts retention and commercial storytelling principles into a prompt
 * contract that the current storyboard + timeline + FFmpeg renderer can consume.
 */
export const VIRAL_DIRECTION_VERSION = '2026.12.1';

export function buildViralCommercialDirection({ duration = 30, ratio = '9:16', industry = '其他门店' } = {}) {
  const seconds = [30, 45, 60].includes(Number(duration)) ? Number(duration) : 30;
  const format = ['9:16', '16:9', '1:1'].includes(ratio) ? ratio : '9:16';
  const vertical = format === '9:16';
  return [
    '【短视频留存与商业广告导演层 v' + VIRAL_DIRECTION_VERSION + '】',
    '先导演、后生成：先确定唯一核心创意和观众看完后应采取的动作，再写分镜；禁止把商家资料简单改写成一串字幕。',
    '开头0–2秒：从真实素材中挑最强视觉证据，采用“结果先行、细节悬念、场景反差、痛点提问”之一；第一镜必须同时给出画面动作、短字幕和旁白钩子。不要用空Logo片头。',
    '叙事节拍：0–2秒钩子；2–6秒交代对象与场景；6–15秒给出最强卖点及可见证据；15秒后补充差异化细节/体验；最后3–4秒明确CTA。按总时长等比例伸缩，不能机械套秒数。',
    '留存剪辑：通常每1.5–2.5秒产生一次有效视觉信息变化，可通过景别、主体、构图、运镜、字幕或声音变化实现；不是强制每两秒硬切。每一镜只承担一个信息任务，连续相邻镜头不得重复同一景别、同一运动方向或同一卖点。',
    '广告摄影：建立镜头（空间/门店）→英雄镜头（主商品/主服务）→证据特写（材质、工艺、设施、真实细节）→体验镜头（仅限素材确有）→品牌/行动收束。优先选择有视觉证据的卖点，不用空泛形容词。',
    '镜头指令必须具体到景别、机位/视角、运动方向、主体焦点和运动幅度；镜头运动必须来自系统支持列表。照片只做受控2D运动/可验证的图生视频，不得声称生成了真实拍摄的移动镜头。',
    '声音设计：旁白是信息主线；音乐节拍辅助剪辑；重要卖点切换可用轻量转场音效；旁白出现时自动压低背景音乐；开头声音与第一画面同步。禁止音乐盖住人声、空白音轨或无意义噪声。',
    '平台交付：主片按' + seconds + '秒制作，画幅' + format + '；若为' + (vertical ? '竖屏' : '非竖屏') + '，主体与字幕按对应安全区排版。另给出2条可替换的开场钩子文案，供后续A/B测试，不擅自改变主片事实。',
    '分镜输出必须严格对应现有系统字段：title、role、visual、caption、narration、seconds、assetIndex、shot_size、story_beat、transition_out、motion、focus_x、focus_y。assetIndex必须引用实际素材索引；每份素材恰好使用一次；秒数总和精确等于目标时长。',
    '商业可信度：价格、优惠、销量、评价、资质、功能、地理位置、服务承诺只可来自商家输入或素材可读信息；不确定内容标记需商家确认。参考片只提取节奏、镜头语法、叙事结构和视觉风格，不复制画面、人物、文案、音乐、水印或品牌。',
    '成片质检：首帧是否抓人；前3秒是否说清主题；卖点是否有真实画面证据；镜头节奏是否有变化但不杂乱；字幕是否可读；人声是否清晰；画面是否无拉伸/花屏/错误素材；结尾是否有明确下一步。'
  ].join('\n');
}
