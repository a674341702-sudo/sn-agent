import { getAiProviderRegistry } from './ai-service-client.js';
import { upscaleMerchantImage } from './provider-adapter-client.js';

const SUPPORTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Enhance a single hero image only after an explicit UI opt-in and an enabled
 * server-side provider slot. Never fan out paid calls across every upload.
 */
export async function enhanceMerchantHeroImage(file, {
  enabled = false,
  signal,
  fetchImpl = globalThis.fetch,
  config,
  getAccessToken
} = {}) {
  if (enabled !== true) return { status: 'skipped_opt_out', file };
  if (!file || !SUPPORTED_IMAGE_TYPES.has(String(file.type || '').toLowerCase()) || !file.size) {
    return { status: 'skipped_unsupported_file', file };
  }
  const registry = await getAiProviderRegistry({ fetchImpl, config, signal });
  const slot = registry?.providers?.upscale;
  if (slot?.enabled !== true) {
    return {
      status: 'skipped_provider_disabled',
      file,
      reason: typeof slot?.reason === 'string' && slot.reason
        ? slot.reason
        : slot?.configured === true
          ? '图片增强供应商已配置，但管理员尚未开启远程调用或每日额度'
          : '图片增强供应商尚未配置'
    };
  }
  const blob = await upscaleMerchantImage(file, { fetchImpl, config, signal, scale: 2, getAccessToken });
  const type = String(blob?.type || '').toLowerCase().split(';')[0];
  if (!SUPPORTED_IMAGE_TYPES.has(type) || !blob.size) {
    throw new Error('图片增强服务返回的文件格式无效');
  }
  const extension = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
  const name = String(file.name || 'SN主视觉').replace(/\.[^.]+$/, '').slice(0, 80);
  return {
    status: 'enhanced',
    file: new File([blob], name + '-增强.' + extension, { type, lastModified: 0 })
  };
}
