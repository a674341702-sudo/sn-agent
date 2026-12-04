# Wan 2.2 免费 GPU 验证与部署清单

本文只用于先验证免费额度，再决定是否启动 GPU。**不要因为控制台显示“价格”就直接创建；必须先确认试用抵扣包有效、地域和机型匹配。**

## 1. 先确认免费试用资格

在阿里云费用中心打开“我的试用”，确认 PAI-DSW 试用资源包是否已领取、剩余额度和到期时间。

阿里云当前公开的 DSW 新用户试用规则（以控制台实际展示为准）：
- 总计 750 CU-Hour，有效期 3 个月，每月发放 250 CU-Hour。
- 免费 GPU 规格包含 `ecs.gn7i-c8g1.2xlarge`，1 张 NVIDIA A10、24GB 显存。
- 该规格每小时约消耗 6.991 CU-Hour，约相当于每月 35.8 小时。
- 只有符合新用户条件、且此前未创建过 DSW/DLC/EAS 实例的账号才可能领取。相同实名认证下账号资格也有限制。

如果“我的试用”没有 DSW 免费抵扣包，**不要创建 GPU 实例**，也不要选择按量付费。

## 2. 模型硬件要求

本项目使用 Wan 2.2 TI2V-5B。官方单卡 720P 推理命令要求至少约 24GB GPU 显存，并使用模型卸载、dtype 转换和 T5 CPU 参数。A10 24GB 规格刚好在门槛附近，是否有足够余量必须以实际推理测试为准；显存不足就停止，不要切换收费服务。

官方代码与模型：
- 代码仓库：`https://github.com/Wan-Video/Wan2.2`
- ModelScope 权重：`Wan-AI/Wan2.2-TI2V-5B`

## 3. DSW 仅用于模型本机验证

确认 DSW 免费额度有效后，才创建：
- 资源类型：公共资源
- 资源规格：`ecs.gn7i-c8g1.2xlarge`（若免费试用页签实际提供）
- 系统盘：不要扩容，先使用免费包含的空间
- 地域：从试用支持的地域中选择有库存的区域

实例启动后，先验证：
```bash
nvidia-smi
python -c "import torch; print('cuda=', torch.cuda.is_available()); print('vram_gb=', round(torch.cuda.get_device_properties(0).total_memory / 1024**3, 1) if torch.cuda.is_available() else 0)"
```

若没有 CUDA 或显存低于 Wan 需求，立即停止实例，不要继续下载大模型。

然后按官方 Wan 2.2 安装文档安装代码和依赖，并通过 ModelScope 下载 TI2V-5B 权重。模型文件较大，下载可能耗时较长：
```bash
git clone https://github.com/Wan-Video/Wan2.2.git /opt/Wan2.2
cd /opt/Wan2.2
pip install -r requirements.txt
pip install modelscope
modelscope download Wan-AI/Wan2.2-TI2V-5B --local_dir /models/Wan2.2-TI2V-5B
```

安装完成后必须先按官方命令对一张测试图片执行单次推理，确认真正输出 MP4，再启动 SN API。不要仅以 Python 包安装成功作为模型可用证明。

## 4. SN API 环境变量

在同一 GPU 主机上启动仓库的 `backend/gpu-ai-service`。关键环境变量：

```bash
WAN_I2V_ENABLED=true
WAN_REPO_DIR=/opt/Wan2.2
WAN_CHECKPOINT_DIR=/models/Wan2.2-TI2V-5B
WAN_MIN_VRAM_GB=23
WAN_GENERATION_TIMEOUT_SECONDS=1200
CORS_ALLOWED_ORIGINS=https://a674341702-sudo.github.io
```

安装 API 依赖并启动：
```bash
cd <仓库目录>/backend/gpu-ai-service
pip install -r requirements.txt
uvicorn app:app --host 0.0.0.0 --port 8080
```

检查 `GET /v1/capabilities`。只有当返回 `image_to_video: true` 且 `image_to_video_engine: "wan2.2-ti2v-5b"` 时，SN 才会启用 AI 动态镜头；返回的 readiness reason 会说明缺失的权重、CUDA 或显存问题。

## 5. 对外服务与费用安全

- DSW 默认没有公网入站地址。阿里云 DSW 的公网服务暴露需要 NAT 网关和 EIP，这两项会独立计费；当前零预算阶段**不要开启 DSW 公网访问，不要创建 NAT/EIP**。
- 若要让 GitHub Pages 上的 SN 从公网访问 GPU API，需要另行使用有免费试用抵扣的 PAI-EAS HTTPS 服务，或先完成受控的本机验证。EAS 试用抵扣额度有有效期和适用机型限制；额度耗尽或过期后继续运行会转为计费。
- 每次测试后，在 PAI 控制台手动停止/删除 DSW 实例或 EAS 服务。不要依赖闲置自动关机；扩容的系统盘和 NAT/EIP 可能在停止后继续计费。
- 不要把 AccessKey、API Key、云账号密码写进前端、GitHub 仓库或截图。

## 6. 今日验收标准

只有以下项目全部完成，才算真正打通：
1. GPU 服务 `/v1/capabilities` 确认 Wan 2.2 可用，报告实际显存。
2. 一张商家照片通过 `POST /v1/video/generate` 真实生成 MP4。
3. SN 手机网页成功收到 MP4，并将它导入对应分镜时间线。
4. 完整导出 MP4，确认画面、旁白和配乐均正常。
5. 确认 GPU 试用额度剩余并停止服务，避免转为按量计费。

GitHub Actions 的 CPU 测试、模拟 GPU 测试和网页/APK 构建成功，都不能替代真实 GPU 推理验收。
