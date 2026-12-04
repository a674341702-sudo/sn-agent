import { getAiServiceUrl } from './ai-service-client.js';

async function parseError(response, fallback) {
  try { const data = await response.json(); return data?.detail || data?.message || data?.error || fallback; }
  catch { return fallback; }
}

function endpoint(service, config) {
  const url = getAiServiceUrl(service, config);
  if (!url) throw new Error('SN统一AI服务地址尚未配置：' + service);
  return url;
}

async function jsonPost(service, payload, { signal, fetchImpl = globalThis.fetch, config } = {}) {
  const response = await fetchImpl(endpoint(service, config), {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}), signal, cache: 'no-store', credentials: 'omit'
  });
  if (!response.ok) throw new Error(await parseError(response, 'AI供应商请求失败（HTTP ' + response.status + '）'));
  return response.json();
}

async function filePost(service, file, fields, { signal, fetchImpl = globalThis.fetch, config } = {}) {
  if (!(file instanceof Blob) || !file.size) throw new Error('请先选择有效文件');
  const form = new FormData();
  form.append('file', file, file.name || 'source.bin');
  Object.entries(fields || {}).forEach(([key, value]) => form.append(key, String(value)));
  const response = await fetchImpl(endpoint(service, config), {
    method: 'POST', headers: { Accept: 'application/json, audio/*, image/*' },
    body: form, signal, cache: 'no-store', credentials: 'omit'
  });
  if (!response.ok) throw new Error(await parseError(response, 'AI文件处理失败（HTTP ' + response.status + '）'));
  return { blob: await response.blob(), contentType: response.headers.get('content-type') || '' };
}

export const invokeDirectorModel = (payload, options) => jsonPost('directorModel', payload, options);
export const generateAiImage = (payload, options) => jsonPost('imageGeneration', payload, options);

export async function transcribeMerchantAudio(file, options = {}) {
  const result = await filePost('asr', file, { language: options.language || 'zh' }, options);
  if (!result.contentType.includes('application/json')) throw new Error('语音识别接口未返回JSON转写结果');
  return JSON.parse(await result.blob.text());
}

export async function upscaleMerchantImage(file, options = {}) {
  const result = await filePost('imageUpscale', file, { scale: options.scale || 2 }, options);
  if (!result.contentType.startsWith('image/')) throw new Error('图片增强接口未返回图片文件');
  return result.blob;
}
