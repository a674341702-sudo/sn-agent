import { getAiServiceUrl } from './ai-service-client.js';
import { getCloudBaseAccessToken } from './cloudbase-storage-client.js';

async function parseError(response, fallback) {
  try { const data = await response.json(); return data?.detail || data?.message || data?.error || fallback; }
  catch { return fallback; }
}

function endpoint(service, config) {
  const url = getAiServiceUrl(service, config);
  if (!url) throw new Error('SN统一AI服务地址尚未配置：' + service);
  return url;
}

async function jsonPost(service, payload, { signal, fetchImpl = globalThis.fetch, config, auth = false, getAccessToken = getCloudBaseAccessToken } = {}) {
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
  if (auth) headers.Authorization = 'Bearer ' + await getAccessToken();
  const response = await fetchImpl(endpoint(service, config), {
    method: 'POST', headers,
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
export async function generateAiImage(payload = {}, options = {}) {
  const prompt = String(payload.prompt || '').trim();
  const count = Number(payload.n ?? 1);
  if (prompt.length < 4 || prompt.length > 2000) throw new Error('参考图描述需要4到2000个字符');
  if (!Number.isInteger(count) || count < 1 || count > 4) throw new Error('参考图一次只能生成1到4张');
  const result = await jsonPost('imageGeneration', { ...payload, prompt, n: count }, options);
  if (!Array.isArray(result?.data) || !result.data.length) throw new Error('图片生成接口没有返回图片');
  const images = result.data.map(item => {
    if (typeof item?.b64_json === 'string' && item.b64_json.length > 100) {
      const mime = item.b64_json.startsWith('/9j/') ? 'image/jpeg'
        : item.b64_json.startsWith('UklGR') ? 'image/webp' : 'image/png';
      return { src: 'data:' + mime + ';base64,' + item.b64_json, revisedPrompt: item.revised_prompt || '' };
    }
    if (typeof item?.url === 'string' && item.url.startsWith('https://')) {
      return { src: item.url, revisedPrompt: item.revised_prompt || '' };
    }
    throw new Error('图片生成接口返回了无效图片地址或数据');
  });
  return { ...result, images };
}

export async function transcribeMerchantAudio(file, options = {}) {
  if (!(file instanceof Blob) || !file.size) throw new Error('请先选择有效的录音或音频文件');
  if (file.size > 25 * 1024 * 1024) throw new Error('音频文件不能超过25MB，请先压缩或截取');
  if (!/^audio\//i.test(file.type) && !/\.(wav|mp3|m4a|aac|ogg|webm|flac)$/i.test(file.name || '')) {
    throw new Error('语音识别仅支持 WAV、MP3、M4A、AAC、OGG、WebM 或 FLAC 音频');
  }
  const result = await filePost('asr', file, { language: options.language || 'zh' }, options);
  if (!result.contentType.includes('application/json')) throw new Error('语音识别接口未返回JSON转写结果');
  let payload;
  try { payload = JSON.parse(await result.blob.text()); }
  catch { throw new Error('语音识别接口返回的JSON无法解析'); }
  const text = payload?.text || payload?.transcription || payload?.result?.text || payload?.data?.text;
  if (typeof text !== 'string' || !text.trim()) throw new Error('语音识别没有返回有效文字，请检查音频内容或供应商格式');
  return { ...payload, text: text.trim() };
}

async function readFileAsDataUrl(file) {
  if (typeof FileReader === 'function') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取待增强图片失败'));
      reader.onload = () => typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('图片数据格式不正确'));
      reader.readAsDataURL(file);
    });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  if (typeof btoa !== 'function') throw new Error('当前设备不支持图片 Base64 编码');
  return 'data:' + file.type + ';base64,' + btoa(binary);
}

async function prepareTencentEnhanceImage(file) {
  if (!(file instanceof Blob) || !file.size || file.size > 20 * 1024 * 1024) {
    throw new Error('图片增强仅支持小于20MB的有效图片');
  }
  const mime = String(file.type || '').toLowerCase();
  if (['image/jpeg', 'image/png'].includes(mime) && file.size <= 3 * 1024 * 1024) return file;
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    throw new Error('图片超过腾讯云清晰度增强的大小或格式限制，请选择较小的 JPG/PNG 图片');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const maxEdge = 1600;
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('无法准备图片增强素材');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const output = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!output || !output.size || output.size > 3 * 1024 * 1024) {
      throw new Error('压缩后的图片仍超过腾讯云4MB Base64限制，请换一张较小图片');
    }
    return output;
  } finally {
    try { bitmap.close?.(); } catch (_) {}
  }
}

export async function upscaleMerchantImage(file, options = {}) {
  const prepared = await prepareTencentEnhanceImage(file);
  const dataUrl = await readFileAsDataUrl(prepared);
  const result = await jsonPost('imageUpscale', {
    image_data_url: dataUrl
  }, { ...options, auth: true });
  if (result?.success !== true || typeof result.data_url !== 'string' || !result.data_url.startsWith('data:image/')) {
    throw new Error('腾讯云图片增强没有返回有效图片');
  }
  const response = await fetchImplDataUrl(result.data_url, options.fetchImpl || globalThis.fetch);
  if (!response.ok) throw new Error('读取腾讯云增强图片失败');
  const blob = await response.blob();
  if (!blob.type.startsWith('image/') || !blob.size) throw new Error('腾讯云图片增强返回的图片文件无效');
  return blob;
}

async function fetchImplDataUrl(dataUrl, fetchImpl) {
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持读取增强图片');
  return fetchImpl(dataUrl);
}
