import { buildCommercialDirectorBrief } from './commercial-director-playbook.js';
import { applyDirectorStoryboard } from './director-storyboard.js';
import { buildMerchantProductionContract, auditMerchantDirectorPlan } from './merchant-production-intelligence.js';
import { getCloudBaseAccessToken } from './cloudbase-storage-client.js';
import { getAiServiceBaseUrl } from './ai-service-client.js';

const DEFAULT_DIRECTOR_ENDPOINTS = [
  'https://soft-octopus-d2gtilapfb63a731c.service.tcloudbase.com/sn-agent-ai',
  'https://soft-octopus-d2gtilapfb63a731c-1544214278.ap-shanghai.app.tcloudbase.com/sn-agent-ai'
];

function gatewayRetryDelay(response) {
  const retryAfter = Number(response?.headers?.get?.('retry-after'));
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return Math.min(3000, Math.max(800, retryAfter * 1000));
  }
  return 1000;
}

function waitForGatewayRetry(response) {
  return new Promise(resolve => setTimeout(resolve, gatewayRetryDelay(response)));
}

function isDirectorImageFile(file) {
  return Boolean(file && (
    String(file.type || '').toLowerCase().startsWith('image/') ||
    /\.(?:jpe?g|png|webp|gif|avif)$/i.test(String(file.name || ''))
  ));
}

function imageFrame(file, maxDimension = 960) {
  return new Promise((resolve, reject) => {
    if (!isDirectorImageFile(file)) {
      reject(new Error('云端导演目前只接收 JPG、PNG、WebP、GIF 或 AVIF 图片'));
      return;
    }
    const bitmapPromise = typeof createImageBitmap === 'function'
      ? createImageBitmap(file)
      : Promise.reject(new Error('当前浏览器不支持图片解码'));
    bitmapPromise.then(bitmap => {
      try {
        const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('无法创建图片压缩画布');
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        resolve({
          name: String(file.name || '商家素材').slice(0, 80),
          dataUrl: canvas.toDataURL('image/jpeg', 0.72)
        });
      } catch (error) {
        reject(error);
      } finally {
        bitmap.close?.();
      }
    }, reject);
  });
}

export async function requestMerchantDirectorPlan({
  files,
  brief = '',
  industry = '其他门店',
  duration = 30,
  config = globalThis.XIAOZHI_CONFIG || {},
  fetchImpl = globalThis.fetch,
  signal,
  ratio = '9:16',
  referenceNotes = '',
  visualAnalysis = [],
  getAccessToken = getCloudBaseAccessToken
} = {}) {
  // The director has its own CloudBase/TokenHub route. Prefer it when configured,
  // while leaving the shared gateway untouched for TTS, music and other services.
  const dedicatedDirectorEndpoint = String(config.directorEndpoint || '').trim();
  const unifiedBase = dedicatedDirectorEndpoint
    ? ''
    : getAiServiceBaseUrl({ aiEndpoint: config.aiEndpoint || '' });
  const useUnifiedGateway = Boolean(unifiedBase);
  const endpoints = dedicatedDirectorEndpoint
    ? [dedicatedDirectorEndpoint]
    : useUnifiedGateway
      ? [unifiedBase + '/v1/director/generate']
      : DEFAULT_DIRECTOR_ENDPOINTS;
  if (!useUnifiedGateway && (!config.cloudBasePublishableKey || typeof getAccessToken !== 'function')) {
    return { configured: false, reason: '统一AI服务地址或旧版CloudBase登录配置尚未就绪' };
  }
  if (typeof fetchImpl !== 'function') throw new Error('当前环境不支持网络请求');
  if (useUnifiedGateway) {
    let statusResponse = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      statusResponse = await fetchImpl(unifiedBase + '/v1/providers', {
        method: 'GET', headers: { Accept: 'application/json' }, signal,
        cache: 'no-store', credentials: 'omit'
      });
      if (statusResponse.status !== 503 || attempt === 1) break;
      // This GET only reads provider configuration, so retrying once is safe.
      await waitForGatewayRetry(statusResponse);
    }
    if (!statusResponse.ok) throw new Error('无法读取 SN 供应商状态（HTTP ' + statusResponse.status + '）');
    const status = await statusResponse.json().catch(() => null);
    if (status?.providers?.director_llm?.enabled !== true) {
      return { configured: false, reason: 'AI导演供应商尚未启用或未配置，已跳过照片上传' };
    }
  }
  const accessToken = useUnifiedGateway ? '' : String(await getAccessToken()).trim();
  if (!useUnifiedGateway && !accessToken) throw new Error('CloudBase 登录态无效，无法请求云端导演服务');
  const selected = Array.from(files || []).slice(0, 10);
  if (selected.length < 5 || selected.length > 10) throw new Error('请提供 5–10 张照片');
  const media = [];
  for (const file of selected) media.push(await imageFrame(file));
  const briefText = String(brief).slice(0, 1500);
  const requestBody = JSON.stringify({
    brief: {
      shop: briefText.slice(0, 80),
      industry: String(industry).slice(0, 40),
      selling: briefText.slice(0, 500),
      requirements: briefText
    },
    shop: String(brief).slice(0, 80),
    industry: String(industry).slice(0, 40),
    selling: String(brief).slice(0, 500),
    requirements: String(brief).slice(0, 1500),
    duration: [30, 45, 60].includes(Number(duration)) ? Number(duration) : 30,
    creativeDirection: [
      buildCommercialDirectorBrief({ industry, duration, ratio, brief, referenceNotes }),
      buildMerchantProductionContract({ industry, duration, ratio, assetCount: selected.length, visualAnalysis, referenceNotes })
    ].join('\\n\\n'),
    media,
    assets: selected.map((file, assetIndex) => ({
      asset_index: assetIndex,
      name: String(file.name || '商家素材').slice(0, 80),
      media_type: isDirectorImageFile(file) ? 'image' : 'video',
      size: Number(file.size) || 0
    })),
    visual_analysis: Array.isArray(visualAnalysis) ? visualAnalysis : [],
    ratio,
    referenceNotes
  });
  let response = null;
  let payload = null;
  let lastError = null;
  for (const endpoint of endpoints) {
    try {
      // CloudBase's HTTP gateway can briefly return 503 while an instance
      // is waking or being rotated. Retry that gateway-level response once;
      // the director function maps provider failures to 502, so this does not
      // repeat a model request that has already reached TokenHub.
      for (let attempt = 0; attempt < 2; attempt++) {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {})
          },
          body: requestBody,
          signal,
          cache: 'no-store',
          credentials: 'omit'
        });
        payload = await response.json().catch(() => null);
        if (response.status !== 503 || attempt === 1) break;
        // Retry only the gateway's explicit 503 response, never ambiguous network
        // failures or provider 502s that may have followed a billable model request.
        await waitForGatewayRetry(response);
      }
      if (response.status === 404) continue;
      break;
    } catch (error) {
      lastError = error;
      response = null;
    }
  }
  if (!response) throw lastError || new Error('云端导演接口暂时无法连接');
  if (!response.ok || !payload?.success || !Array.isArray(payload.storyboard || payload.shots)) {
    throw new Error(payload?.message || payload?.error || ('云端导演请求失败（HTTP ' + response.status + '）'));
  }
  return {
    configured: true,
    script: String(payload.script || ''),
    model: String(payload.model || ''),
    storyboard: Array.isArray(payload.storyboard) ? payload.storyboard : payload.shots.map(shot => ({
      asset_index: shot.assetIndex,
      role: shot.role,
      caption: shot.caption,
      narration: shot.narration,
      shot_size: shot.shot_size,
      story_beat: shot.story_beat,
      motion: shot.motion,
      focus_x: shot.focus_x,
      focus_y: shot.focus_y,
      duration_seconds: shot.seconds,
      tip: shot.visual
    }))
  };
}

export function applyMerchantDirectorPlan({
  result,
  fallbackShotPlan,
  assetCount,
  visualAnalysis = []
} = {}) {
  const fallbackAssignments = Array.from(
    { length: assetCount || 0 },
    (_, index) => ({ fileIndex: index, shotIndex: index })
  );
  // Keep vision useful even when the cloud director is not configured: local
  // shot roles, focus points and camera moves can still be grounded in assets.
  const count = Math.max(0, Math.floor(Number(assetCount) || 0));
  const applied = applyDirectorStoryboard({
    storyboard: result?.configured ? result.storyboard : null,
    fallbackShotPlan,
    fallbackAssignments,
    visualAnalysis,
    assetCount: count
  });
  // Never let a malformed assignment map reach the caller, where it could
  // reorder selectedFiles with duplicate/out-of-range indexes and lose media.
  const isPermutation = (key) => {
    const values = Array.isArray(applied.orderedAssignments)
      ? applied.orderedAssignments.map(item => Number(item?.[key])) : [];
    return values.length === count &&
      values.every(value => Number.isInteger(value) && value >= 0 && value < count) &&
      new Set(values).size === count;
  };
  let safeApplied = applied;
  if (!isPermutation('fileIndex') || !isPermutation('shotIndex')) {
    // Discard the unsafe remote mapping and rebuild from the local plan plus
    // per-asset visual analysis. The original uploaded files remain untouched.
    safeApplied = applyDirectorStoryboard({
      storyboard: null,
      fallbackShotPlan,
      fallbackAssignments: Array.from({ length: count }, (_, index) => ({ fileIndex: index, shotIndex: index })),
      visualAnalysis,
      assetCount: count
    });
  }
  const qualityReport = auditMerchantDirectorPlan({
    shotPlan: safeApplied.shotPlan,
    orderedAssignments: safeApplied.orderedAssignments,
    assetCount: count,
    targetSeconds: result?.duration || result?.target_seconds || 0
  });
  return { ...safeApplied, qualityReport };
}
