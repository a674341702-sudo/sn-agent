import { getDedicatedAiServiceUrl } from '../ai-service-client.js';

const MAX_MUSIC_BYTES = 20 * 1024 * 1024;

export async function generateMerchantMusic({
  industry = '',
  durationSeconds = 30,
  mood = '自然、舒缓、适合商家宣传',
  signal,
  fetchImpl = globalThis.fetch,
  config
} = {}) {
  const endpoint = getDedicatedAiServiceUrl('music', config);
  if (!endpoint) return null;
  const duration = Math.min(60, Math.max(5, Math.round(Number(durationSeconds) || 30)));
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { Accept: 'audio/mpeg, audio/wav' , 'Content-Type': 'application/json' },
    body: JSON.stringify({
      industry: String(industry || '').slice(0, 80),
      duration_seconds: duration,
      mood: String(mood || '').slice(0, 120),
      originality: 'original_instrumental',
      commercial_use_required: true
    }),
    signal,
    cache: 'no-store',
    credentials: 'omit'
  });

  if (!response.ok) {
    let detail = '';
    try {
      const payload = await response.json();
      detail = payload.detail || payload.message || payload.error || '';
    } catch {}
    throw new Error(detail || ('原创配乐服务请求失败（HTTP ' + response.status + '）'));
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const isMp3 = contentType.includes('audio/mpeg') || contentType.includes('audio/mp3');
  const isWav = contentType.includes('audio/wav') || contentType.includes('audio/x-wav');
  if (!isMp3 && !isWav) throw new Error('配乐服务没有返回受支持的 MP3/WAV 音频');

  const license = response.headers.get('x-music-license') || '';
  const commercialUse = (response.headers.get('x-music-commercial-use') || '').toLowerCase();
  if (!license.trim() || commercialUse !== 'true') {
    throw new Error('配乐服务未明确提供可商用授权信息，已拒绝导入');
  }

  const blob = await response.blob();
  if (blob.size < 2048 || blob.size > MAX_MUSIC_BYTES) {
    throw new Error('配乐文件大小异常，已停止导入');
  }
  const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  if (isWav) {
    const signature = new TextDecoder().decode(header);
    if (signature.slice(0, 4) !== 'RIFF' || signature.slice(8, 12) !== 'WAVE') {
      throw new Error('配乐文件不是有效的 WAV 音频');
    }
  } else {
    const hasId3Header = header[0] === 0x49 && header[1] === 0x44 && header[2] === 0x33;
    const hasMpegFrameSync = header[0] === 0xff && (header[1] & 0xe0) === 0xe0;
    if (!hasId3Header && !hasMpegFrameSync) throw new Error('配乐文件不是有效的 MP3 音频');
  }

  const extension = isWav ? 'wav' : 'mp3';
  const safeIndustry = String(industry || 'merchant').replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 24) || 'merchant';
  return new File([blob], 'sn-original-' + safeIndustry + '-music.' + extension, {
    type: isWav ? 'audio/wav' : 'audio/mpeg',
    lastModified: 0
  });
}
