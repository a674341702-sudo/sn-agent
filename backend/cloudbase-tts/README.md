# SN智能体：腾讯云中文配音函数（CloudBase）

这是可选的服务端 TTS 适配器。腾讯云密钥只放在云函数环境变量，绝不能写入网页或 GitHub。

## 费用与前置条件
- 腾讯云语音合成新用户可在控制台领取免费资源包：超自然大模型音色 2 万字符、大模型音色 10 万字符、精品音色 800 万字符；不同音色额度分开，领取后 3 个月有效，账号只能领取一次。
- 免费资源包需在腾讯云语音合成控制台手动领取；免费额度具体以账号控制台为准。
- 此函数使用通用基础合成接口，单次请求最多 150 个字符；前端会将不超过 600 字的旁白分段请求，再解码合并为一个 WAV 人声音轨。
- 是否能商用、音色可用范围及免费包是否仍有余额，以腾讯云账号控制台及官方规则为准。

## 部署
推荐使用仓库中的 GitHub Actions 自动部署：先在仓库 Settings → Secrets and variables → Actions 新增 `TTS_API_TOKEN`（至少 32 位随机字符串，不要发到聊天或写进代码），然后打开 Actions → `Deploy SN TTS to Tencent CloudBase` → Run workflow。工作流使用已有 `TCB_ENV_ID`、`TCB_SECRET_ID`、`TCB_SECRET_KEY`，部署 HTTP 函数 `sn-agent-cloudbase-tts` 并写入运行环境变量。用于 TTS 签名的腾讯云密钥必须具有语音合成调用权限；若现有密钥没有该权限，需要改用具备 TTS 权限的独立密钥。\n\n也可手动部署：在腾讯云 CloudBase 新建 Node.js 20 HTTP 云函数，函数目录使用本目录。
2. 在函数目录执行 npm install --production。
3. 配置环境变量：TENCENTCLOUD_SECRET_ID、TENCENTCLOUD_SECRET_KEY、TTS_API_TOKEN（自定义随机长口令）、TENCENTCLOUD_REGION（默认 ap-guangzhou）、TENCENT_TTS_VOICE_TYPE（默认 1001）、CORS_ORIGIN（建议设置为 SN Pages 域名）。
4. 设置环境变量 `CORS_ORIGIN=https://a674341702-sudo.github.io`（若改用其他静态站点，填写其纯 Origin，不带路径）；为 HTTP 触发器设置 POST 路由，并记录 HTTPS 访问地址。
5. 在 SN 网页的“云端中文AI配音”区域填写函数地址，生成各段 MP3 后会在手机本机解码并合并为 WAV，再自动填入旁白音轨选择框。

## 安全
- 不要把 SecretId / SecretKey 放入前端、仓库、截图或聊天。
- 函数只接收文本，不接收商家素材；限制 150 字，避免被当作开放代理滥用。
- 上线前应增加调用鉴权/频率限制，并将 CORS_ORIGIN 收窄为实际前端域名。
- 此代码已加入仓库，但尚未部署到用户的 CloudBase 环境；没有部署和真实凭证就不能称为已接通。


## 可选：接入开源 CosyVoice 服务（优先于腾讯云 TTS）

本适配器支持在不配置腾讯云 TTS 密钥的情况下，将中文旁白转发到自托管的 CosyVoice FastAPI 服务。若未设置 `COSYVOICE_API_URL`，原有腾讯云 TTS 路径保持不变。

### CosyVoice 服务端要求

- 官方项目：https://github.com/QwenAudio/CosyVoice
- 官方 FastAPI SFT 路由为 `POST /inference_sft`，表单字段是 `tts_text` 和 `spk_id`。
- 官方服务返回 22.05 kHz、单声道、16-bit PCM 字节流；SN 适配器会补 WAV 文件头，再按现有 `audioBase64` / `mimeType` 契约返回给网页。
- 推荐先用官方 SFT 预训练音色，不要一开始启用参考音频克隆；确保所选音色允许商业使用。

### CloudBase 环境变量

只在 CloudBase 函数环境变量中配置：

| 变量 | 示例/说明 |
|---|---|
| `COSYVOICE_API_URL` | `https://你的受保护语音主机`，填写服务根地址，不要带 `/inference_sft` |
| `COSYVOICE_API_TOKEN` | 可选；仅在前置反向代理配置了 Bearer 鉴权时使用 |
| `COSYVOICE_SPEAKER_ID` | 默认音色 ID，例如官方服务实际提供的 `中文女` |
| `COSYVOICE_SPEAKER_MAP` | 可选 JSON 映射，例如 `{"101027":"中文女","101026":"中文男"}`；值必须是模型真实列出的 speaker ID |
| `COSYVOICE_SAMPLE_RATE` | 默认 22050；必须与当前 CosyVoice 模型实际输出采样率一致 |
| `COSYVOICE_TIMEOUT_MS` | 默认 45000，最大 55000 |

**重要部署要求：** CosyVoice 推理通常远超 3 秒。CloudBase 函数超时必须设置为至少 60 秒，并确认 HTTP 网关也允许相应等待时间；若当前函数/网关不能延长超时，应在 GPU 主机旁部署有鉴权的轻量代理，不要把模型服务直接暴露给公网。

官方 FastAPI 示例默认开放宽泛 CORS，且不包含访问鉴权。生产环境必须在反向代理层加 HTTPS、Bearer 鉴权、请求限流和上传/文本大小限制；不要直接把未保护的 CosyVoice 服务地址写进前端。

### 回退行为

- 配置 `COSYVOICE_API_URL` 后，SN 使用 CosyVoice，不再调用腾讯云 TTS。
- 未配置时，SN 保持原腾讯云 TTS 逻辑。
- CosyVoice 连接失败、超时或返回无效 PCM 时，后端明确报错，不会伪造音轨。
- 该适配器只是代码接入点；只有在 GPU 服务部署、CloudBase 环境变量配置并完成真机试听后，才能算真正上线。

## 可选音色
前端只展示经过后端白名单校验的普通话音色：101027 智梅（女声）、101026 智希（女声）、101055 智付（女声）、101030 智柯（男声）、101054 智友（男声）、101004 智云（男声）。前端将 voiceType 随文本请求发送，后端只接受上述 ID。免费资源包及商用规则以腾讯云控制台为准；必须在腾讯云账户关闭后付费或设置消费限制，免费额度用尽时不得继续调用。
