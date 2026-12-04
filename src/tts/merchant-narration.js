/**
 * Prefer the configured remote Mandarin TTS provider, then fall back to the
 * Android system Chinese voice when running in the native SN app.
 * The result identifies its source so the UI never labels system speech as AI.
 */
export async function synthesizeMerchantNarration({
  text,
  remoteConfigured = false,
  remoteHealth,
  remoteVoices,
  remoteSynthesize,
  androidAvailable = false,
  androidStatus,
  androidSynthesize,
  signal
} = {}) {
  const narration = String(text || '').trim();
  if (!narration) throw new Error('配音文案不能为空');

  let remoteError = null;
  if (remoteConfigured === true) {
    try {
      if (typeof remoteHealth !== 'function' || typeof remoteVoices !== 'function' ||
          typeof remoteSynthesize !== 'function') {
        throw new Error('远程中文配音接口尚未完整连接');
      }
      const health = await remoteHealth();
      if (!health?.ready) throw new Error(health?.error || '远程中文配音服务暂未就绪');
      const voices = await remoteVoices();
      if (!Array.isArray(voices) || !voices.length) throw new Error('配音服务暂未返回可用普通话音色');
      const voiceId = voices.some(voice => voice.id === 'xiaozhi_zh_f_warm')
        ? 'xiaozhi_zh_f_warm' : voices[0].id;
      const audio = await remoteSynthesize({ text: narration, voice: voiceId, signal });
      if (!audio || !audio.size) throw new Error('远程配音服务没有返回音频文件');
      return { audio, mode: 'remote_ai', voice: voiceId, offline: false };
    } catch (error) {
      remoteError = error;
    }
  }

  if (androidAvailable === true) {
    try {
      if (typeof androidStatus !== 'function' || typeof androidSynthesize !== 'function') {
        throw new Error('Android 系统中文语音接口尚未完整连接');
      }
      const status = await androidStatus();
      if (status?.available !== true) throw new Error(status?.error || '手机未安装可用的简体中文系统语音');
      const audio = await androidSynthesize(narration);
      if (!audio || !audio.size || !String(audio.type || '').toLowerCase().includes('wav')) {
        throw new Error('手机系统语音没有返回有效 WAV 音频');
      }
      return {
        audio,
        mode: 'android_system',
        voice: status.voiceName || '系统简体中文语音',
        offline: status.offline === true,
        remoteFallbackReason: remoteError?.message || ''
      };
    } catch (error) {
      if (remoteError) {
        throw new Error('远程AI配音失败；手机系统中文语音也不可用：' + (error?.message || remoteError.message));
      }
      throw error;
    }
  }

  if (remoteError) throw new Error('远程中文AI配音失败，当前环境没有可用的手机系统语音备用方案：' + (remoteError?.message || '未知错误'));
  throw new Error('中文配音服务尚未配置；浏览器版无法调用手机系统语音，请配置可用的中文配音服务，或使用 SN Android 安装版的系统中文语音。');
}
