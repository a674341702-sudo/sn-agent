// 小智视频统一服务配置。
// SN uses Tencent Cloud TokenHub for director, image, video and Mandarin TTS.
window.XIAOZHI_CONFIG = Object.freeze({
  // Shared Tencent gateway: director, image enhancement, Hunyuan image-to-video and Tenlai Mandarin TTS.
  aiEndpoint: 'https://soft-octopus-d2gtilapfb63a731c-1544214278.ap-shanghai.app.tcloudbase.com/sn-agent-ai',
  ttsEndpoint: 'https://soft-octopus-d2gtilapfb63a731c-1544214278.ap-shanghai.app.tcloudbase.com/sn-agent-ai',
  // Director route remains compatible with the original CloudBase director endpoint.
  directorEndpoint: 'https://soft-octopus-d2gtilapfb63a731c-1544214278.ap-shanghai.app.tcloudbase.com/sn-agent-ai',
  // CloudBase Publishable Key：可安全用于浏览器，但请勿填写 Secret Key。
  cloudBasePublishableKey: ''
});
