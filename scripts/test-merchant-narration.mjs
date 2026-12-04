import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { synthesizeMerchantNarration } from '../src/tts/merchant-narration.js';

const wav = new Blob([new Uint8Array(2048)], { type: 'audio/wav' });
let remoteCalls = 0;
const remoteSuccess = await synthesizeMerchantNarration({
  text: '欢迎光临本店',
  remoteConfigured: true,
  remoteHealth: async () => ({ ready: true }),
  remoteVoices: async () => [{ id: 'xiaozhi_zh_f_warm' }],
  remoteSynthesize: async ({ text, voice }) => {
    remoteCalls += 1;
    assert.equal(text, '欢迎光临本店');
    assert.equal(voice, 'xiaozhi_zh_f_warm');
    return wav;
  },
  androidAvailable: true,
  androidStatus: async () => { throw new Error('must not call'); },
  androidSynthesize: async () => { throw new Error('must not call'); }
});
assert.equal(remoteSuccess.mode, 'remote_ai');
assert.equal(remoteCalls, 1);

let androidCalls = 0;
const fallback = await synthesizeMerchantNarration({
  text: '欢迎光临本店',
  remoteConfigured: false,
  androidAvailable: true,
  androidStatus: async () => ({ available: true, offline: true, voiceName: '系统普通话女声' }),
  androidSynthesize: async text => {
    androidCalls += 1;
    assert.equal(text, '欢迎光临本店');
    return wav;
  }
});
assert.equal(fallback.mode, 'android_system');
assert.equal(fallback.offline, true);
assert.equal(fallback.voice, '系统普通话女声');
assert.equal(androidCalls, 1);

const remoteFailureFallback = await synthesizeMerchantNarration({
  text: '欢迎光临本店',
  remoteConfigured: true,
  remoteHealth: async () => { throw new Error('远程服务不可达'); },
  remoteVoices: async () => [],
  remoteSynthesize: async () => wav,
  androidAvailable: true,
  androidStatus: async () => ({ available: true, offline: false, voiceName: '系统中文语音' }),
  androidSynthesize: async () => wav
});
assert.equal(remoteFailureFallback.mode, 'android_system');
assert.equal(remoteFailureFallback.remoteFallbackReason, '远程服务不可达');

await assert.rejects(() => synthesizeMerchantNarration({
  text: '欢迎光临本店',
  remoteConfigured: false,
  androidAvailable: false
}), /浏览器版无法调用手机系统语音/);

await assert.rejects(() => synthesizeMerchantNarration({
  text: '欢迎光临本店',
  remoteConfigured: false,
  androidAvailable: true,
  androidStatus: async () => ({ available: false, error: '未安装中文语音数据' }),
  androidSynthesize: async () => wav
}), /未安装中文语音数据/);

const mainSource = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert.match(mainSource, /synthesizeMerchantNarration/);
assert.match(mainSource, /isAndroidSystemTtsAvailable/);
assert.match(mainSource, /androidSynthesize:\s*synthesizeWithAndroidSystemTts/);
assert.match(mainSource, /这不是云端 AI 音色/);

console.log('SN Mandarin TTS fallback tests passed.');
