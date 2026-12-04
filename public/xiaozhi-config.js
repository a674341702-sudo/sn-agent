// 小智视频统一服务配置。
// ModelScope Studio Docker 空间已完成 MP3 语音生成测试。
window.XIAOZHI_CONFIG = Object.freeze({
  // Shared SN gateway: director, vision, image, video, ASR and music routes.
  aiEndpoint: 'https://a674341702-xiaozhi-tts.ms.show',
  ttsEndpoint: 'https://a674341702-xiaozhi-tts.ms.show',
  // Director-only route: keep the legacy shared gateway for every other capability.
  directorEndpoint: 'https://soft-octopus-d2gtilapfb63a731c-1544214278.ap-shanghai.app.tcloudbase.com/sn-agent-ai',
  // CloudBase Publishable Key：可安全用于浏览器，但请勿填写 Secret Key。
  cloudBasePublishableKey: ''
});
