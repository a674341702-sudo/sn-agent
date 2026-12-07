/**
 * 小智视频 · CloudBase HTTP 云函数接口骨架
 *
 * 安全边界：当前仅提供健康检查、请求校验和统一响应格式。
 * 未配置合规平台 Provider 前，不抓取/下载抖音或小红书内容。
 * Node.js 20+；CloudBase HTTP 触发器可将 main(event) 作为入口。
 */

const ALLOWED_HOSTS = new Set([
  'douyin.com',
  'iesdouyin.com',
  'v.douyin.com',
  'xiaohongshu.com',
  'xhslink.com',
  'xhslink.cn'
]);

const MAX_URL_LENGTH = 2048;
const MAX_BODY_BYTES = 16 * 1024;
const { createHappyHorseTask, getHappyHorseTask } = require('./happyhorse');

function getAllowedOrigins() {
  return [...new Set([
    'https://a674341702-sudo.github.io',
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    ...(process.env.CORS_ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean)
  ])];
}

function json(statusCode, payload, origin = '') {
  const allowedOrigin = getAllowedOrigins();
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'vary': 'Origin'
  };
  if (origin && allowedOrigin.includes(origin)) {
    headers['access-control-allow-origin'] = origin;
    headers['access-control-allow-methods'] = 'GET,POST,OPTIONS';
    headers['access-control-allow-headers'] = 'authorization, content-type, x-requested-with';
  }
  return { statusCode, headers, body: JSON.stringify(payload) };
}

function headerValue(headers, name) {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers || {})) {
    if (key.toLowerCase() === target && typeof value === 'string') return value;
  }
  return '';
}

function requestMethod(event) {
  const context = event.requestContext || {};
  const http = context.http || {};
  return String(event.httpMethod || event.method || http.method || context.httpMethod || 'GET').toUpperCase();
}

function requestPath(event) {
  const context = event.requestContext || {};
  const http = context.http || {};
  const raw = event.path || event.rawPath || http.path || context.path || '/';
  return (String(raw).split('?')[0].replace(/\/+$/, '') || '/');
}

function parseBody(event) {
  if (event && typeof event.body === 'string') {
    const raw = event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body;
    if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
      const error = new Error('请求内容过大');
      error.code = 'BODY_TOO_LARGE';
      throw error;
    }
    return JSON.parse(raw || '{}');
  }
  if (event && event.body && typeof event.body === 'object') {
    if (Buffer.byteLength(JSON.stringify(event.body), 'utf8') > MAX_BODY_BYTES) {
      const error = new Error('请求内容过大');
      error.code = 'BODY_TOO_LARGE';
      throw error;
    }
    return event.body;
  }
  return {};
}

function validateShareUrl(input) {
  if (typeof input !== 'string' || input.length > MAX_URL_LENGTH) {
    return { ok: false, reason: '链接为空或长度超出限制' };
  }
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    return { ok: false, reason: '链接格式不正确' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, reason: '仅允许 HTTP 或 HTTPS 链接' };
  }
  if (url.username || url.password || url.port) {
    return { ok: false, reason: '链接包含不允许的账号信息或端口' };
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  // Accept only known platform hosts (plus an optional leading www. above).
  // Do not trust arbitrary subdomains merely because they end in a platform domain.
  const allowed = ALLOWED_HOSTS.has(host);
  if (!allowed) return { ok: false, reason: '暂不支持该平台链接' };
  return { ok: true, platform: /xiaohongshu|xhslink/.test(host) ? 'xiaohongshu' : 'douyin' };
}

function queryValue(event, name) {
  const params = event.queryStringParameters || event.query || {};
  if (typeof params[name] === 'string') return params[name];
  const raw = event.rawQueryString || '';
  if (raw) return new URLSearchParams(raw).get(name) || '';
  const context = event.requestContext || {};
  const http = context.http || {};
  const path = event.rawPath || event.path || http.path || '';
  try { return new URL(path, 'https://cloudbase.invalid').searchParams.get(name) || ''; }
  catch { return ''; }
}

const videoGenerationWindows = new Map();

async function verifyCloudBaseUser(event) {
  const authorization = headerValue(event.headers, 'authorization');
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  const token = String(match?.[1] || '').trim();
  if (!token || token.length > 8192) return null;
  const envId = String(process.env.CLOUDBASE_ENV_ID || 'soft-octopus-d2gtilapfb63a731c').trim();
  if (!/^[a-z0-9-]{5,128}$/i.test(envId)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch('https://' + envId + '.api.tcloudbasegateway.com/auth/v1/user/me', {
      method: 'GET',
      headers: { authorization: 'Bearer ' + token, accept: 'application/json' },
      signal: controller.signal
    });
    if (!response.ok) return null;
    const profile = await response.json().catch(() => null);
    const user = profile?.data && typeof profile.data === 'object' ? profile.data : profile;
    const uid = String(user?.sub || user?.user_id || '').trim();
    return uid ? { uid } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function allowVideoGeneration(uid) {
  const now = Date.now();
  const entry = videoGenerationWindows.get(uid) || [];
  const recent = entry.filter(timestamp => now - timestamp < 60 * 60 * 1000);
  if (recent.length >= 5) return false;
  recent.push(now);
  videoGenerationWindows.set(uid, recent);
  if (videoGenerationWindows.size > 2000) {
    for (const [key, timestamps] of videoGenerationWindows) {
      if (!timestamps.some(timestamp => now - timestamp < 60 * 60 * 1000)) videoGenerationWindows.delete(key);
    }
  }
  return true;
}


function taskTokenSecret() {
  const configured = String(process.env.TASK_TOKEN_SECRET || process.env.DASHSCOPE_API_KEY || '').trim();
  if (configured.length < 16) throw new Error('TASK_TOKEN_SECRET 尚未安全配置');
  return require('node:crypto').createHash('sha256').update('sn-video-task-v1:' + configured).digest();
}

function createOwnedTaskRef(uid, taskId) {
  const payload = Buffer.from(JSON.stringify({
    uid,
    taskId,
    exp: Date.now() + 24 * 60 * 60 * 1000
  })).toString('base64url');
  const signature = require('node:crypto').createHmac('sha256', taskTokenSecret()).update(payload).digest('base64url');
  return payload + '.' + signature;
}

function verifyOwnedTaskRef(taskRef, uid) {
  if (typeof taskRef !== 'string' || taskRef.length > 2048) return null;
  const parts = taskRef.split('.');
  if (parts.length !== 2) return null;
  const crypto = require('node:crypto');
  const expected = crypto.createHmac('sha256', taskTokenSecret()).update(parts[0]).digest();
  let supplied;
  try { supplied = Buffer.from(parts[1], 'base64url'); } catch { return null; }
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')); } catch { return null; }
  if (!payload || payload.uid !== uid || typeof payload.taskId !== 'string' ||
      !/^[A-Za-z0-9_-]{1,256}$/.test(payload.taskId) ||
      !Number.isFinite(payload.exp) || payload.exp <= Date.now()) return null;
  return payload.taskId;
}

function safeProviderError(error) {
  const message = String(error?.message || '视频服务暂时不可用').slice(0, 400);
  return { success: false, code: 'VIDEO_PROVIDER_ERROR', message };
}

exports.main = async function main(event = {}) {
  const method = requestMethod(event);
  const origin = headerValue(event.headers, 'origin');

  if (method === 'OPTIONS') return json(204, {}, origin);

  const path = requestPath(event);
  if (method === 'GET' && (path.endsWith('/health') || path === '/')) {
    return json(200, {
      success: true,
      service: 'xiaozhi-reference-api',
      status: 'ready',
      parser: 'not_configured',
      happyhorse: process.env.DASHSCOPE_API_KEY && process.env.DASHSCOPE_VIDEO_ENDPOINT ? 'configured' : 'not_configured',
      message: '接口运行正常；视频生成仅在明确提交任务时调用。'
    }, origin);
  }

  if (method === 'GET' && path.endsWith('/video/status')) {
    const taskRef = queryValue(event, 'task_ref');
    if (!taskRef) return json(400, { success: false, code: 'MISSING_TASK_REF', message: '缺少任务访问凭证' }, origin);
    const identity = await verifyCloudBaseUser(event);
    if (!identity) return json(401, { success: false, code: 'UNAUTHORIZED', message: '请先登录后查询视频任务' }, origin);
    let taskId;
    try { taskId = verifyOwnedTaskRef(taskRef, identity.uid); }
    catch (_) { taskId = null; }
    if (!taskId) return json(403, { success: false, code: 'TASK_ACCESS_DENIED', message: '任务不存在、已过期或不属于当前账号' }, origin);
    try {
      const result = await getHappyHorseTask({ taskId });
      return json(200, result, origin);
    } catch (error) {
      const failure = safeProviderError(error);
      return json(error?.statusCode || 502, failure, origin);
    }
  }

  if (method !== 'POST') {
    return json(404, { success: false, code: 'NOT_FOUND', message: '接口不存在' }, origin);
  }

  let body;
  try {
    body = parseBody(event);
  } catch (error) {
    if (error && error.code === 'BODY_TOO_LARGE') {
      return json(413, { success: false, code: 'BODY_TOO_LARGE', message: '请求内容超过 16 KB 限制' }, origin);
    }
    return json(400, { success: false, code: 'INVALID_JSON', message: '请求内容不是有效 JSON' }, origin);
  }

  const pathDeviceId = path.split('/').filter(Boolean).at(-1) || '';
  const authAction = body.action || queryValue(event, 'action') || (path.endsWith('/auth-anonymous/' + pathDeviceId) ? 'auth-anonymous' : '');
  if (authAction === 'auth-anonymous') {
    const allowedOrigins = getAllowedOrigins();
    if (!origin || !allowedOrigins.includes(origin)) {
      return json(403, { success: false, code: 'ORIGIN_NOT_ALLOWED', message: '请求来源未获授权' }, origin);
    }
    const deviceId = String(body.deviceId || queryValue(event, 'device_id') || pathDeviceId || '');
    if (!/^[a-f0-9]{32,128}$/i.test(deviceId)) {
      return json(400, { success: false, code: 'INVALID_DEVICE_ID', message: '设备标识格式不正确' }, origin);
    }
    try {
      const authResponse = await fetch('https://soft-octopus-d2gtilapfb63a731c.api.tcloudbasegateway.com/auth/v1/signin/anonymously', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'accept': 'application/json', 'x-device-id': deviceId },
        body: '{}'
      });
      const authPayload = await authResponse.json().catch(() => ({}));
      if (!authResponse.ok || !authPayload.access_token || !authPayload.refresh_token) {
        return json(authResponse.status >= 400 && authResponse.status < 500 ? authResponse.status : 502, {
          success: false,
          code: 'ANONYMOUS_AUTH_FAILED',
          message: String(authPayload.error_description || authPayload.message || 'CloudBase 匿名登录服务暂不可用').slice(0, 180)
        }, origin);
      }
      return json(200, {
        success: true,
        access_token: authPayload.access_token,
        refresh_token: authPayload.refresh_token,
        expires_in: authPayload.expires_in
      }, origin);
    } catch (_) {
      return json(502, { success: false, code: 'AUTH_UPSTREAM_UNAVAILABLE', message: 'CloudBase 认证服务暂时无法连接' }, origin);
    }
  }

  if (path.endsWith('/video/generate')) {
    const identity = await verifyCloudBaseUser(event);
    if (!identity) return json(401, { success: false, code: 'UNAUTHORIZED', message: '请先登录后生成视频' }, origin);
    if (!allowVideoGeneration(identity.uid)) {
      return json(429, { success: false, code: 'RATE_LIMITED', message: '视频生成次数过多，请稍后再试' }, origin);
    }
    try {
      const result = await createHappyHorseTask({
        imageUrl: body.image_url,
        prompt: body.prompt,
        resolution: body.resolution || '480P',
        duration: body.duration === undefined ? 5 : body.duration
      });
      const taskRef = createOwnedTaskRef(identity.uid, result.task_id);
      return json(202, { ...result, task_ref: taskRef }, origin);
    } catch (error) {
      const failure = safeProviderError(error);
      return json(error?.statusCode || 400, failure, origin);
    }
  }

  if (!path.endsWith('/reference/inspect')) {
    return json(404, { success: false, code: 'NOT_FOUND', message: '接口不存在' }, origin);
  }

  const checked = validateShareUrl(body.url);
  if (!checked.ok) {
    return json(400, { success: false, code: 'INVALID_URL', message: checked.reason }, origin);
  }

  // 有意不在此处 fetch 用户提供的 URL：后续 Provider 必须实现 DNS/IP、
  // 重定向目标、超时、响应大小和平台条款校验，避免 SSRF 与越权抓取。
  return json(501, {
    success: false,
    code: 'PARSER_NOT_CONFIGURED',
    platform: checked.platform,
    message: '分享链接已通过基础校验，但解析服务尚未接入。请打开原视频观察，或上传有权分析的参考视频。',
    limitations: ['当前不自动抓取或下载平台视频', '请勿提交私密链接、账号凭据或 Cookie']
  }, origin);
};
