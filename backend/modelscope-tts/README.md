# 小智视频统一中文人声服务（当前开发分支）

## 当前实现

- FastAPI 提供 `GET /health`、`GET /v1/voices`、`POST /v1/tts`、商家制作计划接口，以及 `POST /v1/video/analyze` 参考片切点分析接口。
- 参考片分析集成 PySceneDetect（BSD-3-Clause）：识别镜头切点、镜头数量和平均镜头时长；它不识别具体景别或摄影机运动，后者仍需视觉模型分析。
- 当前 Docker 默认引擎为 `edge`，通过 Python `edge-tts` 请求 Microsoft Edge 在线神经语音服务，再用 ffmpeg 转成 24kHz WAV。
- Edge 在线引擎当前公开 6 个普通话音色 ID：3 女声、3 男声；`GET /v1/voices` 返回当前引擎实际可用目录。音色名称是产品展示标签，仍需逐个试听确认实际音色差异和发音效果。
- 浏览器端通过 `src/tts/remote-tts-client.js` 调用服务；AI 配音 WAV 会导入成片时间线，背景音乐使用现有浏览器端原创配乐逻辑。

## 多供应商适配配置槽位

服务端已预留统一供应商注册表，覆盖 AI 导演/文案、图片生成与增强、图生视频/文生视频、中文 TTS、ASR/字幕、音乐/音效、画质增强/降噪/抠图。配置变量模板见 `.env.example`。

- `GET /v1/providers` 只返回供应商名称、模型、配置状态和所需环境变量名，不返回 API Key 或 Authorization。
- `GET /v1/capabilities` 只报告当前真实可执行的能力。配置了视频供应商密钥不等于视频适配器已完成，因此在真正实现并通过接口验收前，`image_to_video` 仍明确返回 false。
- 当前 `configured_adapter_pending` 代表供应商信息和凭据已填，但具体供应商适配器尚未接通/验收；不会偷偷调用或产生费用。
- API Key 必须填写在后端托管平台的环境变量/密钥管理中，不能放进公开前端配置、APK 或 GitHub 仓库。
- **远程供应商调用默认关闭**：`SN_PROVIDER_CALLS_ENABLED=false`、`SN_PROVIDER_DAILY_CALL_LIMIT=0`。即使填入了供应商 Key，也不会调用上游，直到管理员明确启用并设置每日上限。
- 启用后按供应商槽位进行进程内每日调用计数；这是额外保护，不是账单级硬限额。仍必须在供应商控制台设置余额/免费额度/每日预算上限。

## 重要限制（上线前必须解决）

1. **前端已配置 ModelScope Studio HTTPS 地址**（见 `public/xiaozhi-config.js`），但仓库代码无法证明该地址当前可访问或已持续运行；必须实测 `/health`、`/v1/voices` 和 `/v1/tts`。
2. Edge TTS 是在线服务，不是本地离线模型。服务可用性、网络可达性、速率限制、长期免费条件及商业使用条款均不能由本项目保证。
3. **中国大陆网络可用性尚未验证。** 不应把 GitHub Actions 中的成功请求等同于昆明商家手机网络可用。
4. GitHub Actions 的容器构建与语音冒烟测试只证明 CI 运行环境能访问服务；不能证明实际部署环境、用户手机或最终 MP4 播放正常。
5. 当前公开的 6 种音色必须全部通过真实在线合成和非静音 WAV 检查；之后仍需手机端试听和完整 MP4 导出验收。

## 推荐部署：魔搭创空间 Docker（免费 CPU 档）

当前服务是轻量 FastAPI 网关，Edge TTS 音频由上游在线生成；容器本身不加载大型语音模型，可先评估魔搭创空间 Docker 的免费 CPU 资源档。平台教程说明 Docker 创空间需要完成实名认证并绑定阿里云账号，服务必须监听 `0.0.0.0:7860`；免费 CPU 资源可能休眠，首访会有冷启动。是否能创建免费资源以账号部署页面实际显示为准，**不要选择任何标注付费的资源**。

部署时将本目录（`backend/modelscope-tts`）作为创空间根目录，选择 Docker，资源选择 `platform/2v-cpu-16g-mem`（若页面显示免费），端口填写 `7860`。Dockerfile 和 `start.sh` 已按该端口启动 FastAPI。首次先设为私有，确认健康检查后再考虑公开。

部署成功后，复制创空间提供的 HTTPS 访问域名，在前端配置文件 `public/xiaozhi-config.js` 的 `ttsEndpoint` 中填写该域名。若正式前端域名有变化，部署时设置 `XIAOZHI_TTS_ALLOWED_ORIGINS` 为实际网页来源。

注意：免费 CPU 只解决容器托管，不保证 Edge TTS 上游稳定、免费额度或中国大陆所有网络环境都可用；必须继续通过 6 音色冒烟测试和昆明手机端实测。平台部署教程：[魔搭创空间 Docker 部署说明](https://modelscope.cn/posts/434564)。

## 配置方式

部署 FastAPI 容器并获得 HTTPS 公网地址后，在 `public/xiaozhi-config.js` 设置：

```js
window.XIAOZHI_CONFIG = Object.freeze({
  ttsEndpoint: 'https://你的服务域名'
});
```

服务端默认 CORS 来源为 `https://a674341702-sudo.github.io`。若正式网页域名不同，部署时设置环境变量 `XIAOZHI_TTS_ALLOWED_ORIGINS` 为实际网页来源（多个来源用逗号分隔）。

Docker 默认监听容器端口 7860。容器需要安装 ffmpeg，依赖清单见 `requirements.txt`。

## 接口

`GET /health` 返回服务状态和实际音色目录。

`POST /v1/tts` 请求示例：

```json
{
  "text": "欢迎来到小智视频，轻松制作商家宣传视频。",
  "voice": "xiaozhi_zh_f_warm"
}
```

成功响应为 WAV 音频。文案最长 600 字；服务端默认每个 IP 每分钟最多 5 次请求。

## 参考片镜头切点分析

`POST /v1/video/analyze` 使用 multipart 字段 `video` 上传 MP4、MOV、WebM 或 MKV，最大 100MB。返回 PySceneDetect 的镜头段落起止时间、镜头数量和平均镜头时长。该接口只负责 cut/fade 节奏统计，不会凭空推断推拉摇移、景别或主体内容；SN 网页端会将切点统计与已有视觉模型的关键帧分析合并为导演参考笔记。依赖与许可说明见 `THIRD_PARTY_NOTICES.md`。

## 验收清单

- [ ] Docker 镜像构建成功
- [ ] CI 中当前公开的 6 种音色均生成有效、非静音 WAV
- [ ] 将服务部署到实际可访问的 HTTPS 地址
- [ ] 在中国大陆手机网络访问 `/health` 和 `/v1/tts`
- [ ] 网页端成功读取 6 种音色目录并完成试听
- [ ] 上传商家照片后，自动生成旁白、字幕、原创配乐和镜头编排
- [ ] 导出 MP4，在手机播放器中确认人声清晰、配乐正常、无杂音
- [ ] 检查服务条款、商用许可、调用限额、隐私和成本后再对商家开放

## 状态声明

当前属于开发分支。代码和自动化测试不等于服务已部署。只有服务地址配置完成，并通过大陆手机端试听与 MP4 实测，才能宣称小智视频 AI 人声可用。
