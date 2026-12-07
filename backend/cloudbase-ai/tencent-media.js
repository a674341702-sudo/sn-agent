'use strict';

const crypto = require('node:crypto');
const TOKENHUB_BASE = 'https://tokenhub.tencentmaas.com/v1';
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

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
    const errorCode = data?.error?.code || data?.code || '';
    const diagnostic = String(detail).slice(0, 180);
    if (response.status === 403 || /model.{0,30}(not allowed|allowed list)|not in allowed list|access denied/i.test(diagnostic)) {
      throw new Error('腾讯云 TokenHub 未向当前 API Key 开通 hy-video-v1.5 视觉模型权限，请在控制台“在线推理-视觉模型”启用该模型后再试（' + diagnostic + (errorCode ? '；错误码 ' + errorCode : '') + '）');
    }
    throw new Error('腾讯云 TokenHub 请求失败（HTTP ' + response.status + '）：' + diagnostic);
  }
  return data;
}


const TENCENT_TTS_VOICES = Object.freeze([
  { id: 'xiaozhi_zh_f_warm', name: '温柔女声', gender: 'female', voice_type: 1003 },
  { id: 'xiaozhi_zh_f_clear', name: '清晰女声', gender: 'female', voice_type: 1002 },
  { id: 'xiaozhi_zh_m_steady', name: '稳重男声', gender: 'male', voice_type: 1001 },
  { id: 'xiaozhi_zh_m_bright', name: '明亮男声', gender: 'male', voice_type: 1004 },
  { id: 'xiaozhi_zh_f_soft', name: '柔和女声', gender: 'female', voice_type: 1005 },
  { id: 'xiaozhi_zh_m_deep', name: '深沉男声', gender: 'male', voice_type: 1008 }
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

function getTencentVoiceCatalog() {
  return TENCENT_TTS_VOICES.map(({ id, name, gender }) => ({ id, name, gender, style: name }));
}

async function synthesizeTencentTts({ text, voice = 'xiaozhi_zh_f_warm', env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const narration = String(text || '').trim();
  if (!narration) throw new Error('配音文案不能为空');
  if ([...narration].length > 600) throw new Error('配音文案超过600字，请先精简');
  const selected = TENCENT_TTS_VOICES.find(item => item.id === voice) || TENCENT_TTS_VOICES[0];
  const chunks = splitTenlaiText(narration, 140);
  const audioDataUrls = [];
  const requestIds = [];
  for (const chunk of chunks) {
    const result = await callTencentCloudApi({
      service: 'tts',
      host: 'tts.tencentcloudapi.com',
      version: '2019-08-23',
      action: 'TextToVoice',
      region: env.SN_TENCENT_TTS_REGION || 'ap-shanghai',
      env,
      fetchImpl,
      payload: {
        Text: chunk,
        SessionId: 'sn-' + crypto.randomUUID(),
        Volume: 0,
        Speed: 0,
        ProjectId: 0,
        ModelType: 1,
        VoiceType: selected.voice_type,
        PrimaryLanguage: 1,
        SampleRate: 16000,
        Codec: 'mp3',
        EnableSubtitle: false
      }
    });
    const encoded = String(result.Audio || '').trim();
    if (!encoded || !/^[A-Za-z0-9+/=]+$/.test(encoded)) throw new Error('腾讯云 TTS 没有返回有效音频数据');
    const audio = Buffer.from(encoded, 'base64');
    if (audio.length < 1024 || audio.length > 8 * 1024 * 1024) throw new Error('腾讯云 TTS 音频数据大小异常');
    audioDataUrls.push('data:audio/mpeg;base64,' + encoded);
    if (result.RequestId) requestIds.push(String(result.RequestId));
  }
  return { success: true, audio_data_urls: audioDataUrls, voice: selected.id, request_ids: requestIds };
}

function hmac(key, value, encoding) {
  return crypto.createHmac('sha256', key).update(value, 'utf8').digest(encoding);
}

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

async function callTencentCloudApi({ service, host, version, action, payload, region: requestedRegion, env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const secretId = String(env.SN_TENCENT_SECRET_ID || env.TCB_SECRET_ID || '').trim();
  const secretKey = String(env.SN_TENCENT_SECRET_KEY || env.TCB_SECRET_KEY || '').trim();
  const region = String(requestedRegion || env.SN_TENCENT_REGION || 'ap-guangzhou').trim();
  if (!secretId || !secretKey) throw new Error('腾讯云 API 凭证尚未配置');
  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const body = JSON.stringify(payload || {});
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
      'X-TC-Action': action,
      'X-TC-Version': version,
      'X-TC-Timestamp': String(timestamp),
      'X-TC-Region': region
    },
    body,
    signal: AbortSignal.timeout(60000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.Response?.Error) {
    const error = data?.Response?.Error || {};
    throw new Error('腾讯云 ' + service + ' API ' + action + ' 失败：' + String(error.Message || error.Code || response.status).slice(0, 200));
  }
  return data.Response || {};
}

async function callTencentTiia(action, payload, env = process.env, fetchImpl = globalThis.fetch) {
  return callTencentCloudApi({
    service: 'tiia',
    host: 'tiia.tencentcloudapi.com',
    version: '2019-05-29',
    action,
    payload,
    region: env.SN_TENCENT_TIIA_REGION || 'ap-shanghai',
    env,
    fetchImpl
  });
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

async function submitHunyuanImageToVideo({ dataUrl, prompt, env = process.env, apiKey, fetchImpl = globalThis.fetch } = {}) {
  // TokenHub accepts images up to 10 MB. VCLM is attempted only when its
  // separate TencentCloud API credentials are present; TokenHub is the
  // supported fallback when VCLM is not configured or has no capacity.
  const image = imageDataUrl(dataUrl, 10 * 1024 * 1024);
  const text = String(prompt || '').trim().slice(0, 200);
  if (!text) throw new Error('图生视频提示词不能为空');

  const secretId = String(env.SN_TENCENT_SECRET_ID || env.TCB_SECRET_ID || '').trim();
  const secretKey = String(env.SN_TENCENT_SECRET_KEY || env.TCB_SECRET_KEY || '').trim();
  const hasVclmCredentials = Boolean(secretId && secretKey);
  let vclmFailure = null;

  if (hasVclmCredentials && image.buffer.length <= 4 * 1024 * 1024) {
    try {
      const result = await callTencentCloudApi({
        service: 'vclm',
        host: 'vclm.tencentcloudapi.com',
        version: '2024-05-23',
        action: 'SubmitImageToVideoGeneralJob',
        region: env.SN_TENCENT_VCLM_REGION || 'ap-guangzhou',
        env,
        fetchImpl,
        payload: {
          Image: { Base64: image.buffer.toString('base64') },
          Prompt: text,
          Resolution: '720p',
          Fps: 24,
          LogoAdd: 1
        }
      });
      if (!result.JobId) throw new Error('腾讯混元生视频没有返回任务编号');
      return { success: true, task_id: String(result.JobId), provider: '腾讯云 VCLM', request_id: String(result.RequestId || '') };
    } catch (error) {
      const message = String(error?.message || error);
      const canFallback = /资源不足|resource.?insufficient|capacity|quota|temporarily unavailable|credentials? (?:are )?not configured|凭证尚未配置|AuthFailure|认证失败/i.test(message);
      if (!canFallback) throw error;
      vclmFailure = message;
    }
  }

  const key = String(apiKey || tokenHubKey(env)).trim();
  if (!key) {
    if (vclmFailure) throw new Error('腾讯 VCLM 暂不可用，且 TokenHub API Key 未配置：' + vclmFailure.slice(0, 160));
    throw new Error('腾讯云 TokenHub API Key 尚未配置，无法提交图生视频任务');
  }

  const fallback = await tokenHubJson('/wand/hunyuan-video/generation', {
    apiKey: key,
    method: 'POST',
    fetchImpl,
    timeoutMs: 35000,
    body: {
      model: 'hy-video-v1.5',
      prompt: text,
      image: 'data:' + image.mime + ';base64,' + image.buffer.toString('base64')
    }
  });
  if (fallback.status === 'failed' || fallback.error) {
    const detail = fallback.error?.message || fallback.error?.code || '上游拒绝任务';
    throw new Error('腾讯云 TokenHub hy-video-v1.5 图生视频提交失败：' + String(detail).slice(0, 180));
  }
  const fallbackId = String(fallback.task_id || '').trim();
  if (!fallbackId || fallbackId.length > 240 || !/^[A-Za-z0-9_.-]+$/.test(fallbackId)) {
    throw new Error('腾讯 TokenHub Hunyuan Video 没有返回有效任务编号');
  }
  return {
    success: true,
    task_id: 'th_' + fallbackId,
    provider: '腾讯云 TokenHub hy-video-v1.5',
    request_id: fallback.request_id || '',
    fallback_reason: vclmFailure ? 'VCLM 暂不可用，已切换 TokenHub' : (hasVclmCredentials ? '' : '未配置独立 VCLM 凭证，使用 TokenHub')
  };
}
async function describeHunyuanImageToVideo({ jobId, env = process.env, apiKey, fetchImpl = globalThis.fetch } = {}) {
  const id = String(jobId || '').trim();
  if (!/^[A-Za-z0-9_.-]{6,256}$/.test(id)) throw new Error('图生视频任务编号无效');
  if (id.startsWith('th_')) {
    const key = String(apiKey || tokenHubKey(env)).trim();
    const taskId = id.slice(3);
    const result = await tokenHubJson('/wand/hunyuan-video/tasks/' + encodeURIComponent(taskId), {
      apiKey: key, fetchImpl, timeoutMs: 15000
    });
    const status = String(result.status || '').toLowerCase();
    if (status === 'failed') {
      return { status: 'failed', error: { message: String(result.error?.message || result.error?.code || 'TokenHub Hunyuan Video 任务失败') } };
    }
    if (status === 'succeeded') {
      const url = safeTencentAssetUrl(result.videos?.[0]?.url);
      return { status: 'succeeded', videos: [{ url }] };
    }
    return { status: status === 'queued' ? 'queued' : 'running' };
  }
  const result = await callTencentCloudApi({
    service: 'vclm',
    host: 'vclm.tencentcloudapi.com',
    version: '2024-05-23',
    action: 'DescribeImageToVideoGeneralJob',
    region: env.SN_TENCENT_VCLM_REGION || 'ap-guangzhou',
    env,
    fetchImpl,
    payload: { JobId: id }
  });
  if (result.Status === 'FAIL') {
    return { status: 'failed', error: { message: String(result.ErrorMessage || result.ErrorCode || '腾讯混元生视频任务失败') } };
  }
  if (result.Status === 'DONE') {
    return { status: 'succeeded', videos: result.ResultVideoUrl ? [{ url: result.ResultVideoUrl }] : [] };
  }
  return { status: result.Status === 'WAIT' ? 'queued' : 'running' };
}

async function downloadHunyuanVideo({ url } = {}) {
  const videoUrl = safeTencentAssetUrl(url);
  // Return the signed COS URL, not Base64 MP4: CloudBase HTTP responses are limited to 6 MB.
  return { video_url: videoUrl };
}

module.exports = {
  imageDataUrl,
  upscaleImageWithTencentTiia,
  submitHunyuanImageToVideo,
  describeHunyuanImageToVideo,
  downloadHunyuanVideo,
  tokenHubKey,
  callTencentTiia,
  callTencentCloudApi,
  getTencentVoiceCatalog,
  synthesizeTencentTts
};
