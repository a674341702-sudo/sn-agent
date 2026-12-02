# SN 智能体：开源 Edge 中文 AI 配音函数

本函数使用开源项目 [edge-tts-universal](https://github.com/wingdna/edge-tts) 生成普通话女声 MP3，并保持 SN 前端现有的 `audioBase64` / `mimeType` 接口格式。

## 当前方案
- 固定音色：微软 Edge 普通话女声「晓晓」（`zh-CN-XiaoxiaoNeural`）。
- 输出：MP3，前端继续负责解码、拼接并混入视频。
- 不需要腾讯云 SecretId、SecretKey、百度 API Key 或付费 TTS 资源包。
- 代码依赖：`edge-tts-universal@1.3.3`。
- 这是在线语音服务，不是离线模型；依赖 Microsoft Edge TTS 上游可用性，不能承诺在所有中国大陆网络/云函数出口都稳定。

## 部署
1. 在 CloudBase 的 `sn-agent-cloudbase-tts` HTTP 云函数中，使用本目录完整替换旧函数代码。
2. 运行 `npm install --production`，或在 CloudBase 上传部署时启用依赖安装。
3. Node.js 运行环境使用 20.19。
4. 保留现有 `CORS_ORIGIN`、`TTS_API_TOKEN`、`TTS_PUBLIC_PREVIEW` 环境变量。若 `TTS_PUBLIC_PREVIEW=true`，请求不校验令牌；正式商用前应关闭公开预览并配置至少 32 位随机令牌。
5. 将 HTTP 函数超时设置为至少 30 秒，建议 60 秒；语音合成涉及上游网络请求，3 秒超时不够可靠。
6. 用 SN 现有页面发起一次短文本试听，再用餐饮店素材完整生成视频。只有 MP3 返回、前端成功合并并导出带人声视频，才算接通。

## 安全与授权
- 不要把任何密钥放入网页、GitHub 或聊天。
- 本服务将输入文本发送给 Microsoft Edge TTS 上游；不要提交敏感个人信息。
- `edge-tts-universal` 使用 AGPL-3.0 许可证。若将其作为网络服务向用户提供，需遵守 AGPL 对应源码提供义务。
- Microsoft Edge TTS 是非官方调用方式，上游可能调整或限制服务；本项目不代表 Microsoft 官方。
