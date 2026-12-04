# SN 完整制作引擎整合说明

SN 采用“AI 导演 + 完整制作引擎”的结构，不再重复开发已有编辑器能力。

## 迁移来源

- [小智视频完整制作仓库](https://github.com/a674341702-sudo/xiaozhi-video-studio)
- 上游编辑器基础：[Viz](https://github.com/zrnge/viz)，来源仓库 README 声明沿用 MIT License。
- 迁移范围：`src/`、`scripts/`、`public/`、Vite/npm 配置、FFmpeg 构建脚本、旧 TTS/GPU/CloudBase 服务、文档与回归测试。
- 32MB FFmpeg WASM 文件不作为 Git 二进制复制；由 `@ffmpeg/core` npm 依赖通过 `prebuild` 生成。

## SN 独有部分

SN 原有 `backend/cloudbase-ai`、部署工作流、AI 栈决策、国内部署说明和测试继续保留。重复的 `backend/cloudbase-tts` 腾讯云 TTS 适配器已移除，前端恢复使用小智视频原有 ModelScope/Edge TTS 接口。

## 模块职责

- **SN 导演层**：商家意图、素材理解、脚本、故事线、分镜、镜头节奏与素材映射。
- **制作引擎**：素材管理、专业时间线、画布预览、照片运动、字幕、旁白、配乐、音频混合和 FFmpeg 导出。
- **可选 AI 扩展**：云端导演、TTS、参考视频分析、图生视频。服务端未配置时，保留本机工作流和明确降级提示。

## 验证原则

自动化测试与生产构建通过后，仍须在 Android Chrome / 安装版实测：多图导入、素材拖动、预览、中文配音、背景音乐、MP4 导出、下载和长视频内存表现。图生视频必须单独确认 GPU Provider 和模型可用性。
