# SN 核心 AI 技术栈与制作架构（2026-12-04）

## 总体原则

SN 不再另写一套轻量渲染器替代成熟制作引擎。结构固定为：**SN AI 导演层 + 小智视频完整制作引擎 + 可选模型服务**。

## 各层职责

| 层 | 当前实现 | 状态与边界 |
|---|---|---|
| 商家导演与分镜 | `src/merchant-director-bridge.js`、`src/director-storyboard.js`、`backend/cloudbase-ai` | 前端与服务端代码已接入；云端服务需要 CloudBase 函数、登录和模型 Provider 配置。无云端时本地模板继续工作 |
| 中文旁白 | `src/tts/remote-tts-client.js` + `backend/modelscope-tts` | 恢复小智视频原有 ModelScope / Edge TTS 接口；不以腾讯云付费密钥作为默认条件。在线服务需要真实可用性验证 |
| 背景音乐 | `src/default-music.js`、`src/music/remote-music-client.js`、音频混音模块 | 本地原创配乐、可选远程音乐、用户音轨和旁白优先混音 |
| 多轨编辑与预览 | `src/composition.js`、`src/multi-timeline.js`、`src/canvas-preview.js` | 完整编辑器已迁入 SN |
| 成片编码 | `src/ffmpeg-worker.js`、`@ffmpeg/core` | 浏览器端 FFmpeg WASM 输出 MP4/H.264/AAC；自动化构建和契约测试通过，Android 真机仍需验证 |
| 图片动态化 | `src/photo-motion.js`、景深与视差模块 | 普通照片使用运镜；景深模型为可选增强 |
| 参考视频 | `src/reference-video-studio.js`、`src/vision/reference-video-client.js` | 参考视频分析工具已迁移；仅处理有权使用的素材 |
| 图生视频 | `src/image-to-video-client.js`、`backend/gpu-ai-service` | Wan 2.2 独立增强层；需要 GPU 主机、模型权重和已配置服务，不能宣称免费服务已上线 |

## 部署边界

- GitHub Pages 托管静态前端，不执行长时 GPU 推理或后端 FFmpeg 任务。
- 本机 FFmpeg WASM 由 npm 依赖构建生成；不是服务端 FFmpeg。
- 云端导演、TTS 和图生视频分别有独立服务地址和健康检查，不应把某个服务的地址误用到其他能力。
- 云端同步失败不得阻断本机素材编辑、项目保存或视频导出。

## 旧接口处理

- 保留小智视频原有中文 TTS 客户端与 ModelScope/Edge TTS 后端。
- 移除 SN 重复的 CloudBase 腾讯云 TTS 适配器和部署工作流，避免付费密钥路径覆盖原配音能力。
- 保留 SN CloudBase AI 导演接口，因为它承担 SN 新增的导演服务；它与旧 TTS 是不同职责。
- 图生视频仍独立开发，不让未配置的 GPU 服务影响普通成片。

## 验收要求

1. Android Chrome 验证多图导入、编辑器预览、配音试听、旁白/BGM 混音、MP4 导出、下载和长视频内存。
2. 对旧 TTS 端点执行健康检查并实际生成 WAV/MP3，检查非静音、音质和中文发音。
3. 单独确认 Wan 2.2 GPU 服务是否有真实可用的 Provider；无服务时必须自动回退照片运镜。
