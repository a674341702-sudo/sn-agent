import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [workflow, client, indexHtml, config, music, voiceProfilesText, exportWorker, snMain] = await Promise.all([
  readFile(new URL('../src/auto-workflow.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/tts/remote-tts-client.js', import.meta.url), 'utf8'),
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../public/xiaozhi-config.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/default-music.js', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/app.py', import.meta.url), 'utf8'),
  readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/main.js', import.meta.url), 'utf8')
]);

assert.match(voiceProfilesText, /@app.get\("\/v1\/voices"\)/);
assert.match(voiceProfilesText, /def list_voices\(\):/);
assert.match(voiceProfilesText, /status\.get\("voice_catalog", \[\]\)/);
assert.match(voiceProfilesText, /EDGE_VOICES = \{/);
assert.match(voiceProfilesText, /zh-CN-XiaoxiaoNeural/);
assert.match(voiceProfilesText, /zh-CN-XiaoyiNeural/);
assert.match(voiceProfilesText, /zh-CN-YunyangNeural/);
assert.match(voiceProfilesText, /zh-CN-YunxiNeural/);
assert.match(voiceProfilesText, /zh-CN-XiaobeiNeural/);
assert.match(voiceProfilesText, /zh-CN-YunjianNeural/);
for (const failedId of ['xiaozhi_zh_f_sweet', 'xiaozhi_zh_f_mature', 'xiaozhi_zh_f_lively', 'xiaozhi_zh_m_natural']) {
  assert.ok(!voiceProfilesText.includes(failedId), '服务端目录不得重新暴露未通过实测的音色：' + failedId);
}

assert.match(workflow, /checkRemoteTtsHealth/);
assert.match(workflow, /assertRemoteTtsReady/);
assert.match(workflow, /if \(!remoteVoiceCatalogLoaded\)/);
assert.match(workflow, /音色目录读取失败，请检查 \/v1\/voices 后重试/);
assert.match(workflow, /await assertRemoteTtsReady\(\)/);
assert.match(workflow, /synthesizeMerchantVoice/);
assert.match(workflow, /isRemoteTtsConfigured/);
assert.match(workflow, /id="xzw-ai-voice"/);
assert.match(workflow, /3 种女声 \+ 3 种男声，共 6 种已验证普通话音色/);
assert.match(workflow, /<option value="xiaozhi_zh_f_warm"(?: selected)?>/);
assert.match(workflow, /<option value="xiaozhi_zh_f_clear">/);
assert.match(workflow, /id="xzw-ai-voice-preview"/);
assert.match(workflow, /synthesizeMerchantVoice\(\{/);
assert.match(workflow, /refreshRemoteVoiceCatalog/);
assert.match(workflow, /createMerchantVoiceFile/);
assert.match(workflow, /小智AI普通话配音/);
assert.match(workflow, /replaceChildren\(player\)/);
assert.match(workflow, /<option value="xiaozhi_zh_m_steady">/);
assert.match(workflow, /<option value="xiaozhi_zh_m_bright">/);
assert.match(workflow, /<option value="xiaozhi_zh_f_soft">/);
assert.match(workflow, /<option value="xiaozhi_zh_m_deep">/);
assert.match(workflow, /trackIndex: 5/);
assert.match(workflow, /voice.volume = audioMix.voice/);
assert.match(workflow, /voice\.keyframes = \{ volume: getNarrationEdgeFadeKeyframes\(voice\.duration, audioMix\.voice\) \}/);
assert.match(workflow, /voice.loop = false/);
assert.match(workflow, /voiceTrack.muted \|\| !voiceTrack.visible/);
assert.match(workflow, /\[小智配音验收\] 已加入时间线/);
assert.match(exportWorker, /\[小智音轨验收\] 解码完成/);
assert.match(exportWorker, /sourceRms < 0\.00005/);
assert.match(exportWorker, /旁白\|中文人声/, 'SN 导演生成的“普通话导演旁白”必须被导出引擎识别为人声并执行非静音验收');
assert.match(exportWorker, /配音音轨已加入时间线，但解码后接近静音/);
assert.match(workflow, /let voiceFile = \$\('xzw-voice'\)\.files\?\.\[0\] \|\| pendingVoiceFile/);
assert.match(workflow, /voiceFile = createMerchantVoiceFile\(audioBlob\)/);
assert.match(workflow, /pendingVoiceFile = voiceFile/);
assert.match(workflow, /createDefaultMusicFile\(\{[\s\S]*?industry: profile\.industry,[\s\S]*?durationSeconds:[\s\S]*?storyBeats:/);
assert.match(workflow, /if \(!voiceFile && !shotVoiceFiles\.size\) missingAudio\.push\(isRemoteTtsConfigured\(\)/);
assert.match(workflow, /hasDirectorShotNarration/);
assert.match(workflow, /shotVoiceFiles\.get\(assignedShotIndex\)/);
assert.match(workflow, /为避免把一句话硬切断/);
assert.match(workflow, /narrationMatchesShotPlan/);
assert.match(client, /response\.headers\.get\('content-type'\)/);
assert.match(client, /hasId3Header/);
assert.match(client, /MAX_TTS_AUDIO_BYTES/);
assert.ok(indexHtml.indexOf('xiaozhi-config.js') < indexHtml.indexOf('./src/main.js'),
  'central endpoint configuration must load before app initialization');
assert.match(config, /ttsEndpoint: 'https:\/\/soft-octopus-d2gtilapfb63a731c-1544214278\.ap-shanghai\.app\.tcloudbase\.com\/sn-agent-ai'/);
assert.match(client, /腾讯云 TokenHub Tenlai TTS/);
assert.match(client, /getCloudBaseAccessToken/);
assert.match(music, /schedulePad/);
assert.match(music, /scheduleBass/);
assert.doesNotMatch(music, /schedulePluck/, 'default merchant music must not schedule short electronic pluck tones');


assert.match(snMain, /from '\.\/vision\/merchant-media-client\.js'/, 'SN director must load the merchant visual analysis client');
assert.match(snMain, /analyzeMerchantMedia\(selectedFiles, \{ industry \}\)/, 'SN production must send merchant media to the vision endpoint');
assert.match(snMain, /visualAnalysis\s*\n\s*\}\);/, 'SN production must pass visual analysis into the director bridge');
assert.match(snMain, /from '\.\/music\/remote-music-client\.js'/, 'SN director must load the remote licensed music client');
assert.match(snMain, /generateMerchantMusic\(\{[\s\S]*?commercial宣传片配乐|generateMerchantMusic\(\{[\s\S]*?industry, durationSeconds: actualDuration/, 'SN production must try the configured remote music provider');
assert.match(snMain, /if \(!musicFile\)\s*\{[\s\S]*?createDefaultMusicFile/, 'SN production must retain the local original music fallback');
assert.match(snMain, /from '\.\/tts\/remote-tts-client\.js'/,
  'SN director must use the existing verified Mandarin TTS client');
assert.match(snMain, /remoteHealth: checkRemoteTtsHealth/,
  'SN director must pass the remote TTS health check into the narration selector');
assert.match(snMain, /remoteVoices: getRemoteTtsVoiceCatalog/,
  'SN director must pass the verified server voice catalog into the narration selector');
assert.match(snMain, /remoteSynthesize: async \(\{ text, voice, signal \}\)/,
  'SN director must synthesize remote narration through the shared selector');
assert.match(snMain, /androidSynthesize: synthesizeWithAndroidSystemTts/,
  'SN Android must have a system Chinese TTS fallback');
assert.match(snMain, /trackIndex: 5/,
  'SN director narration must be routed to a separate audio track');
assert.match(snMain, /lastVisualClip\.duration \+= extra/,
  'SN director must hold the final photo if narration is longer than the visuals');
assert.match(snMain, /narrationAdded \? '已加入中文人声、'/,
  'SN director must report whether the narration track was actually added');
assert.match(snMain, /中文旁白生成失败，已停止成片/,
  'TTS outage must not silently produce a merchant film without Mandarin narration');
assert.match(snMain, /这不是云端 AI 音色/,
  'Android system speech must not be mislabeled as cloud AI voice');
assert.match(snMain, /if \(!narrationAdded \|\| !directorMusicAdded \|\| !hasDirectorAudioTrack\)/,
  'merchant auto-film export requires both narration and music tracks');
assert.match(snMain, /if \(!narrationAdded \|\| !directorMusicAdded \|\| !hasDirectorAudioTrack\)[\s\S]*?已停止导出，避免生成缺少声音的成片/,
  '导演流程必须同时加入真实人声和背景音乐后才允许自动成片');

console.log('商家工作流六种已验证在线中文人声与自动配乐接入契约测试通过');
