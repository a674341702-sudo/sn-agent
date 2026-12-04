import { Capacitor, registerPlugin } from '@capacitor/core';

const SystemTts = registerPlugin('SystemTts');

export function isAndroidSystemTtsAvailable() {
  return Boolean(Capacitor?.isNativePlatform?.() && Capacitor?.getPlatform?.() === 'android');
}

export async function getAndroidSystemTtsStatus() {
  if (!isAndroidSystemTtsAvailable()) return { available: false, error: '当前不是 SN Android 安装版' };
  return SystemTts.getStatus();
}

export async function synthesizeWithAndroidSystemTts(text) {
  if (!isAndroidSystemTtsAvailable()) throw new Error('手机系统中文配音仅在 SN Android 安装版中可用');
  const narration = String(text || '').trim();
  if (!narration) throw new Error('配音文案不能为空');
  if (narration.length > 1200) throw new Error('单次手机系统配音最多1200字，请缩短文案');
  const result = await SystemTts.synthesize({ text: narration });
  if (!result?.base64 || result.mimeType !== 'audio/wav') throw new Error('手机系统语音引擎没有返回有效 WAV 音频');
  const binary = atob(result.base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  if (bytes.length < 1024 || String.fromCharCode(...bytes.slice(0, 4)) !== 'RIFF' ||
      String.fromCharCode(...bytes.slice(8, 12)) !== 'WAVE') {
    throw new Error('手机系统语音引擎返回的音频不是有效 WAV');
  }
  return new Blob([bytes], { type: 'audio/wav' });
}
