import { getAiServiceUrl } from './ai-service-client.js';

export async function generateMerchantProductionPlan({ brief, assets, visualAnalysis, targetSeconds = 30, signal } = {}) {
  const endpoint = getAiServiceUrl('director');
  if (!endpoint) return null;
  if (!Array.isArray(assets) || !assets.length) throw new Error('制作计划缺少照片或视频素材');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({
      brief: brief || {},
      visual_analysis: Array.isArray(visualAnalysis) ? visualAnalysis : undefined,
      assets: assets.map(asset => ({
        name: String(asset.name || 'merchant-media'),
        media_type: String(asset.media_type || 'image'),
        size: Number(asset.size) || 0,
        width: Number.isFinite(asset.width) ? asset.width : undefined,
        height: Number.isFinite(asset.height) ? asset.height : undefined,
        duration: Number.isFinite(asset.duration) ? asset.duration : undefined
      })),
      target_seconds: targetSeconds
    }),
    signal,
    cache: 'no-store',
    credentials: 'omit'
  });
  if (!response.ok) {
    let detail = '';
    try { const payload = await response.json(); detail = payload.detail || payload.message || ''; } catch {}
    throw new Error(detail || '统一制作计划服务返回错误（HTTP ' + response.status + '）');
  }
  const payload = await response.json();
  if (payload?.success !== true || !(payload.content || payload.script) || !Array.isArray(payload.storyboard || payload.shots)) {
    throw new Error('统一制作计划服务返回的数据不完整');
  }
  return { ...payload, content: payload.content || payload.script, storyboard: payload.storyboard || payload.shots };
}
