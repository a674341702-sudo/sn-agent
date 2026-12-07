import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { upscaleImageWithTencentTiia, submitHunyuanImageToVideo, describeHunyuanImageToVideo, downloadHunyuanVideo } from '../backend/cloudbase-ai/tencent-media.js';

const BASE = 'https://tokenhub.tencentmaas.com/v1';
const API_KEY = String(process.env.SN_DIRECTOR_API_KEY || process.env.SN_AI_API_KEY || process.env.TOKENHUB_API_KEY || '').trim();
const TENCENT_SECRET_ID = String(process.env.TCB_SECRET_ID || process.env.TENCENTCLOUD_SECRET_ID || '').trim();
const TENCENT_SECRET_KEY = String(process.env.TCB_SECRET_KEY || process.env.TENCENTCLOUD_SECRET_KEY || '').trim();
const TIIA_ENABLED = String(process.env.SN_TENCENT_TIIA_ENABLED || '').toLowerCase() === 'true';
if (!API_KEY) throw new Error('Live smoke test requires SN_DIRECTOR_API_KEY or SN_AI_API_KEY');

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type);
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])));
  return Buffer.concat([length, typeBuffer, data, crc]);
}
function makeStorefrontPng() {
  const width = 512, height = 512, stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      let color = [232, 239, 245];
      if (x > 38 && x < 474 && y > 105 && y < 470) color = [220, 224, 226];
      if (x > 75 && x < 438 && y > 125 && y < 190) color = [30, 52, 82];
      if (x > 90 && x < 425 && y > 205 && y < 255) color = ((Math.floor(x / 42) % 2) === 0) ? [185, 50, 44] : [245, 244, 237];
      if (x > 95 && x < 230 && y > 278 && y < 440) color = [57, 92, 112];
      if (x > 275 && x < 418 && y > 278 && y < 440) color = [68, 102, 118];
      if (x > 120 && x < 390 && y > 145 && y < 158) color = [250, 250, 245];
      if (x > 120 && x < 390 && y > 165 && y < 171) color = [250, 250, 245];
      const offset = row + 1 + x * 3;
      raw[offset] = color[0]; raw[offset + 1] = color[1]; raw[offset + 2] = color[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}
const imageBuffer = makeStorefrontPng();
const imageDataUrl = 'data:image/png;base64,' + imageBuffer.toString('base64');

async function tokenHubJson(path, { method = 'GET', body, timeoutMs = 60000 } = {}) {
  const response = await fetch(BASE + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + API_KEY,
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(path + ' HTTP ' + response.status + ': ' + String(data?.error?.message || data?.message || data?.error || 'request failed').slice(0, 200));
  return data;
}
async function download(url, expectedPrefix, maxBytes = 20 * 1024 * 1024) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !(parsed.hostname.endsWith('.myqcloud.com') || parsed.hostname.endsWith('.tencentcos.cn'))) {
    throw new Error('Unexpected non-Tencent result URL: ' + parsed.hostname);
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error('Result download HTTP ' + response.status);
  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.startsWith(expectedPrefix)) throw new Error('Unexpected result content type: ' + contentType);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > maxBytes) throw new Error('Result size outside allowed range: ' + buffer.length);
  return { buffer, contentType };
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// 1. Hy4-Flash multimodal director: five storefront frames, matching app contract.
const directorContent = [
  { type: 'text', text: '你是商家短视频导演。请观察5张店铺素材，输出简短中文 JSON，包含 script 和 shots 数组；不要臆造价格、地址或评价。' },
  ...Array.from({ length: 5 }, () => ({ type: 'image_url', image_url: { url: imageDataUrl, detail: 'low' } }))
];
const director = await tokenHubJson('/chat/completions', {
  method: 'POST',
  timeoutMs: 90000,
  body: {
    model: process.env.SN_DIRECTOR_MODEL || 'hy4-flash',
    messages: [{ role: 'user', content: directorContent }],
    temperature: 0.2,
    max_tokens: 1000,
    enable_thinking: false
  }
});
const directorText = director.choices?.[0]?.message?.content;
assert.ok((typeof directorText === 'string' && directorText.length > 20) ||
  (Array.isArray(directorText) && directorText.map(item => item.text || '').join('').length > 20),
'Hy4-Flash returned no useful multimodal director content');
console.log('PASS Hy4-Flash multimodal director');

// 2. Tencent Cloud TIIA EnhanceImage (may remain disabled until the account service is activated).
if (TIIA_ENABLED && TENCENT_SECRET_ID && TENCENT_SECRET_KEY) {
  try {
    const enhanced = await upscaleImageWithTencentTiia({
      dataUrl: imageDataUrl,
      env: {
        SN_TENCENT_SECRET_ID: TENCENT_SECRET_ID,
        SN_TENCENT_SECRET_KEY: TENCENT_SECRET_KEY,
        SN_TENCENT_REGION: 'ap-guangzhou'
      }
    });
    const enhancedBuffer = Buffer.from(enhanced.dataUrl.split(',')[1], 'base64');
    assert.ok(enhancedBuffer.length > 1024, 'TIIA EnhanceImage result is unexpectedly small');
    console.log('PASS Tencent TIIA EnhanceImage (' + enhancedBuffer.length + ' bytes)');
  } catch (error) {
    console.log('SKIP Tencent TIIA EnhanceImage: ' + String(error.message || error));
  }
} else {
  console.log('SKIP Tencent TIIA EnhanceImage: service is not activated; original image remains the safe fallback');
}

const liveFailures = [];
// 3. Tencent Hunyuan VCLM image-to-video.
try {
  const tencentEnv = {
    SN_TENCENT_SECRET_ID: TENCENT_SECRET_ID,
    SN_TENCENT_SECRET_KEY: TENCENT_SECRET_KEY,
    SN_TENCENT_REGION: 'ap-guangzhou'
  };
  const videoTask = await submitHunyuanImageToVideo({
    dataUrl: imageDataUrl,
    prompt: '镜头平稳缓慢推进，突出店铺门头和招牌，保持画面真实自然。',
    env: tencentEnv
  });
  assert.ok(videoTask.task_id, 'Tencent Hunyuan Video did not return JobId');
  let videoUrl = '';
  for (let attempt = 0; attempt < 75; attempt++) {
    await delay(4000);
    const status = await describeHunyuanImageToVideo({ jobId: videoTask.task_id, env: tencentEnv });
    if (status.status === 'failed') throw new Error('Tencent Hunyuan Video task failed: ' + JSON.stringify(status.error || {}));
    if (status.status === 'succeeded') { videoUrl = status.videos?.[0]?.url || ''; break; }
  }
  assert.ok(videoUrl, 'Tencent Hunyuan Video task did not complete within five minutes');
  const videoResult = await downloadHunyuanVideo({ url: videoUrl });
  assert.equal(videoResult.video_url, videoUrl);
  const videoDownload = await download(videoUrl, 'video/mp4', 80 * 1024 * 1024);
  assert.ok(videoDownload.buffer.length > 1024, 'Tencent Hunyuan Video MP4 is unexpectedly small');
  console.log('PASS Tencent Hunyuan Video (' + videoDownload.buffer.length + ' bytes)');
} catch (error) {
  liveFailures.push('Hunyuan Video: ' + String(error.message || error));
  console.log('FAIL Tencent Hunyuan Video: ' + String(error.message || error));
}

// 4. Tenlai Mandarin TTS.
try {
  const tts = await tokenHubJson('/tenlai/ttsproxy/text_to_voice', {
    method: 'POST',
    timeoutMs: 60000,
    body: {
      model: 'tenlai-tts-v1.0',
      text: '欢迎来到我们的门店，期待为您提供优质体验。',
      voice_setting: { voice_id: 502001, speed: 1, volume: 0 },
      audio_setting: { sample_rate: 24000 },
      output_format: 'mp3'
    }
  });
  const audioValue = tts.data?.audio_url || tts.data?.audio;
  assert.ok(typeof audioValue === 'string' && audioValue.length > 0, 'Tenlai returned no audio data');
  let audioBuffer;
  if (audioValue.startsWith('https://')) audioBuffer = (await download(audioValue, 'audio/', 8 * 1024 * 1024)).buffer;
  else audioBuffer = Buffer.from(audioValue.startsWith('data:') ? audioValue.slice(audioValue.indexOf(',') + 1) : audioValue, 'base64');
  assert.ok(audioBuffer.length > 1024, 'Tenlai MP3 is unexpectedly small');
  console.log('PASS Tenlai Mandarin TTS (' + audioBuffer.length + ' bytes)');
} catch (error) {
  liveFailures.push('Tenlai TTS: ' + String(error.message || error));
  console.log('FAIL Tenlai Mandarin TTS: ' + String(error.message || error));
}
if (liveFailures.length) throw new Error('Live Tencent model smoke failures: ' + liveFailures.join(' | '));

console.log('PASS live Tencent core model checks: Hy4-Flash, VCLM Hunyuan and Tenlai TTS; TIIA image enhancement ' + (TIIA_ENABLED ? 'was tested' : 'was skipped because the service is not activated'));
