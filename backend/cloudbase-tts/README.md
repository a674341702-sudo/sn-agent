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


## 可选音色
前端只展示经过后端白名单校验的普通话音色：101027 智梅（女声）、101026 智希（女声）、101055 智付（女声）、101030 智柯（男声）、101054 智友（男声）、101004 智云（男声）。前端将 voiceType 随文本请求发送，后端只接受上述 ID。免费资源包及商用规则以腾讯云控制台为准；必须在腾讯云账户关闭后付费或设置消费限制，免费额度用尽时不得继续调用。
