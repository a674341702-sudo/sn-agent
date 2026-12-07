'use strict';

const crypto = require('node:crypto');
const TOKENHUB_BASE = 'https://tokenhub.tencentmaas.com/v1';
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 12 * 1024 * 1024;

function tokenHubKey(env = process.env) {
  return String(env.SN_DIRECTOR_API_KEY || env.SN_AI_API_KEY || env.TOKENHUB_API_KEY || '').trim();
}

function imageDataUrl(value, maxBytes = MAX_IMAGE_BYTES) {
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(String(value || ''));
  if (!match) throw new Error('图片必须是 JPG、PNG 或 WebP 的 Base64 数据');
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > maxBytes) throw new Error('图片为空或超过腾讯云接口大小限制');
  return { buffer, mime: 'image/' + match[1].toLowerCase() };
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function readLimited(response, maxBytes, label) {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > maxBytes) throw new Error(label + '文件超过大小限制');
  const reader = response.body?.getReader?.();
  if (!reader) {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) throw new Error(label + '文件超过大小限制');
    return buffer;
  }
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(label + '文件超过大小限制');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, size);
}

function safeTencentAssetUrl(value) {
  let url;
  try { url = new URL(String(value || '')); } catch { throw new Error('腾讯云没有返回有效的结果文件地址'); }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password ||
      !(host.endsWith('.myqcloud.com') || host.endsWith('.tencentcos.cn'))) {
    throw new Error('结果文件地址不是受信任的腾讯云 COS 地址');
  }
  return url.toString();
}

async function tokenHubJson(path, { apiKey, method = 'GET', body, fetchImpl = globalThis.fetch, timeoutMs = 30000 } = {}) {
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('腾讯云 TokenHub API Key 尚未配置');
  const response = await fetchImpl(TOKENHUB_BASE + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + key,
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(timeoutMs)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = data?.error?.message || data?.message || data?.error || response.status;
    throw new Error('腾讯云 TokenHub 请求失败：' + String(detail).slice(0, 200));
  }
  return data;
}


const TENLAI_VOICES = Object.freeze([
  { id: 'xiaozhi_zh_f_warm', name: '温柔女声', gender: 'female', voice_id: 502001 },
  { id: 'xiaozhi_zh_f_clear', name: '清晰女声', gender: 'female', voice_id: 603007 },
  { id: 'xiaozhi_zh_m_steady', name: '稳重男声', gender: 'male', voice_id: 603006 },
  { id: 'xiaozhi_zh_m_bright', name: '明亮男声', gender: 'male', voice_id: 403003 },
  { id: 'xiaozhi_zh_f_soft', name: '柔和女声', gender: 'female', voice_id: 603004 },
  { id: 'xiaozhi_zh_m_deep', name: '深沉男声', gender: 'male', voice_id: 403004 }
]);

function splitTenlaiText(value, maxChars = 95) {
  const remaining = [...String(value || '').trim()];
  const chunks = [];
  const punctuation = new Set(['。', '！', '？', '；', '，', '!', '?', ';', ',']);
  while (remaining.length) {
    if (remaining.length <= maxChars) {
      chunks.push(remaining.splice(0).join(''));
      break;
    }
    let cut = maxChars;
    for (let index = maxChars; index >= Math.floor(maxChars * 0.6); index--) {
      if (punctuation.has(remaining[index - 1])) { cut = index; break; }
    }
    chunks.push(remaining.splice(0, cut).join(''));
  }
  return chunks.filter(Boolean);
}

function getTenlaiVoiceCatalog() {
  return TENLAI_VOICES.map(({ id, name, gender }) => ({
    id, name, gender, style: name
  }));
}

async function synthesizeTenlaiTts({ text, voice = 'xiaozhi_zh_f_warm', apiKey, fetchImpl = globalThis.fetch } = {}) {
  const narration = String(text || '').trim();
  if (!narration) throw new Error('配音文案不能为空');
  if ([...narration].length > 600) throw new Error('配音文案超过600字，请先精简');
  const selected = TENLAI_VOICES.find(item => item.id === voice) || TENLAI_VOICES[0];
  const chunks = splitTenlaiText(narration);
  const audioDataUrls = [];
  for (const chunk of chunks) {
    const result = await tokenHubJson('/tenlai/ttsproxy/text_to_voice', {
      apiKey,
      method: 'POST',
      fetchImpl,
      timeoutMs: 55000,
      body: {
        model: 'tenlai-tts-v1.0',
        text: chunk,
        voice_setting: { voice_id: selected.voice_id, speed: 1, volume: 0 },
        audio_setting: { sample_rate: 24000 },
        output_format: 'mp3'
      }
    });
    if (result.status === 'failed') throw new Error('腾讯云中文配音生成失败');
    const audioValue = result?.data?.audio_url || result?.data?.audio;
    if (typeof audioValue !== 'string' || !audioValue) throw new Error('腾讯云 Tenlai 没有返回音频数据');
    if (audioValue.startsWith('https://')) {
      const audioUrl = safeTencentAssetUrl(audioValue);
      const response = await fetchImpl(audioUrl, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(25000) });
      if (!response.ok) throw new Error('下载腾讯云配音文件失败（HTTP ' + response.status + '）');
      const audio = await readLimited(response, 8 * 1024 * 1024, '配音');
      audioDataUrls.push('data:audio/mpeg;base64,' + audio.toString('base64'));
    } else if (audioValue.startsWith('data:audio/')) {
      audioDataUrls.push(audioValue);
    } else {
      const encoded = audioValue.split('').filter(char => char !== ' ' && char !== '\n' && char !== '\r' && char !== '\t').join('');
      if (!/^[A-Za-z0-9+/=]+$/.test(encoded)) throw new Error('腾讯云 Tenlai 返回的音频编码无效');
      const audio = Buffer.from(encoded, 'base64');
      if (audio.length < 1024 || audio.length > 8 * 1024 * 1024) throw new Error('腾讯云配音数据大小异常');
      audioDataUrls.push('data:audio/mpeg;base64,' + encoded);
    }
  }
  return { success: true, audio_data_urls: audioDataUrls, voice: selected.id };
}

function hmac(key, value, encoding) {
  return crypto.createHmac('sha256', key).update(value, 'utf8').digest(encoding);
}

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

async function callTencentTiia(action, payload, env = process.env, fetchImpl = globalThis.fetch) {
  const secretId = String(env.TENCENTCLOUD_SECRET_ID || env.TCB_SECRET_ID || '').trim();
  const secretKey = String(env.TENCENTCLOUD_SECRET_KEY || env.TCB_SECRET_KEY || '').trim();
  const region = String(env.TENCENTCLOUD_REGION || 'ap-shanghai').trim();
  if (!secretId || !secretKey) throw new Error('腾讯云图像处理 API 凭证尚未配置');
  const host = 'tiia.tencentcloudapi.com';
  const service = 'tiia';
  const version = '2019-05-29';
  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const body = JSON.stringify(payload);
  const canonicalHeaders = 'content-type:application/json; charset=utf-8\nhost:' + host + '\n';
  const signedHeaders = 'content-type;host';
  const canonicalRequest = 'POST\n/\n\n' + canonicalHeaders + '\n' + signedHeaders + '\n' + sha256(body);
  const credentialScope = date + '/' + service + '/tc3_request';
  const stringToSign = 'TC3-HMAC-SHA256\n' + timestamp + '\n' + credentialScope + '\n' + sha256(canonicalRequest);
  const secretDate = hmac('TC3' + secretKey, date);
  const secretService = hmac(secretDate, service);
  const secretSigning = hmac(secretService, 'tc3_request');
  const signature = hmac(secretSigning, stringToSign, 'hex');
  const authorization = 'TC3-HMAC-SHA256 Credential=' + secretId + '/' + credentialScope +
    ', SignedHeaders=' + signedHeaders + ', Signature=' + signature;
  const response = await fetchImpl('https://' + host + '/', {
    method: 'POST',
    headers: {
      Authorization: authorization,
      'Content-Type': 'application/json; charset=utf-8',
      Host: host,
      'X-TC-Action': action,
      'X-TC-Version': version,
      'X-TC-Timestamp': String(timestamp),
      'X-TC-Region': region
    },
    body,
    signal: AbortSignal.timeout(45000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.Response?.Error) {
    const error = data?.Response?.Error || {};
    throw new Error('腾讯云图像处理失败：' + String(error.Message || error.Code || response.status).slice(0, 200));
  }
  return data.Response || {};
}

async function upscaleImageWithTencentTiia({ dataUrl, env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const image = imageDataUrl(dataUrl, 3 * 1024 * 1024);
  if (!['image/jpeg', 'image/png'].includes(image.mime)) {
    throw new Error('腾讯云 EnhanceImage 目前只支持 JPG 或 PNG 图片');
  }
  const result = await callTencentTiia('EnhanceImage', {
    ImageBase64: image.buffer.toString('base64')
  }, env, fetchImpl);
  const encoded = String(result.EnhancedImage || '').trim();
  if (!encoded || !/^[A-Za-z0-9+/=]+$/.test(encoded)) throw new Error('腾讯云 EnhanceImage 没有返回有效图片');
  const output = Buffer.from(encoded, 'base64');
  if (!output.length || output.length > 12 * 1024 * 1024) throw new Error('腾讯云增强图片大小异常');
  let mime = 'image/jpeg';
  if (output[0] === 0x89 && output[1] === 0x50 && output[2] === 0x4e && output[3] === 0x47) mime = 'image/png';
  else if (output[0] === 0x42 && output[1] === 0x4d) mime = 'image/bmp';
  return { dataUrl: 'data:' + mime + ';base64,' + output.toString('base64'), request_id: result.RequestId || '' };
}

async function submitHunyuanImageToVideo({ dataUrl, prompt, apiKey, fetchImpl = globalThis.fetch } = {}) {
  const image = imageDataUrl(dataUrl, 10 * 1024 * 1024);
  if (!['image/jpeg', 'image/png'].includes(image.mime)) {
    throw new Error('腾讯混元 hy-video-v1.5 图生视频目前仅接受 JPG 或 PNG 图片');
  }
  const cleanPrompt = String(prompt || '').trim();
  if (cleanPrompt.length > 200) throw new Error('动态镜头描述不能超过200个字符');
  const result = await tokenHubJson('/wand/hunyuan-video/generation', {
    apiKey,
    method: 'POST',
    fetchImpl,
    timeoutMs: 35000,
    body: {
      model: 'hy-video-v1.5',
      prompt: cleanPrompt,
      image: 'data:' + image.mime + ';base64,' + image.buffer.toString('base64')
    }
  });
  if (result.status === 'failed' || result.error) {
    throw new Error('腾讯混元图生视频提交失败：' + String(result.error?.message || result.error || '上游拒绝任务').slice(0, 200));
  }
  const taskId = String(result.task_id || '').trim();
  if (!taskId || taskId.length > 256 || !/^[A-Za-z0-9_.-]+$/.test(taskId)) {
    throw new Error('腾讯混元没有返回有效视频任务编号');
  }
  return { success: true, job_id: taskId, status: 'pending', engine: '腾讯云 TokenHub hy-video-v1.5', request_id: result.request_id || '' };
}

async function describeHunyuanImageToVideo({ jobId, apiKey, fetchImpl = globalThis.fetch } = {}) {
  const id = String(jobId || '').trim();
  if (!id || id.length > 256 || !/^[A-Za-z0-9_.-]+$/.test(id)) throw new Error('视频任务编号格式不正确');
  const result = await tokenHubJson('/wand/hunyuan-video/tasks/' + encodeURIComponent(id), {
    apiKey, fetchImpl, timeoutMs: 15000
  });
  const status = String(result.status || '').toLowerCase();
  if (status === 'failed') {
    return { success: false, status: 'failed', error: String(result.error?.message || result.error?.code || '腾讯混元视频任务失败').slice(0, 200) };
  }
  if (status === 'succeeded') {
    const videoUrl = safeTencentAssetUrl(result.videos?.[0]?.url);
    return { success: true, status: 'completed', video_url: videoUrl };
  }
  if (status === 'queued' || status === 'running') {
    return { success: true, status: status === 'queued' ? 'pending' : 'running' };
  }
  return { success: true, status: 'unknown' };
}

async function downloadHunyuanVideo({ jobId, apiKey, fetchImpl = globalThis.fetch } = {}) {
  const status = await describeHunyuanImageToVideo({ jobId, apiKey, fetchImpl });
  if (status.status !== 'completed' || !status.video_url) throw new Error(status.error || '腾讯混元视频尚未生成完成');
  const response = await fetchImpl(status.video_url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('下载腾讯混元视频失败（HTTP ' + response.status + '）');
  const mime = String(response.headers.get('content-type') || '').toLowerCase();
  if (!mime.includes('video/mp4')) throw new Error('腾讯混元结果不是 MP4 视频');
  const buffer = await readLimited(response, MAX_VIDEO_BYTES, '动态镜头视频');
  if (buffer.length < 1024) throw new Error('腾讯混元返回的视频文件无效');
  return { video_data_url: 'data:video/mp4;base64,' + buffer.toString('base64'), size: buffer.length };
}

module.exports = {
  imageDataUrl,
  upscaleImageWithTencentTiia,
  submitHunyuanImageToVideo,
  describeHunyuanImageToVideo,
  downloadHunyuanVideo,
  tokenHubKey,
  callTencentTiia,
  getTenlaiVoiceCatalog,
  synthesizeTenlaiTts
};
