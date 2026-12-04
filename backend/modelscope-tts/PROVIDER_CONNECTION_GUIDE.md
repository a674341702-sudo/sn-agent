# SN 第三方 API 接入清单

SN 的服务端统一网关已提供标准入口。后续接入 API 时，只需在部署平台的环境变量/Secrets 中填写对应能力配置；不要把 Key 发给前端，也不要提交到 GitHub。

| 能力 | 服务端变量前缀 | SN 统一接口 |
|---|---|---|
| AI导演/文案/分镜 | SN_DIRECTOR_* | POST /v1/director/generate |
| 图片生成 | SN_IMAGE_* | POST /v1/images/generate |
| 视觉理解（商家素材、参考视频关键帧） | SN_VISION_* | POST /v1/media/vision；POST /v1/video/vision |
| 图生视频 | SN_VIDEO_* | POST /v1/video/generate；GET /v1/video/jobs/{job_id} |
| 中文配音 | SN_TTS_* | POST /v1/tts（当前 Edge TTS 可继续作为默认引擎） |
| 语音识别/字幕 | SN_ASR_* | POST /v1/audio/transcriptions |
| 原创配乐/音效 | SN_MUSIC_* | POST /v1/music/generate |
| 图片增强/放大 | SN_UPSCALE_* | POST /v1/images/upscale |

每个供应商槽位需要 PROVIDER、BASE_URL、API_KEY、MODEL 四项。**即使四项填写完整，远程调用仍默认关闭**；还必须由管理员显式设置 `SN_PROVIDER_CALLS_ENABLED=true` 和 `SN_PROVIDER_DAILY_CALL_LIMIT` 正整数。默认 BASE_URL 填供应商的 HTTPS 根地址（不要把 `/v1` 再重复放进 BASE_URL），SN 默认路径已包含 `/v1`；如供应商使用不同版本前缀，可通过路径变量覆盖。路径可选覆盖：
- SN_DIRECTOR_API_PATH（默认 /v1/chat/completions）
- SN_IMAGE_API_PATH（默认 /v1/images/generations）
- SN_VISION_API_PATH（默认 /v1/chat/completions）
- SN_TTS_API_PATH（默认 /v1/audio/speech）
- SN_UPSCALE_API_PATH（默认 /v1/images/upscale）
- SN_VIDEO_API_PATH（默认 /v1/video/generate）
- SN_VIDEO_STATUS_PATH（默认 /v1/video/jobs/{job_id}）
- SN_VIDEO_RESULT_PATH（默认 /v1/video/jobs/{job_id}/result）
- SN_ASR_API_PATH（默认 /v1/audio/transcriptions）
- SN_MUSIC_API_PATH（默认 /v1/music/generate）
- SN_UPSCALE_API_PATH（默认 /v1/images/upscale）

## 标准合同
- JSON接口：SN服务端向上游发送 JSON，自动附加 model 和 Bearer API Key。
- 文件接口：SN服务端通过 multipart 的 file 字段转发文件，并附加 model。
- 上游 URL 必须 HTTPS。密钥只从服务端环境变量读取，不接受浏览器传入。
- 图片生成/导演模型默认采用 OpenAI 兼容 JSON 协议。
- 配乐必须返回音频，并带 X-Music-License 与 X-Music-Commercial-Use: true，否则 SN 拒绝导入。
- 图生视频供应商必须提供任务创建、状态查询和结果下载流程。供应商字段不兼容时，需要单独写映射器；不能只填 Key 就假定已兼容。

## 供应商字段映射
- TTS：SN使用固定音色ID（xiaozhi_zh_f_warm等）；通过 SN_TTS_VOICE_MAP 将这些ID映射到供应商音色ID，例如 {"xiaozhi_zh_f_warm":"zh-CN-XiaoxiaoNeural"}。
- 视觉/导演：使用 OpenAI 兼容 Chat Completions 多模态协议；视觉模型需支持 image_url data URL。
- 配乐：需返回原始音频，或JSON字段 audio_base64 / b64_audio / audio（Base64），并提供明确可商用授权信息。
- 图生视频：创建任务必须返回 job_id、id 或 task_id；状态接口返回 status/state/task_status；结果接口返回 MP4。

## 部署提醒
- GitHub Pages 只部署前端静态资源。
- Docker 工作流目前只构建镜像并做回归/语音测试，不会自动推送或替换现有 ModelScope Studio 服务。
- 后端源码更新后，需将本目录 Dockerfile 重新部署到现有服务；再在该服务的 Secrets 中填写供应商变量。
- 先完成服务端配置和 `/health`、`/v1/providers` 检查，再从 SN 页面做真实请求测试。

## 当前状态
- SN后端统一代理路由和前端适配客户端已加入。
- 未填写的供应商返回 503，不会尝试调用，也不会产生费用。
- 已配置凭据但远程调用开关关闭时，Provider 状态为 `disabled_by_admin`，调用返回 403。
- 达到每个供应商槽位的进程内每日调用上限后返回 429；此限制不是跨实例/跨重启的账单硬限额，仍需在供应商平台设置预算与免费额度。
- 已配置的适配器已按上述协议实现，但供应商本身尚未做真实连通验证；选定厂商后仍需核对其 API 路径、字段、音色ID、任务状态和授权信息。
- GET /v1/providers 查看配置状态；GET /v1/capabilities 查看已验收能力。
