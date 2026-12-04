# SN 智能体 CloudBase 云存储接入说明

当前 CloudBase 环境：`soft-octopus-d2gtilapfb63a731c`

## 先在控制台确认环境模式

进入 CloudBase 环境 → 云存储。确认页面显示的是传统云存储，还是 PG / PostgreSQL 云存储。两种模式的 SDK API 不同，不能混用。

同时进入「身份认证 → 登录方式」，开启「匿名登录」。SN 的浏览器上传只使用显式匿名登录，不需要商家输入账号密码。PG 模式的 Publishable Key 直连 anon 和显式匿名登录是两种独立鉴权方式；本项目需要真实匿名用户 sub 来匹配 `authenticated` 的私有对象策略，因此 SDK 初始化时不传 Publishable Key，再调用 `auth.signInAnonymously()`。服务端 API Key 绝不放进网页。

正式网页来源为 `https://a674341702-sudo.github.io`。CloudBase HTTP 云函数的 `CORS_ALLOWED_ORIGINS` 已配置为该来源；这只控制 HTTP 云函数响应的 CORS，不代表 PG Storage 网关也已放行该来源。

CloudBase 控制台的安全域名入口目前尚未确认，HTTP 网关跨域付费功能不启用。先通过 SN 页面执行一次真实的私有桶上传验证；如果浏览器明确报 Storage 网关跨域错误，再单独核实 CloudBase 免费的 Web 安全域名配置，不要购买付费网关功能，也不要使用 `*.github.io` 通配域名。

## 如果环境是 PG / PostgreSQL 模式

PG 存储必须先有 bucket。当前前端客户端约定 bucket 名为 `sn-media`，对象路径为 `匿名用户ID/时间戳-随机串.扩展名`。

当前用户环境已完成以下控制台配置，不要重复创建，也不要再执行旧版示例 SQL：

- 私有 Bucket：`sn-media`
- 单文件大小上限：20 MB
- MIME 白名单在控制台留空（控制台不接受手动输入的 MIME 格式）；前端客户端仍只允许 JPG、PNG、WebP。
- `storage.objects` 已有 INSERT 策略 `sn_media_insert_own`，角色为 `authenticated`，条件为 `bucket_id = 'sn-media'` 且 `owner_id = auth.jwt()->>'sub'`。
- `storage.objects` 已有 SELECT 策略 `sn_media_select_own`，角色为 `authenticated`，条件同样限定当前用户的 `owner_id`。
- 匿名登录已启用；匿名登录会取得真实用户 sub，CloudBase 会在对象元数据中自动填充 owner_id。

CloudBase 官方 PG 存储示例也支持用 `<uid>/<filename>` 路径配合 `auth.uid()` 做用户隔离；当前控制台生成的 owner_id 策略与此目标一致。前端只访问已知的 `sn-media` Bucket，不枚举 Bucket，因此暂不要求开放 `storage.buckets` 的 SELECT 策略。

说明：
- Bucket 保持私有，不开放永久公开读取。
- 上传后生成 1 小时签名 HTTPS 链接，供 HappyHorse 在任务执行时读取首帧。
- 若要调整策略，先检查当前策略列表，不要重复创建。

## 如果环境是传统云存储模式

确认云存储已开通且默认存储资源存在。传统模式使用 `app.uploadFile()` 和 `app.getTempFileURL()`，不需要创建 PG bucket。

## 当前客户端鉴权约定

- 初始化参数显式指定 `region: 'ap-shanghai'`。
- 不在 `client.init()` 中传 `accessKey`，避免把 Publishable Key 直连 anon 与显式匿名登录混成一条认证链。
- 使用 `auth.signInAnonymously()` 获取真实用户 `sub`，再用该用户身份上传私有 Bucket。

## 代码状态

`src/cloudbase-storage-client.js` 已加入两种模式的客户端实现，默认模式目前设为 `pg`、bucket 为 `sn-media`。确认环境模式后，SN 工作流再选择对应模式。当前还没有把上传动作自动挂到创作按钮上，也没有启动任何 HappyHorse 生成任务。

**不要把 API Key、SecretId、SecretKey 粘贴到聊天或写进前端。** 后续如需云函数服务端保存生成的视频，再在 CloudBase 云函数环境变量中配置服务端 CloudBase API Key。
