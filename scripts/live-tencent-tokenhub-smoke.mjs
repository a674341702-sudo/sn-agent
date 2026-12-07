import assert from 'node:assert/strict';
import zlib from 'node:zlib';

const BASE = 'https://tokenhub.tencentmaas.com/v1';
const API_KEY = String(process.env.SN_DIRECTOR_API_KEY || process.env.SN_AI_API_KEY || process.env.TOKENHUB_API_KEY || '').trim();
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

// TokenHub exposes the models enabled for this API key through GET /v1/models.
// WAND's image-super-resolution tool is gated separately from ordinary LLMs.
const modelCatalog = await tokenHubJson('/models', { timeoutMs: 20000 });
const allowedModelIds = new Set((Array.isArray(modelCatalog.data) ? modelCatalog.data : []).map(item => String(item?.id || '')));
const wandEnhanceAllowed = allowedModelIds.has('image-super-resolution');
console.log('TokenHub model allowlist checked (' + allowedModelIds.size + ' model IDs)');

if (wandEnhanceAllowed) {
  // 2. WAND-Enhance+ image super-resolution.
  const upscale = await tokenHubJson('/wand/tool/image-super-resolution', {
    method: 'POST',
    timeoutMs: 30000,
    body: { image_url: imageDataUrl, mode: 'percent', percent: 2 }
  });
  assert.ok(upscale.task_id, 'WAND-Enhance+ did not return task_id');
  let enhancedUrl = '';
  for (let attempt = 0; attempt < 30; attempt++) {
    await delay(2500);
    const status = await tokenHubJson('/wand/tool/image-super-resolution/tasks/' + encodeURIComponent(upscale.task_id), { timeoutMs: 20000 });
    if (status.status === 'failed') throw new Error('WAND-Enhance+ task failed: ' + JSON.stringify(status.error || {}));
    if (status.status === 'completed') { enhancedUrl = status.output?.file_url || ''; break; }
  }
  assert.ok(enhancedUrl, 'WAND-Enhance+ task did not complete within 75 seconds');
  const enhanced = await download(enhancedUrl, 'image/', 12 * 1024 * 1024);
  console.log('PASS WAND-Enhance+ image result (' + enhanced.buffer.length + ' bytes)');
  
  
} else {
  console.log('SKIP WAND-Enhance+: API Key allowlist does not include image-super-resolution; backend will report this capability disabled.');
}

// 3. Hunyuan Video hy-video-v1.5 image-to-video.
const videoTask = await tokenHubJson('/wand/hunyuan-video/generation', {
  method: 'POST',
  timeoutMs: 45000,
  body: {
    model: 'hy-video-v1.5',
    prompt: '镜头平稳缓慢推进，突出店铺门头和招牌，保持画面真实自然。',
    image: imageDataUrl
  }
});
assert.ok(videoTask.task_id, 'Hunyuan Video did not return task_id');
let videoUrl = '';
for (let attempt = 0; attempt < 75; attempt++) {
  await delay(4000);
  const status = await tokenHubJson('/wand/hunyuan-video/tasks/' + encodeURIComponent(videoTask.task_id), { timeoutMs: 20000 });
  if (status.status === 'failed') throw new Error('Hunyuan Video task failed: ' + JSON.stringify(status.error || {}));
  if (status.status === 'succeeded') { videoUrl = status.videos?.[0]?.url || ''; break; }
}
assert.ok(videoUrl, 'Hunyuan Video task did not complete within five minutes');
const video = await download(videoUrl, 'video/mp4', 20 * 1024 * 1024);
assert.ok(video.buffer.length > 1024, 'Hunyuan Video MP4 is unexpectedly small');
console.log('PASS Hunyuan Video hy-video-v1.5 (' + video.buffer.length + ' bytes)');

// 4. Tenlai Mandarin TTS.
const tts = await tokenHubJson('/tenlai/ttsproxy/text_to_voice', {
  method: 'POST',
  timeoutMs: 60000,
  body: {
    model: 'tenlai-tts-v1.0',
    text: '欢迎来到我们的门店，期待为您提供优质体验。',
    voice_setting: { voice_id: 502001, speed: 1, volume: 0 },
    audio_setting: { sample_rate: 16000 },
    output_format: 'mp3'
  }
});
const audioValue = tts.data?.audio_url || tts.data?.audio;
assert.ok(typeof audioValue === 'string' && audioValue.length > 0, 'Tenlai returned no audio data');
let audioBuffer;
if (audioValue.startsWith('https://')) audioBuffer = (await download(audioValue, 'audio/', 8 * 1024 * 1024)).buffer;
else audioBuffer = Buffer.from(audioValue.replace(/^data:audio\/[^;]+;base64,/, ''), 'base64');
assert.ok(audioBuffer.length > 1024, 'Tenlai MP3 is unexpectedly small');
console.log('PASS Tenlai Mandarin TTS (' + audioBuffer.length + ' bytes)');

console.log('ALL LIVE TENCENT TOKENHUB MODEL SMOKE TESTS PASSED');
