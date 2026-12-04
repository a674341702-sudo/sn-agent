# SN 统一 AI 服务接口约定

## 目标

SN 前端只配置一个 HTTPS 服务入口。统一网关由 `backend/modelscope-tts` 提供，承载 AI 导演、商家素材视觉理解、参考视频分析、中文配音、图生视频和可选增强能力。浏览器不保存上游云厂商密钥。

## 前端配置

`public/xiaozhi-config.js` 当前使用：

```js
window.XIAOZHI_CONFIG = Object.freeze({
  aiEndpoint: 'https://你的统一网关域名',
  ttsEndpoint: 'https://你的统一网关域名'
});
```

兼容 `ttsEndpoint` 旧配置。API Secret、云访问密钥或签名凭据严禁写入前端配置、APK 或公开仓库。

## 接口清单

| 能力 | SN 网关路由 | 前端客户端 | 当前实现 |
|---|---|---|---|
| 服务健康 | GET `/health` | `ai-service-client.js` | 网关健康与当前 TTS 引擎状态 |
| Provider 状态 | GET `/v1/providers` | `ai-service-client.js`、导演桥接 | 供应商凭据状态、远程调用启用状态；不返回密钥 |
| 能力清单 | GET `/v1/capabilities` | `image-to-video-client.js` | 报告可执行能力与 Provider 状态 |
| AI 导演/文案/分镜 | POST `/v1/director/generate` | `merchant-director-bridge.js` | OpenAI-compatible Chat 代理与分镜归一化 |
| 商家素材视觉理解 | POST `/v1/media/vision` | `vision/merchant-media-client.js` | 多图片视觉代理；视频文件保留为视频素材元数据 |
| 参考视频视觉拆解 | POST `/v1/video/vision` | `vision/reference-video-client.js` | 接收最多5张用户主动选择的关键帧并返回抽象镜头分析 |
| 参考片镜头切点 | POST `/v1/video/analyze` | `vision/reference-video-client.js` | 本机服务端 PySceneDetect 切点分析 |
| 图生视频任务创建 | POST `/v1/video/generate` | `image-to-video-client.js` | 可配置供应商适配器；支持同步 MP4 或异步任务编号 |
| 图生视频任务状态 | GET `/v1/video/jobs/{job_id}` | `image-to-video-client.js` | 代理上游任务状态 |
| 图生视频结果下载 | GET `/v1/video/jobs/{job_id}/result` | `image-to-video-client.js` | 校验并返回 MP4 |
| 中文音色目录 | GET `/v1/voices` | `tts/remote-tts-client.js` | 返回当前实际启用引擎的音色目录；默认 Edge 在线中文音色 |
| 中文语音合成 | POST `/v1/tts` | `tts/remote-tts-client.js` | 默认 Edge TTS；配置远程 TTS Provider 后可代理到上游 |
| 原创配乐 | POST `/v1/music/generate` | `music/remote-music-client.js` | 远程音乐 Provider 代理；必须返回商用授权标记，否则拒绝导入 |
| 图片生成 | POST `/v1/images/generate` | `provider-adapter-client.js` | OpenAI-compatible 图片生成代理 |
| 语音识别/字幕 | POST `/v1/audio/transcriptions` | `provider-adapter-client.js` | multipart 文件代理 |
| 图片增强/放大 | POST `/v1/images/upscale` | `provider-adapter-client.js` | multipart 图片处理代理 |

这些路由和通用代理适配器已经存在于仓库代码中。路由存在不代表上游供应商已经配置或真实调用验收通过；不同厂商若不遵循对应协议，仍需增加专用字段映射器。

## 远程供应商接入规则

供应商槽位及环境变量见 `backend/modelscope-tts/.env.example`。每个槽位需要 Provider 名称、HTTPS Base URL、API Key 和模型名。可用 `*_API_PATH` 覆盖默认 API 路径。

- 导演、视觉、图片生成等 JSON 能力使用约定的 OpenAI-compatible 请求结构。
- 文件类能力由服务端以 multipart 方式转发，浏览器不提供上游 URL 或 API Key。
- 图生视频供应商必须支持任务创建、状态查询、结果下载；不兼容时需要专用适配器。
- 配乐必须返回 MP3/WAV，并提供 `X-Music-License` 与 `X-Music-Commercial-Use: true`；缺少明确商用许可时拒绝导入。
- TTS 固定音色 ID 可通过 `SN_TTS_VOICE_MAP` 映射到供应商音色 ID。

## 成本保护（默认关闭远程供应商）

远程 Provider 调用默认 fail-closed：

- `SN_PROVIDER_CALLS_ENABLED=false`
- `SN_PROVIDER_DAILY_CALL_LIMIT=0`

即使填写了全部 API 凭据，远程供应商仍保持 `disabled_by_admin`，调用返回 403，不会转发到上游。只有管理员明确设置 `SN_PROVIDER_CALLS_ENABLED=true` 且配置正数 `SN_PROVIDER_DAILY_CALL_LIMIT` 后，才允许远程调用；达到每个 Provider 槽位的进程内每日调用上限后返回 429。

该每日计数是额外保护，不是跨实例、跨重启的账单级硬限额。启用前仍必须在供应商控制台设置免费额度、余额提醒和每日预算。系统不自动切换到另一个收费供应商。远程音乐失败时，前端只回退本机原创配乐。

默认中文 TTS 使用 Edge 在线语音服务，服务端会限制请求频率并检查 WAV 非静音；它不是本地离线引擎，不能保证上游长期免费或中国大陆网络始终可达。商用前需核对上游服务条款。

## 当前真实状态（2026-12-04）

- 统一网关主服务是 `backend/modelscope-tts`。仓库已有 Provider Registry、通用 Provider Gateway 和上表列出的路由。
- GitHub Actions 的 Docker 工作流会构建服务镜像、运行参考视频分析与 Provider 测试，并进行六种中文音色的真实语音冒烟测试。本轮已把 `test_provider_gateway` 纳入工作流，并加入远程调用默认关闭及每日上限保护。
- **线上服务需要重新部署核对**：前端配置仍指向 `https://a674341702-xiaozhi-tts.ms.show`，但此前该域名的 `/v1/providers` 返回 404，而当前仓库代码已有该路由。这说明线上部署版本与仓库代码不一致，不能通过只改前端 URL 解决。
- 下一步应将 `backend/modelscope-tts` 目录重新部署到现有 ModelScope Docker 创空间，先验证 `/health`、`/v1/providers`、`/v1/capabilities`、`/v1/voices)，再在不启用远程供应商调用的情况下做路由验收。
- 远程 API Key 应在接口验收之后逐项配置；每个供应商先核对免费额度、请求格式和计费规则，再单独启用并设每日上限。
- `backend/gpu-ai-service` 是另一套本地/自托管模型服务实验后端，不作为当前统一网关的首选入口。
