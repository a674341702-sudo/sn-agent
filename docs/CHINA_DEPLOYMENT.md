# SN智能体：中国大陆部署方案

## 为什么要增加 CloudBase 国内入口

GitHub Pages 可以作为代码预览和备用入口，但不能仅凭海外托管地址承诺中国大陆所有运营商、网络环境都稳定访问。商家正式使用应优先部署到腾讯云 CloudBase 静态网站托管，并将 TTS 云函数也放在国内云环境。

腾讯云官方文档说明，CloudBase 静态托管支持静态文件、Git/CI 集成和 CDN；可通过 GitHub Actions + CloudBase CLI 部署。

## 已准备的自动部署工作流

文件：`.github/workflows/deploy-cloudbase.yml`

此工作流仅手动触发，避免在密钥尚未配置时每次提交都失败。它会把 `index.html`、`sw.js`、`manifest.webmanifest` 和授权音乐文件打包后部署到 CloudBase 静态托管根目录。

## 首次启用需要的设置

1. 在腾讯云 CloudBase 控制台，选择准备给 SN 使用的国内环境，确认已开通“静态网站托管”。
2. 在 GitHub 仓库 Settings → Secrets and variables → Actions 添加三个 Repository secrets：
   - `TCB_SECRET_ID`：腾讯云 API SecretId
   - `TCB_SECRET_KEY`：腾讯云 API SecretKey
   - `TCB_ENV_ID`：CloudBase 环境 ID
3. 不要把 SecretId、SecretKey 发到聊天、写进代码或提交到仓库。
4. 在 GitHub Actions 中手动运行 “Deploy SN智能体 to Tencent CloudBase (China)”。
5. 部署成功后，从 CloudBase 静态托管控制台复制国内访问域名，并用中国大陆移动网络分别测试页面打开、音乐下载、视频生成和导出。
6. 只有这些测试通过后，才把 CloudBase 地址作为商家正式入口；GitHub Pages 保留作备用/预览。

## 重要边界

- 该工作流和部署代码已经准备，但只有在 CloudBase 环境开通、GitHub Secrets 配置、手动运行成功后，国内托管才算真正上线。
- CloudBase 静态托管开通状态、免费额度和可能产生的资源费用以用户控制台为准；部署前先确认免费额度与计费保护。
- TTS 是独立云函数服务，静态站点部署成功不代表 AI 人声已接通。
- 腾讯云 TTS 的免费资源包需要在控制台领取；为防止免费额度耗尽后产生费用，应先关闭后付费或设置消费限额，再启用 TTS。
