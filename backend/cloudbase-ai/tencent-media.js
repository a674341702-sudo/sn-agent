'use strict';

const crypto = require('node:crypto');

const TOKENHUB_BASE = 'https://tokenhub.tencentmaas.com/v1';
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 12 * 1024 * 1024;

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

async function upscaleImageWithTokenHub({ dataUrl, apiKey, scale = 2, fetchImpl = globalThis.fetch } = {}) {
  const image = imageDataUrl(dataUrl);
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('腾讯云 TokenHub API Key 尚未配置');
  const factor = Math.max(1, Math.min(4, Number(scale) || 2));
  const submit = await fetchImpl(TOKENHUB_BASE + '/wand/tool/image-super-resolution', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      image_url: 'data:' + image.mime + ';base64,' + image.buffer.toString('base64'),
      mode: 'percent',
      percent: factor
    }),
    signal: AbortSignal.timeout(25000)
  });
  const submitted = await submit.json().catch(() => ({}));
  if (!submit.ok) throw new Error('腾讯云图片增强提交失败：' + String(submitted?.error?.message || submitted?.message || submit.status).slice(0, 180));
  const taskId = String(submitted.task_id || '').trim();
  if (!taskId || taskId.length > 256 || !/^[A-Za-z0-9_.-]+$/.test(taskId)) {
    throw new Error('腾讯云图片增强没有返回有效任务编号');
  }

  const deadline = Date.now() + 45000;
  let result = null;
  while (Date.now() < deadline) {
    await wait(2500);
    const statusResponse = await fetchImpl(
      TOKENHUB_BASE + '/wand/tool/image-super-resolution/tasks/' + encodeURIComponent(taskId),
      { method: 'GET', headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) }
    );
    result = await statusResponse.json().catch(() => ({}));
    if (!statusResponse.ok) throw new Error('腾讯云图片增强查询失败：' + String(result?.error?.message || result?.message || statusResponse.status).slice(0, 180));
    if (result.status === 'failed') throw new Error('腾讯云图片增强失败：' + String(result?.error?.message || '上游任务失败').slice(0, 180));
    if (result.status === 'completed') break;
  }
  if (result?.status !== 'completed' || !result?.output?.file_url) {
    throw new Error('腾讯云图片增强任务仍在处理中，请稍后重试');
  }
  const fileUrl = safeTencentAssetUrl(result.output.file_url);
  const fileResponse = await fetchImpl(fileUrl, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(20000) });
  if (!fileResponse.ok) throw new Error('下载腾讯云增强图片失败（HTTP ' + fileResponse.status + '）');
  const mime = String(fileResponse.headers.get('content-type') || 'image/jpeg').split(';')[0].toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw new Error('腾讯云图片增强返回了不支持的图片格式');
  const output = await readLimited(fileResponse, 12 * 1024 * 1024, '增强图片');
  return { dataUrl: 'data:' + mime + ';base64,' + output.toString('base64'), task_id: taskId };
}

function hmac(key, value, encoding) {
  return crypto.createHmac('sha256', key).update(value, 'utf8').digest(encoding);
}

function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

async function callTencentVclm(action, payload, env = process.env, fetchImpl = globalThis.fetch) {
  const secretId = String(env.TENCENTCLOUD_SECRET_ID || env.TCB_SECRET_ID || '').trim();
  const secretKey = String(env.TENCENTCLOUD_SECRET_KEY || env.TCB_SECRET_KEY || '').trim();
  const region = String(env.TENCENTCLOUD_REGION || 'ap-shanghai').trim();
  if (!secretId || !secretKey) throw new Error('腾讯云混元生视频 API 凭证尚未配置');
  const host = 'vclm.tencentcloudapi.com';
  const service = 'vclm';
  const version = '2024-05-23';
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
    signal: AbortSignal.timeout(35000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.Response?.Error) {
    const error = data?.Response?.Error || {};
    throw new Error('腾讯云混元接口失败：' + String(error.Message || error.Code || response.status).slice(0, 200));
  }
  return data.Response || {};
}

async function submitHunyuanImageToVideo({ dataUrl, prompt, resolution = '480p', fetchImpl = globalThis.fetch, env = process.env } = {}) {
  const image = imageDataUrl(dataUrl);
  const cleanPrompt = String(prompt || '').trim();
  if (cleanPrompt.length > 200) throw new Error('动态镜头描述不能超过200个字符');
  if (!['480p', '720p', '1080p'].includes(resolution)) throw new Error('腾讯混元视频分辨率不正确');
  const response = await callTencentVclm('SubmitImageToVideoGeneralJob', {
    Image: { Base64: image.buffer.toString('base64') },
    Prompt: cleanPrompt,
    Resolution: resolution,
    Fps: 24,
    LogoAdd: 1
  }, env, fetchImpl);
  const jobId = String(response.JobId || '').trim();
  if (!jobId || !/^[A-Za-z0-9_-]{6,100}$/.test(jobId)) throw new Error('腾讯混元没有返回有效视频任务编号');
  return { success: true, job_id: jobId, status: 'pending', engine: '腾讯混元生视频' };
}

async function describeHunyuanImageToVideo({ jobId, fetchImpl = globalThis.fetch, env = process.env } = {}) {
  const id = String(jobId || '').trim();
  if (!/^[A-Za-z0-9_-]{6,100}$/.test(id)) throw new Error('视频任务编号格式不正确');
  const response = await callTencentVclm('DescribeImageToVideoGeneralJob', { JobId: id }, env, fetchImpl);
  const status = String(response.Status || '').toUpperCase();
  if (status === 'FAIL') return { success: false, status: 'failed', error: String(response.ErrorMessage || response.ErrorCode || '腾讯混元视频任务失败').slice(0, 200) };
  if (status === 'DONE') {
    const videoUrl = safeTencentAssetUrl(response.ResultVideoUrl);
    return { success: true, status: 'completed', video_url: videoUrl };
  }
  if (status === 'WAIT' || status === 'RUN') return { success: true, status: status === 'WAIT' ? 'pending' : 'running' };
  return { success: true, status: 'unknown' };
}

async function downloadHunyuanVideo({ jobId, fetchImpl = globalThis.fetch, env = process.env } = {}) {
  const status = await describeHunyuanImageToVideo({ jobId, fetchImpl, env });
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
  upscaleImageWithTokenHub,
  submitHunyuanImageToVideo,
  describeHunyuanImageToVideo,
  downloadHunyuanVideo,
  callTencentVclm
};
