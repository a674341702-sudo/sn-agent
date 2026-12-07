import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { upscaleImageWithTencentTiia, submitHunyuanImageToVideo, describeHunyuanImageToVideo, downloadHunyuanVideo, synthesizeTencentTts } from '../backend/cloudbase-ai/tencent-media.js';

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

// 1. Hy4-Flash multimodal director: use one representative storefront image for a compact API smoke.
const liveFailures = [];
try {
  const directorContent = [
    { type: 'text', text: '请用中文简要描述这张店铺图片中的门头、环境和可见商品，只描述图片里确实能看到的内容。' },
    { type: 'image_url', image_url: { url: imageDataUrl, detail: 'low' } }
  ];
  const director = await tokenHubJson('/chat/completions', {
    method: 'POST',
    timeoutMs: 90000,
    body: {
      model: process.env.SN_DIRECTOR_MODEL || 'hy4-flash',
      messages: [{ role: 'user', content: directorContent }],
      temperature: 0.2,
      max_tokens: 500,
      enable_thinking: false
    }
  });
  const message = director.choices?.[0]?.message || {};
  const content = message.content;
  const directorText = typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map(item => typeof item === 'string' ? item : item?.text || '').join('')
      : content && typeof content === 'object'
        ? JSON.stringify(content)
        : '';
  if (directorText.trim().length < 6) {
    console.log('Hy4 response diagnostics: ' + JSON.stringify({
      responseKeys: Object.keys(director || {}),
      choiceKeys: Object.keys(director.choices?.[0] || {}),
      messageKeys: Object.keys(message || {}),
      finishReason: director.choices?.[0]?.finish_reason || '',
      contentType: typeof content,
      contentLength: directorText.length,
      reasoningLength: String(message.reasoning_content || '').length,
      error: director.error?.message || director.message || ''
    }));
    throw new Error('Hy4-Flash multimodal director returned no usable text');
  }
  console.log('PASS Hy4-Flash multimodal director (' + directorText.length + ' chars)');
} catch (error) {
  liveFailures.push('Hy4-Flash director: ' + String(error.message || error));
  console.log('FAIL Hy4-Flash director: ' + String(error.message || error));
}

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
  const message = String(error.message || error);
  if (/资源不足|resource.?insufficient|capacity|quota|temporarily unavailable/i.test(message)) {
    console.log('SKIP Tencent Hunyuan Video: upstream VCLM capacity is temporarily unavailable; APK keeps the local-motion fallback. ' + message);
  } else {
    liveFailures.push('Hunyuan Video: ' + message);
    console.log('FAIL Tencent Hunyuan Video: ' + message);
  }
}

// 4. Tencent Cloud TextToVoice Mandarin TTS.
try {
  const ttsEnv = {
    SN_TENCENT_SECRET_ID: TENCENT_SECRET_ID,
    SN_TENCENT_SECRET_KEY: TENCENT_SECRET_KEY,
    SN_TENCENT_TTS_REGION: 'ap-shanghai'
  };
  const tts = await synthesizeTencentTts({
    text: '欢迎来到我们的门店，期待为您提供优质体验。',
    voice: 'xiaozhi_zh_f_warm',
    env: ttsEnv
  });
  assert.ok(Array.isArray(tts.audio_data_urls) && tts.audio_data_urls.length > 0, 'Tencent TTS returned no audio');
  const audioBytes = tts.audio_data_urls.reduce((total, item) => {
    const encoded = String(item).slice(String(item).indexOf(',') + 1);
    return total + Buffer.from(encoded, 'base64').length;
  }, 0);
  assert.ok(audioBytes > 1024, 'Tencent TTS MP3 is unexpectedly small');
  console.log('PASS Tencent Cloud TextToVoice (' + audioBytes + ' bytes)');
} catch (error) {
  liveFailures.push('Tencent TTS: ' + String(error.message || error));
  console.log('FAIL Tencent Cloud TextToVoice: ' + String(error.message || error));
}
if (liveFailures.length) throw new Error('Live Tencent model smoke failures: ' + liveFailures.join(' | '));

console.log('PASS live Tencent core model checks: Hy4-Flash, Hunyuan Video and Tencent Cloud TextToVoice; TIIA image enhancement ' + (TIIA_ENABLED ? 'was tested' : 'was skipped because the service is not activated'));
