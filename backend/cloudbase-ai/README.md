# SN 智能短视频：真正 AI 脚本与素材理解（CloudBase）

本函数通过腾讯云 TokenHub 的 OpenAI 兼容接口调用混元 Hy4 Flash。它会把商家文字和最多 6 张图片/视频抽帧发给多模态模型，返回真实模型生成的中文旁白/字幕脚本和逐镜头分镜 JSON。

## 免费与费用保护
- TokenHub 新人体验包当前包含多模态理解模型 100 万 Tokens，具体模型、有效期和剩余额度以控制台为准。
- 官方规则：免费体验额度耗尽后，如果未开启后付费，服务自动停止。**不要开启后付费**。
- 选择模型 `hy4-flash`；免费体验包需在 TokenHub 控制台手动领取。
- 模型与免费额度政策可能变化；先在控制台确认显示“免费额度”，再上线使用。
- 函数不会自动切换到收费模型，也不会把失败伪装成模板生成。

## 部署（需用户自己的腾讯云 CloudBase）
1. 创建 Node.js 20 HTTP 云函数，使用本目录文件。
2. 不需要第三方 npm 依赖（Node.js 20 内置 fetch）。
3. 设置环境变量：
   - `TOKENHUB_API_KEY`：TokenHub API Key（只放云函数环境变量）
   - `SN_AI_TOKEN`：自定义随机长口令，供 SN 页面调用函数
   - `TOKENHUB_BASE_URL`：可不填，默认 `https://tokenhub.tencentmaas.com/v1`
   - `TOKENHUB_MODEL`：可不填，默认 `hy4-flash`
   - `CORS_ORIGIN`：建议填 `https://a674341702-sudo.github.io`
4. HTTP 触发器使用 POST，记录 HTTPS 函数地址。
5. 在 SN「AI 素材理解与脚本」区域填写函数 HTTPS 地址和 SN_AI_TOKEN。

## 接口
POST JSON：
```json
{
  "shop":"门店名",
  "industry":"餐饮美食",
  "selling":"主推产品与卖点",
  "audience":"目标客户",
  "action":"欢迎到店体验",
  "requirements":"不要虚构价格",
  "duration":30,
  "media":[{"name":"门店照片.jpg","dataUrl":"data:image/jpeg;base64,..."}]
}
```
函数限制最多 6 张图片帧，每帧约 1.3MB 以下；图片在请求中临时转发给模型，不写入函数存储。视频由网页在本机抽取少量帧，不上传完整视频。

## 安全
- TokenHub API Key 只保存在 CloudBase 环境变量，绝不可写进前端或 GitHub。
- SN_AI_TOKEN 只作为前端到自有函数的访问口令；建议定期更换。
- 函数只允许图片 data URL，不接收任意 URL，避免 SSRF。
- 本函数没有数据库，不保存素材或生成记录。
- 代码已提交不代表云函数已经部署；需要部署并配置密钥后才是真正 AI。
