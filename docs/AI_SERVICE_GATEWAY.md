# SN 统一 AI 服务接口约定

## 目标

SN 前端只配置一个 HTTPS 服务入口。导演、素材理解、视频解析、中文配音和配乐由服务端统一调度。浏览器不保存云厂商密钥，不直接调用需要签名的云 API。

## 前端配置

在部署环境注入：

```js
globalThis.XIAOZHI_CONFIG = {
  aiEndpoint: 'https://你的统一服务域名'
};
```

兼容旧配置 `ttsEndpoint`，以便现有腾讯云/ModelScope 配音服务迁移期间不被破坏。禁止把 API Secret、云访问密钥或签名凭据写入前端配置。

## 完整接口清单与接入状态

所有上游 API Key 只保存在 ModelScope/后端服务的 Secrets 中。浏览器只调用 SN 自己的 HTTPS 网关。

| 能力 | SN 网关路由 | 前端客户端 | 自动制作流程 |
|---|---|---|---|
| 服务健康 | GET `/health` | `ai-service-client.js` | 启动诊断 |
| Provider 状态 | GET `/v1/providers` | `ai-service-client.js` | 导演调用前检查 |
| 能力清单 | GET `/v1/capabilities` | `image-to-video-client.js` | 图生视频调用前检查 |
| AI 导演/文案/分镜 | POST `/v1/director/generate`（兼容 `/v1/production/plan`） | `merchant-director-bridge.js` | 路由已实现；需配置模型并完成线上联调 |
| 商家素材视觉理解 | POST `/v1/media/vision`（兼容 `/v1/media/analyze`） | `vision/merchant-media-client.js` | 路由已实现；需配置模型并完成线上联调 |
| 参考片视觉拆解 | POST `/v1/video/vision`（兼容 `/v1/video/analyze`） | `vision/reference-video-client.js` | 关键帧分析路由已实现；需线上联调 |
| 参考片镜头切点 | POST `/v1/video/analyze` | `vision/reference-video-client.js` | 参考视频研究室已接入 |
| 图生视频任务创建 | POST `/v1/video/generate` | `image-to-video-client.js` | 主镜头增强，用户明确勾选后调用 |
| 图生视频任务状态 | GET `/v1/video/jobs/{job_id}` | `image-to-video-client.js` | 图生视频轮询 |
| 图生视频结果下载 | GET `/v1/video/jobs/{job_id}/result` | `image-to-video-client.js` | 图生视频轮询完成后下载 |
| 中文音色目录 | GET `/v1/voices` | `tts/remote-tts-client.js` | 统一网关返回空目录和未配置状态；本地/系统语音另行使用 |
| 中文语音合成 | POST `/v1/tts` | `tts/remote-tts-client.js` | 统一网关返回明确 501；真实 TTS 适配器待接入 |
| 原创配乐 | POST `/v1/music/generate` | `music/remote-music-client.js` | 返回明确 501；前端使用本机原创配乐，不自动切换收费服务 |
| 图片生成 | POST `/v1/images/generate` | `provider-adapter-client.js` | 路由占位已实现，返回 501；供应商适配器待接入 |
| 语音识别/字幕 | POST `/v1/audio/transcriptions` | `provider-adapter-client.js` | 路由占位已实现，返回 501；供应商适配器待接入 |
| 图片增强/放大 | POST `/v1/images/upscale` | `provider-adapter-client.js` | 路由占位已实现，返回 501；供应商适配器待接入 |

旧的 `/v1/production/plan`、`/v1/media/analyze` 和 `/v1/storyboard/generate` 属于规则化兼容接口，不是当前云端视觉导演主链路。

## 关键数据约定

### 导演计划

请求包含商家资料、素材元数据、目标时长，以及可选的 `reference_video_notes`、`reference_keyframes_seconds` 和 `reference_video_duration`。参考视频字段只携带用户主动整理的观察笔记和本机抽取的关键帧时间点，不上传或复制参考视频画面/声音；后续视觉解析服务必须另行获得用户授权后才可接收压缩关键帧。返回必须包含：

- `success: true`
- `content.narration`：中文旁白
- `content.captions`：字幕数组
- `storyboard`：按时间顺序排列的镜头数组

当前后端每个镜头返回 `asset_index`、`role`、`caption`、`tip` 和可选 `motion`。`motion` 仅允许 `push_in`、`pull_out`、`pan_left_to_right`、`pan_right_to_left`、`tilt_up`、`tilt_down`；前端将其转换为真实照片运动关键帧。未返回或不受支持的值会回退到角色驱动的安全运镜。不能只返回通用文案。

### 素材理解

配置统一 `aiEndpoint` 后即可调用商家素材视觉接口；也可用 `mediaAnalysisEndpoint` 单独覆盖。两者均未配置时不上传，继续本地规则编排。每次最多12个文件、单文件不超过40MB、总计不超过120MB。GPU 后端接收经用户操作上传的素材；图片直接交给本机视觉模型，视频通过容器内 `ffmpeg/ffprobe` 临时抽取15%、50%、85%三个关键帧后交给模型，返回类型、场景标签、主体、OCR、置信度及建议镜头角色。视频理解目前是稀疏关键帧抽样，不代表完整逐帧/音轨分析。前端只接受完整且索引唯一的分析结果，再将其作为 `visual_analysis` 交给导演服务；分析失败不会清空或丢弃原素材。低置信度不得强行分类；商家可手动修改。

### 视频解析

配置统一 `aiEndpoint` 后即可调用参考视频视觉接口；也可用 `videoAnalysisEndpoint` 单独覆盖。只有用户主动点击“AI解析关键帧”时，前端才上传本机抽取的最多5张压缩JPEG关键帧、时间戳和视频时长；未配置时关键帧仅留在本机。GPU 后端分析关键帧并只提取节奏、镜头长度、景别、运动、色彩等抽象特征，返回的分段摘要会加入导演参考笔记；不得复制参考视频的受版权保护画面、音乐、文案或逐镜头表达。

### 配乐

生成原创音乐或使用许可清晰的可商用曲库。返回 MP3/WAV 音频，并通过 `X-Music-License` 和 `X-Music-Commercial-Use: true` 明确标注商用授权；缺少授权头、音频格式不符、文件过小或过大时，前端拒绝导入。免费额度不足时返回 `quota_exceeded`，前端只回退本机原创配乐，不会自动改用收费供应商。不得将空音频或静音文件报告为成功。

## 免费额度与成本保护

- 默认关闭未配置能力；不自动开通付费服务。
- 服务端为每个 provider 配置免费额度/调用上限、最大上传大小、最大时长、超时和并发限制。
- 超出免费额度时返回明确的 `quota_exceeded`，前端停止请求，不自动切换到收费供应商。
- 云密钥只保存在服务端环境变量/密钥管理服务。
- 图片/视频上传应采用短期授权 URL；默认不长期保存商家原始素材。
- 每次调用记录 provider、模型、耗时、字节数、免费额度消耗估算和失败原因，不记录不必要的商家隐私内容。

## 当前真实状态（2026-12-04）

- SN 的统一网关主服务是 `backend/modelscope-tts`，不是单独的 `backend/gpu-ai-service`。它已经包含 `/v1/providers`、`/v1/capabilities`、导演、商家视觉、参考视频视觉、图片生成、图片增强、ASR、配乐、图生视频任务、音色目录和 TTS 路由。
- `backend/modelscope-tts/provider_registry.py` 与 `provider_gateway.py` 提供服务端密钥注册和通用代理适配。API Key 只从服务端环境变量读取，不从浏览器传入。
- 通用代理要求供应商遵循约定协议；若供应商字段、任务状态或音频返回格式不同，仍需增加对应厂商映射器。配置完整仅代表适配器可尝试调用，不等于上游真实调用已经验收。
- `backend/modelscope-tts` 的 Docker/语音冒烟工作流会构建镜像、检查 Provider 路由并测试六种中文音色；本轮已把 Provider Gateway 单元测试纳入该工作流。
- **线上服务当前需要重新部署核对**：前端配置仍指向 `https://a674341702-xiaozhi-tts.ms.show`，但此前访问该域名的 `/v1/providers` 返回 404，而仓库当前 `backend/modelscope-tts/app.py` 已有该路由。这说明线上部署版本与仓库代码不一致，不能只改前端地址来解决。
- 下一步应将 `backend/modelscope-tts` 目录重新部署到现有 ModelScope Docker 创空间，先验证 `/health`、`/v1/providers`、`/v1/capabilities`、`/v1/voices`，再逐项填写 API Key 并做真实调用。不要覆盖或改动其他独立服务空间。
- `backend/gpu-ai-service` 是另一套本地/自托管模型服务实验后端，不作为当前统一网关的首选入口。
