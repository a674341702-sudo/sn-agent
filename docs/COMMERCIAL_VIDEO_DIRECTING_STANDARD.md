# SN 商业宣传片导演标准与开源组件评估

更新时间：2026-12-04

## 产品验收目标

SN 的目标不是“把照片加字幕导出”，而是让商家上传真实素材后，自动完成创意策略、镜头脚本、素材分配、镜头运动、旁白、配乐、字幕、剪辑节奏和 MP4 交付。不能把模板轮播描述成 AI 视频生成；真实图生视频能力必须由已配置且可调用的模型提供。

## 从平台高表现广告中提炼的创作规律

参考 TikTok 官方 SMB Creative Playbook 的创作建议，以及短视频商业叙事案例：

1. **第一帧先抓人，不先放 Logo 片头。** 用门店最有辨识度的真实画面、产品亮点或反差信息建立钩子。
2. **先定叙事结构，再开始剪辑。** 使用“钩子—场景建立—核心卖点—细节证据/真实体验—行动引导”，每个镜头必须推进信息。
3. **镜头有景别变化。** 远景交代空间，中景交代体验，近景/特写展示产品与质感；相邻镜头避免重复相同构图。
4. **转场有理由。** 用硬切保持信息效率；空间连续或揭示关系才使用短叠化。避免每个镜头都套转场。
5. **声音参与叙事。** 旁白清晰优先，音乐控制在背景层；音乐节拍、环境声和镜头切换相互配合。
6. **竖屏要考虑平台界面。** 9:16构图、字幕安全区、主体位置和右侧交互区域必须纳入设计。
7. **运营不是只追求播放量。** 开头吸引目标顾客，中段给出真实可验证的价值，结尾明确引导咨询、预约、到店或购买；同一素材应能生成不同钩子版本用于测试。

这些规律是创作策略，不是保证爆款的公式。平台推荐受账号、受众、内容质量和发布时间等因素共同影响。

## 已接入 SN 的部分

- src/commercial-director-playbook.js：统一商业导演提示标准，按行业、时长、画幅和参考片笔记生成结构化导演指令。
- src/merchant-director-bridge.js：现有云端导演请求已携带导演标准，不改变 SN 首页、编辑器或素材流程。
- backend/cloudbase-ai/index.js：云端模型提示词接收导演标准，并要求返回景别、叙事节拍、运镜、转场和焦点信息；后端规范化这些字段后交给现有时间线。
- src/main.js：把用户选定的画幅和参考片观察笔记传给现有导演。
- scripts/test-commercial-director-playbook.mjs：加入导演标准回归测试。
- Android MediaStore 保存插件的 Java 生成脚本已修正此前导致 APK 编译失败的字符串转义和注册换行问题。

## GitHub 开源项目评估

### PySceneDetect
- 来源：https://github.com/Breakthrough/PySceneDetect
- 许可证：BSD-3-Clause。
- 适合：服务端参考片切点/淡入淡出检测、镜头时长统计、抽帧。
- 不适合：直接放入 GitHub Pages/安卓前端运行；它是 Python + OpenCV 工具，需要后端运行环境。
- 决策：作为参考片分析服务候选，不把 Python 依赖塞进 APK，也不把“切点检测”误称为摄影机运镜识别。

### Timeline Studio（GiiS-AI/ai-video-editor-ai）
- 来源：https://github.com/GiiS-AI/ai-video-editor-ai
- 项目源码声明 MIT；模型、权重、数据集和第三方资源各自有独立许可。
- 值得研究：多轨时间线、字幕/旁白/音乐分轨、预览与导出共用几何、WebCodecs 输出、编辑计划验证、素材本地缓存。
- 决策：只借鉴可验证的时间线/导出一致性和质量门禁思路；不整仓替换 SN，不把它的模型文件直接打包进 APK。

### OpenMontage
- 来源：https://github.com/kilingzhang/openmontage
- 许可证：AGPL-3.0。
- 值得研究：参考视频驱动的创意拆解、分阶段导演流程、可替换模型 Provider、流水线检查点、成片自检。
- 决策：不直接复制其 AGPL 代码进入 SN；只采用通用工作流思想，避免给 SN 引入不必要的许可证义务。

### 其他编辑器/模型
- AI 图生视频模型和代码项目的许可并不相同；模型权重、训练数据、商用范围必须逐项核对。
- GPU 图生视频不可能仅凭“代码开源”就免费在手机端运行。SN 保留现有 Wan 2.2 适配路径，只有真实 GPU 服务和凭证配置后才启用。
- 不整仓搬入大型 React/Electron/桌面编辑器，以免破坏当前 Vanilla JS + Vite + Capacitor 架构。

## 平台创意与运营补充（2026）

结合 TikTok for Business 当前创意指南，SN 的商业广告默认采用“Hook—Body—Close”结构：开头尽早交代价值，中段展示真实产品/服务与差异点，结尾给出自然、明确的下一步。竖屏 9:16、清晰字幕和安全区、音乐/旁白配合、快慢节奏变化、持续测试不同开头与 CTA，均纳入导演提示。

运营测试不能只比较播放量。至少记录：
- 前 3 秒留存与前 6 秒流失：判断开头是否抓住目标人群
- 平均观看时长、完播率：判断叙事和剪辑节奏
- 评论、收藏、分享：判断内容是否有参考价值
- 主页访问、私信咨询、预约/到店线索：判断商业转化
- 不同开头、卖点顺序和 CTA 的版本表现：用于下一轮迭代

数据不足时不宣称某个模板“必爆”；根据实际账号反馈更新创意，不机械追热点。

## 后续质量门禁

每次成片至少检查：
- 素材是否全部且仅使用一次，画面顺序是否符合商家真实场景。
- 开头是否在前1–2秒建立钩子。
- 镜头景别、运动方向和构图是否有变化，且不产生照片外的虚构空间。
- 字幕是否清晰、不过度遮挡主体。
- 旁白是否完整、可听、与镜头对应；背景音乐是否压低。
- 预览和导出画面是否一致；视频编码、画幅、时长、音轨和文件保存是否通过验证。
- 无 API Key/无 GPU 时必须明确降级，不得把静态运镜伪装成真实 AI 图生视频。

## 参考资料

- TikTok Creative Advertising Guide（当前版）：https://ads.tiktok.com/business/en/guides/what-is-ad-creative-guide
- TikTok Video Advertising Guide for Small Businesses：https://ads.tiktok.com/business/en/guides/video-advertising-guide
- TikTok Creative Best Practices：https://ads.tiktok.com/business/en/blog/creative-best-practices-top-performing-ads
- TikTok SMB Creative Playbook 2025：https://ads.tiktok.com/business/library/TikTok_SMB_Creative_Playbook_2025.pdf
- TikTok Storytelling Formats：https://www.tiktok.com/business/library/Storytelling_Formats_One_Pager_SMB.pdf
- PySceneDetect：https://github.com/Breakthrough/PySceneDetect
- Timeline Studio：https://github.com/GiiS-AI/ai-video-editor-ai
- OpenMontage：https://github.com/kilingzhang/openmontage
