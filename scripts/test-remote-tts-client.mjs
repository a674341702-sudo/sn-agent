import assert from 'node:assert/strict';
import {
  getRemoteTtsEndpoint,
  isRemoteTtsConfigured,
  checkRemoteTtsHealth,
  getRemoteTtsVoiceCatalog,
  synthesizeMerchantVoice,
  inspectDecodedTtsAudio
} from '../src/tts/remote-tts-client.js';

const originalConfig = globalThis.XIAOZHI_CONFIG;
const originalFetch = globalThis.fetch;
const originalAudioContext = globalThis.AudioContext;
const originalSetTimeout = globalThis.setTimeout;
let fakeAudioIsSilent = false;
class FakeAudioContext {
  async decodeAudioData() {
    const samples = new Float32Array(4800);
    if (!fakeAudioIsSilent) samples.fill(0.1);
    return { duration: 1, numberOfChannels: 1, getChannelData: () => samples };
  }
  async close() {}
}

try {
  globalThis.XIAOZHI_CONFIG = { ttsEndpoint: '' };
  assert.equal(getRemoteTtsEndpoint(), '');
  assert.equal(isRemoteTtsConfigured(), false);

  globalThis.XIAOZHI_CONFIG = { ttsEndpoint: 'https://tts.example.test/' };
  assert.equal(getRemoteTtsEndpoint(), 'https://tts.example.test');
  assert.equal(isRemoteTtsConfigured(), true);

  globalThis.fetch = async url => {
    assert.equal(url, 'https://tts.example.test/health');
    return { ok: true, json: async () => ({ service: 'xiaozhi-tts', status: 'ready' }) };
  };
  assert.deepEqual(await checkRemoteTtsHealth(), {
    configured: true, ready: true, engine: '腾讯云 TokenHub Tenlai TTS', error: ''
  });

  globalThis.fetch = async url => {
    assert.equal(url, 'https://tts.example.test/v1/voices');
    return {
      ok: true,
      json: async () => ({
        voices: [
          { id: 'xiaozhi_zh_f_warm', provider_voice: 'zh-CN-XiaoxiaoNeural' },
          { id: 'xiaozhi_zh_f_clear', provider_voice: 'zh-CN-XiaoyiNeural' },
          { id: 'xiaozhi_zh_m_steady', provider_voice: 'zh-CN-YunyangNeural' },
          { id: 'xiaozhi_zh_m_bright', provider_voice: 'zh-CN-YunxiNeural' },
          { id: 'xiaozhi_zh_f_soft', provider_voice: 'zh-CN-XiaobeiNeural' },
          { id: 'xiaozhi_zh_m_deep', provider_voice: 'zh-CN-YunjianNeural' },
          { id: 'xiaozhi_zh_f_sweet', provider_voice: 'zh-CN-XiaomengNeural' },
          { id: 'xiaozhi_zh_f_mature', provider_voice: 'zh-CN-XiaohanNeural' },
          { id: 'xiaozhi_zh_f_lively', provider_voice: 'zh-CN-XiaomoNeural' },
          { id: 'xiaozhi_zh_m_natural', provider_voice: 'zh-CN-YunfengNeural' },
          { id: 'bad id', provider_voice: 'invalid' }
        ]
      })
    };
  };
  assert.deepEqual(await getRemoteTtsVoiceCatalog(), [
    { id: 'xiaozhi_zh_f_warm', name: '温柔女声', gender: 'female', style: '温柔女声' },
    { id: 'xiaozhi_zh_f_clear', name: '清晰女声', gender: 'female', style: '清晰女声' },
    { id: 'xiaozhi_zh_m_steady', name: '稳重男声', gender: 'male', style: '稳重男声' },
    { id: 'xiaozhi_zh_m_bright', name: '明亮男声', gender: 'male', style: '明亮男声' },
    { id: 'xiaozhi_zh_f_soft', name: '柔和女声', gender: 'female', style: '柔和女声' },
    { id: 'xiaozhi_zh_m_deep', name: '深沉男声', gender: 'male', style: '深沉男声' }
  ], 'the UI catalog must expose only the six verified IDs, even if the server returns failed voices');

  const mp3Bytes = new Uint8Array(1100);
  mp3Bytes.set([0x49, 0x44, 0x33], 0);
  const mp3 = new Blob([mp3Bytes], { type: 'audio/mpeg' });
  const mp3DataUrl = 'data:audio/mpeg;base64,' + Buffer.from(mp3Bytes).toString('base64');
  globalThis.fetch = async (url, options = {}) => {
    if (url === 'https://tts.example.test/v1/tts') {
      assert.equal(options.method, 'POST');
      assert.match(options.headers.Accept, /application\/json/);
      assert.equal(options.headers.Authorization, 'Bearer test-session');
      assert.ok(options.signal instanceof AbortSignal, 'TTS requests must be abortable by the timeout guard');
      const request = JSON.parse(options.body);
      assert.ok(['欢迎来到小智视频。', '静音测试。'].includes(request.text));
      assert.equal(request.voice, 'xiaozhi_zh_f_warm');
      assert.equal(request.rate, '+0%');
      assert.equal(request.pitch, '+0Hz');
      return { ok: true, headers: { get: name => name === 'content-type' ? 'application/json' : null }, json: async () => ({ success: true, audio_data_urls: [mp3DataUrl] }) };
    }
    if (url === mp3DataUrl) return { ok: true, blob: async () => mp3 };
    throw new Error('unexpected TTS request: ' + url);
  };
  globalThis.AudioContext = FakeAudioContext;
  const generated = await synthesizeMerchantVoice({ text: '欢迎来到小智视频。', getAccessToken: async () => 'test-session' });
  assert.equal(generated.type, 'audio/mpeg');
  assert.equal(generated.size, 1100);
  fakeAudioIsSilent = true;
  await assert.rejects(() => synthesizeMerchantVoice({ text: '静音测试。', getAccessToken: async () => 'test-session' }), /接近静音/);
  fakeAudioIsSilent = false;

  // A response may deliver headers quickly and then stall while its audio body
  // downloads. The request timeout must remain active until blob() completes.
  globalThis.setTimeout = (callback, delay, ...args) => {
    if (delay === 240000) {
      queueMicrotask(() => callback(...args));
      return 0;
    }
    return originalSetTimeout(callback, delay, ...args);
  };
  globalThis.fetch = async (url, options) => ({
    ok: true,
    headers: { get: name => name === 'content-type' ? 'audio/wav' : null },
    blob: () => new Promise((resolve, reject) => {
      if (options.signal.aborted) reject(new Error('body download aborted'));
      else options.signal.addEventListener('abort', () => reject(new Error('body download aborted')), { once: true });
    })
  });
  await assert.rejects(
    () => synthesizeMerchantVoice({ text: '下载超时测试。', getAccessToken: async () => 'test-session' }),
    /超过240秒/
  );
  globalThis.setTimeout = originalSetTimeout;

  const decodedCheck = await inspectDecodedTtsAudio(mp3, FakeAudioContext);
  assert.equal(decodedCheck.checked, true);
  assert.equal(decodedCheck.duration, 1);
  assert.equal(decodedCheck.channels, 1);
  assert.ok(decodedCheck.peak > 0.099 && decodedCheck.peak < 0.101);
  assert.ok(decodedCheck.rms > 0.099 && decodedCheck.rms < 0.101);

  const wavBytes = new Uint8Array(1100);
  wavBytes.set(new TextEncoder().encode('RIFF'), 0);
  wavBytes.set(new TextEncoder().encode('WAVE'), 8);
  const wav = new Blob([wavBytes], { type: 'audio/wav' });
  globalThis.fetch = async () => ({
    ok: true,
    headers: { get: name => name === 'content-type' ? 'audio/wav' : null },
    blob: async () => wav
  });
  assert.equal((await synthesizeMerchantVoice({ text: '兼容 WAV。', getAccessToken: async () => 'test-session' })).type, 'audio/wav');

  await assert.rejects(() => synthesizeMerchantVoice({ text: '' }), /不能为空/);
  await assert.rejects(() => synthesizeMerchantVoice({ text: '甲'.repeat(601) }), /超过600字/);
  await assert.rejects(() => synthesizeMerchantVoice({ text: '测试', voice: 'hojo_zh_m_01' }), /不在服务端已验证的中文音色目录/);

  globalThis.XIAOZHI_CONFIG = { ttsEndpoint: 'http://not-secure.example.test' };
  assert.throws(() => getRemoteTtsEndpoint(), /HTTPS/);
} finally {
  globalThis.fetch = originalFetch;
  globalThis.setTimeout = originalSetTimeout;
  if (originalAudioContext === undefined) delete globalThis.AudioContext;
  else globalThis.AudioContext = originalAudioContext;
  if (originalConfig === undefined) delete globalThis.XIAOZHI_CONFIG;
  else globalThis.XIAOZHI_CONFIG = originalConfig;
}
console.log('统一中文 TTS 客户端契约测试通过');
