'use strict';

/**
 * HappyHorse 1.1 image-to-video adapter for the SN CloudBase Node.js 20 function.
 * This module is deliberately side-effect free on import: it never spends quota
 * until createHappyHorseTask() is explicitly called by an API route.
 */

const MODEL = 'happyhorse-1.1-i2v';
const SUBMIT_PATH = '/api/v1/services/aigc/video-generation/video-synthesis';
const TASK_PATH = '/api/v1/tasks/';
const MAX_PROMPT_LENGTH = 2000;

function getConfig(env = process.env) {
  const apiKey = String(env.DASHSCOPE_API_KEY || '').trim();
  const endpointText = String(env.DASHSCOPE_VIDEO_ENDPOINT || '').trim();
  if (!apiKey) throw new Error('DASHSCOPE_API_KEY 尚未配置');
  if (!endpointText) throw new Error('DASHSCOPE_VIDEO_ENDPOINT 尚未配置');
  let endpoint;
  try { endpoint = new URL(endpointText); } catch { throw new Error('HappyHorse 提交地址配置无效'); }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('HappyHorse 地址必须是无凭据的 HTTPS 地址');
  }
  if (!endpoint.hostname.endsWith('.cn-beijing.maas.aliyuncs.com') ||
      endpoint.pathname.replace(/\/+$/, '') !== SUBMIT_PATH) {
    throw new Error('HappyHorse 地址必须是华北2北京业务空间专属 video-synthesis 地址');
  }
  return { apiKey, endpoint };
}

function validateImageUrl(value) {
  if (typeof value !== 'string' || value.length > 4096) throw new Error('图片 URL 为空或过长');
  let url;
  try { url = new URL(value); } catch { throw new Error('图片 URL 格式不正确'); }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      url.search.length > 1024 || url.hash ||
      host === 'localhost' || host.endsWith('.localhost') ||
      host === '127.0.0.1' || host === '::1' ||
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ||
      !host.includes('.')) {
    throw new Error('图片必须使用公网可访问的 HTTPS URL');
  }
  return url.toString();
}

function validateOptions({ prompt, resolution = '480P', duration = 5 } = {}) {
  const cleanPrompt = String(prompt || '').trim();
  if (cleanPrompt.length < 8 || cleanPrompt.length > MAX_PROMPT_LENGTH) {
    throw new Error('视频提示词长度必须为8到2000个字符');
  }
  if (!['480P', '720P', '1080P'].includes(resolution)) throw new Error('不支持的分辨率');
  const seconds = Number(duration);
  if (!Number.isInteger(seconds) || seconds < 3 || seconds > 15) throw new Error('视频时长必须为3到15秒');
  return { prompt: cleanPrompt, resolution, duration: seconds };
}

async function readJson(response) {
  let payload;
  try { payload = await response.json(); } catch { throw new Error('HappyHorse 返回了无法识别的数据'); }
  if (!response.ok) {
    const message = payload?.message || payload?.code || ('HTTP ' + response.status);
    const error = new Error('HappyHorse 请求失败：' + String(message).slice(0, 500));
    error.statusCode = response.status >= 400 && response.status < 500 ? 502 : 503;
    throw error;
  }
  return payload;
}

async function createHappyHorseTask({
  imageUrl, prompt, resolution = '480P', duration = 5,
  fetchImpl = globalThis.fetch, env = process.env
} = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('当前 Node.js 环境不支持 fetch');
  const config = getConfig(env);
  const image = validateImageUrl(imageUrl);
  const options = validateOptions({ prompt, resolution, duration });
  const response = await fetchImpl(config.endpoint.toString(), {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + config.apiKey,
      'Content-Type': 'application/json',
      'X-DashScope-Async': 'enable'
    },
    body: JSON.stringify({
      model: MODEL,
      input: {
        prompt: options.prompt,
        media: [{ type: 'first_frame', url: image }]
      },
      parameters: { resolution: options.resolution, duration: options.duration }
    })
  });
  const payload = await readJson(response);
  const taskId = payload?.output?.task_id;
  if (typeof taskId !== 'string' || !taskId || taskId.length > 256) {
    throw new Error('HappyHorse 未返回有效 task_id');
  }
  return {
    success: true,
    engine: MODEL,
    task_id: taskId,
    task_status: String(payload?.output?.task_status || 'PENDING')
  };
}

async function getHappyHorseTask({ taskId, fetchImpl = globalThis.fetch, env = process.env } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('当前 Node.js 环境不支持 fetch');
  if (typeof taskId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(taskId)) {
    throw new Error('task_id 格式不正确');
  }
  const { apiKey, endpoint } = getConfig(env);
  const url = new URL(TASK_PATH + encodeURIComponent(taskId), endpoint.origin);
  const response = await fetchImpl(url.toString(), {
    method: 'GET',
    headers: { Authorization: 'Bearer ' + apiKey, Accept: 'application/json' }
  });
  const payload = await readJson(response);
  const output = payload?.output || {};
  const status = String(output.task_status || 'UNKNOWN').toUpperCase();
  const result = {
    success: true,
    engine: MODEL,
    task_id: taskId,
    task_status: status
  };
  if (status === 'SUCCEEDED' && typeof output.video_url === 'string') {
    result.video_url = output.video_url;
    result.video_url_expires_in = '24 hours';
  }
  if (status === 'FAILED') {
    result.error = String(output.message || payload?.message || '视频生成失败').slice(0, 500);
  }
  return result;
}

module.exports = {
  MODEL,
  createHappyHorseTask,
  getHappyHorseTask,
  validateImageUrl,
  validateOptions
};
