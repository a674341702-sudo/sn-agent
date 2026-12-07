const DEFAULT_CLOUDBASE_ENV_ID = 'soft-octopus-d2gtilapfb63a731c';
const DEFAULT_PG_BUCKET = 'sn-media';
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
let appCache = null;
let authReady = false;
let ownerId = '';

function getExtension(file) {
  const type = String(file?.type || '').toLowerCase();
  return type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
}

function assertImageFile(file) {
  if (!file || typeof file !== 'object' || typeof file.size !== 'number') {
    throw new Error('请选择有效的图片文件');
  }
  if (!ALLOWED_IMAGE_TYPES.has(String(file.type || '').toLowerCase())) {
    throw new Error('云端图生视频目前只接受 JPG、PNG 或 WebP 图片');
  }
  if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
    throw new Error('单张图片大小必须在 1 字节到 20 MB 之间');
  }
}

async function getCloudBaseApp({ sdk, envId = DEFAULT_CLOUDBASE_ENV_ID } = {}) {
  if (appCache && appCache.envId === envId && (!sdk || appCache.sdk === sdk)) {
    return appCache.app;
  }
  let client = sdk;
  if (!client) {
    const loaded = await import('@cloudbase/js-sdk');
    client = loaded.default || loaded;
  }
  if (!client || typeof client.init !== 'function') {
    throw new Error('CloudBase Web SDK 未能正常加载');
  }
  // PG-mode SDK requests require the browser-safe Publishable Key as the
  // application credential. The user's anonymous JWT remains the identity
  // used by RLS; the Publishable Key does not replace that per-device session.
  const publishableKey = String(
    globalThis.window?.XIAOZHI_CONFIG?.cloudBasePublishableKey || ''
  ).trim();
  if (!publishableKey) {
    throw new Error('CloudBase Publishable Key 未注入前端配置；请检查 GitHub Pages 部署密钥 CLOUDBASE_PUBLISHABLE_KEY');
  }
  const app = client.init({
    env: envId,
    region: 'ap-shanghai',
    accessKey: publishableKey,
    auth: { detectSessionInUrl: true }
  });
  appCache = { envId, sdk: client, app };
  authReady = false;
  ownerId = '';
  return app;
}


async function diagnoseAnonymousAuth(envId) {
  const endpoint = `https://${envId}.api.tcloudbasegateway.com/auth/v1/signin/anonymously`;
  try {
    const key = 'sn-cloudbase-device-id-v1';
    let deviceId = '';
    try { deviceId = globalThis.localStorage?.getItem(key) || ''; } catch {}
    if (!deviceId) {
      const bytes = new Uint8Array(16);
      globalThis.crypto.getRandomValues(bytes);
      deviceId = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
      try { globalThis.localStorage?.setItem(key, deviceId); } catch {}
    }
    const response = await fetch(endpoint, {
      method: 'POST',
      mode: 'cors',
      headers: {
        'content-type': 'application/json',
        'accept': 'application/json',
        'x-device-id': deviceId
      },
      body: '{}'
    });
    const raw = await response.text();
    let payload = null;
    try { payload = JSON.parse(raw); } catch {}
    if (response.ok && payload?.access_token) {
      return '；直连接口诊断：HTTP ' + response.status + '，已收到匿名令牌（令牌未展示）';
    }
    const detail = String(payload?.error_description || payload?.message || raw || '空响应').slice(0, 180);
    return '；直连接口诊断：HTTP ' + response.status + '，' + detail;
  } catch (error) {
    return '；直连接口诊断：浏览器无法读取认证接口响应（' + String(error?.message || error).slice(0, 140) + '），可能是来源校验或网络拦截';
  }
}

async function ensureAnonymousSession(app) {
  // CloudBase JS SDK v3 exposes auth as an object. A user object alone is
  // not proof of a gateway credential: PG Storage requires a real session
  // carrying access_token.
  const auth = app.auth;
  if (!auth || typeof auth.getSession !== 'function' || typeof auth.signInAnonymously !== 'function') {
    throw new Error('CloudBase 身份认证模块不可用');
  }
  if (authReady && ownerId) return { uid: ownerId };

  // A first-time visitor may have no stored credentials yet. In that
  // state some SDK builds reject getSession() with "credentials not found"
  // instead of returning { data: { session: null } }. Treat that as
  // unauthenticated and attempt anonymous sign-in; do not abort the upload.
  let current = null;
  let initialSessionError = null;
  try {
    current = await auth.getSession();
  } catch (error) {
    initialSessionError = error?.message || String(error);
  }
  if (current?.error) {
    initialSessionError = current.error.message || '未知认证错误';
    current = null;
  }

  let session = current?.data?.session || null;
  let signedUser = null;
  if (!session?.access_token) {
    if (typeof auth.setSession === 'function') {
      const storageKey = 'sn-cloudbase-device-id-v1';
      let deviceId = '';
      try { deviceId = globalThis.localStorage?.getItem(storageKey) || ''; } catch {}
      if (!/^[a-f0-9]{32,128}$/i.test(deviceId)) {
        const bytes = new Uint8Array(16);
        globalThis.crypto.getRandomValues(bytes);
        deviceId = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
        try { globalThis.localStorage?.setItem(storageKey, deviceId); } catch {}
      }
      const proxyUrl = 'https://soft-octopus-d2gtilapfb63a731c-1544214278.ap-shanghai.app.tcloudbase.com/auth-anonymous/' + encodeURIComponent(deviceId);
      let payload;
      try {
        const response = await fetch(proxyUrl, {
          method: 'POST',
          mode: 'cors'
        });
        payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.access_token || !payload.refresh_token) {
          throw new Error(payload.message || payload.code || ('HTTP ' + response.status));
        }
      } catch (proxyError) {
        // The CloudBase proxy may be temporarily unavailable (for example HTTP 503).
        // Fall back once to CloudBase's official anonymous sign-in endpoint.
        // Never log or expose either token.
        try {
          const directEndpoint = 'https://' + DEFAULT_CLOUDBASE_ENV_ID + '.api.tcloudbasegateway.com/auth/v1/signin/anonymously';
          const directResponse = await fetch(directEndpoint, {
            method: 'POST',
            mode: 'cors',
            headers: {
              'content-type': 'application/json',
              'accept': 'application/json',
              'x-device-id': deviceId
            },
            body: '{}'
          });
          const directPayload = await directResponse.json().catch(() => ({}));
          if (!directResponse.ok || !directPayload.access_token || !directPayload.refresh_token) {
            throw new Error(directPayload.error_description || directPayload.message || ('HTTP ' + directResponse.status));
          }
          payload = directPayload;
        } catch (directError) {
          const diagnosis = await diagnoseAnonymousAuth(DEFAULT_CLOUDBASE_ENV_ID);
          throw new Error(
            'CloudBase 匿名登录代理失败：' + (proxyError?.message || String(proxyError)) +
            '；直连接口备用登录失败：' + (directError?.message || String(directError)) + diagnosis
          );
        }
      }
      let restored;
      try {
        restored = await auth.setSession({
          access_token: payload.access_token,
          refresh_token: payload.refresh_token
        });
      } catch (error) {
        throw new Error('CloudBase 匿名会话写入请求失败：' + (error?.message || String(error)));
      }
      if (restored?.error) {
        throw new Error('CloudBase 匿名会话写入失败：' + (restored.error.message || '未知认证错误'));
      }
      session = restored?.data?.session || null;
      signedUser = restored?.data?.user || null;

      // setSession returning without an error is not enough: confirm that the
      // SDK actually persisted a usable session before attempting Storage.
      let persisted;
      try {
        persisted = await auth.getSession();
      } catch (error) {
        throw new Error('CloudBase 匿名会话写入后读取验证失败：' + (error?.message || String(error)));
      }
      if (persisted?.error) {
        throw new Error('CloudBase 匿名会话读取验证失败：' + (persisted.error.message || '未知认证错误'));
      }
      const persistedSession = persisted?.data?.session || null;
      if (!persistedSession?.access_token) {
        throw new Error('CloudBase 匿名会话未能持久化：写入后读取不到 access_token');
      }
      session = persistedSession;
      signedUser = persisted?.data?.user || signedUser;
    } else {
      let signed;
      try {
        signed = await auth.signInAnonymously();
      } catch (error) {
        const detail = error?.message || String(error);
        const diagnosis = await diagnoseAnonymousAuth(DEFAULT_CLOUDBASE_ENV_ID);
        throw new Error(detail.includes('not enabled') || detail.includes('未开启')
          ? 'CloudBase 尚未开启匿名登录，请先在控制台启用' + diagnosis
          : 'CloudBase 匿名登录失败：' + detail +
            (initialSessionError ? '（初始会话检查提示：' + initialSessionError + '）' : '') + diagnosis);
      }
      if (signed?.error) {
        const detail = signed.error.message || '匿名登录失败';
        const diagnosis = await diagnoseAnonymousAuth(DEFAULT_CLOUDBASE_ENV_ID);
        throw new Error(detail.includes('not enabled') || detail.includes('未开启')
          ? 'CloudBase 尚未开启匿名登录，请先在控制台启用' + diagnosis
          : 'CloudBase 匿名登录失败：' + detail + diagnosis);
      }
      signedUser = signed?.data?.user || signed?.user || null;
      session = signed?.data?.session || null;
      if (!session?.access_token) {
        let refreshed;
        try { refreshed = await auth.getSession(); }
        catch (error) { throw new Error('匿名登录后读取 CloudBase 会话失败：' + (error?.message || String(error))); }
        if (refreshed?.error) throw new Error('匿名登录后读取 CloudBase 会话失败：' + (refreshed.error.message || '未知认证错误'));
        session = refreshed?.data?.session || null;
      }
    }
  }

  // Do not proceed to Storage with a uid-only / unauthenticated state.
  if (!session?.access_token) {
    throw new Error('CloudBase 匿名登录后仍未取得 access_token；已尝试重新读取会话，请检查匿名登录配置');
  }
  const uid = String(session.user?.id || session.user?.uid || signedUser?.id || signedUser?.uid || '').trim();
  if (!uid) throw new Error('CloudBase 登录会话缺少用户标识');
  authReady = true;
  ownerId = uid;
  return { uid };
}

export async function getCloudBaseAccessToken({ sdk, envId = DEFAULT_CLOUDBASE_ENV_ID } = {}) {
  const app = await getCloudBaseApp({ sdk, envId });
  await ensureAnonymousSession(app);
  const result = await app.auth.getSession();
  if (result?.error) throw new Error(result.error.message || '读取 CloudBase 登录令牌失败');
  const token = String(result?.data?.session?.access_token || '').trim();
  if (!token) throw new Error('CloudBase 登录会话中没有 access_token');
  return token;
}

function createObjectName(uid, file, now, randomId) {
  return uid + '/' + now() + '-' + randomId() + '.' + getExtension(file);
}

async function uploadClassic(app, objectName, file) {
  const cloudPath = 'sn-media/' + objectName;
  const uploaded = await app.uploadFile({ cloudPath, filePath: file });
  const fileID = uploaded?.fileID || uploaded?.fileId;
  if (typeof fileID !== 'string' || !fileID.startsWith('cloud://')) {
    throw new Error('CloudBase 图片上传未返回有效文件 ID');
  }
  const links = await app.getTempFileURL({ fileList: [fileID], maxAge: 3600 });
  const item = links?.fileList?.[0];
  const imageUrl = item?.tempFileURL || item?.tempFileUrl || '';
  if (item?.status && item.status !== 0) {
    throw new Error(item.errMsg || '获取 CloudBase 图片访问链接失败');
  }
  return { fileID, cloudPath, imageUrl };
}

async function uploadPostgres(app, objectName, file, bucketName) {
  if (!app.storage || typeof app.storage.from !== 'function') {
    throw new Error('当前 CloudBase SDK 不支持 PG 云存储接口');
  }
  const bucket = app.storage.from(bucketName);
  const uploaded = await bucket.upload(objectName, file, {
    contentType: file.type,
    upsert: false
  });
  if (uploaded?.error) throw new Error(uploaded.error.message || 'CloudBase PG 存储上传失败');
  const signed = await bucket.createSignedUrl(objectName, 3600);
  if (signed?.error) throw new Error(signed.error.message || 'CloudBase PG 存储签名链接获取失败');
  const imageUrl = signed?.data?.fullSignedURL || signed?.data?.signedUrl || '';
  return {
    fileID: bucketName + '/' + objectName,
    cloudPath: objectName,
    imageUrl
  };
}

export async function uploadImageToCloudBase(file, {
  sdk,
  envId = DEFAULT_CLOUDBASE_ENV_ID,
  mode = 'pg',
  bucketName = DEFAULT_PG_BUCKET,
  now = Date.now,
  randomId = () => {
    const bytes = new Uint8Array(8);
    globalThis.crypto.getRandomValues(bytes);
    return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
  }
} = {}) {
  assertImageFile(file);
  if (!['pg', 'classic'].includes(mode)) {
    throw new Error('CloudBase 存储模式必须明确设置为 pg 或 classic');
  }
  if (mode === 'pg' && !/^[a-z0-9_-]{1,100}$/i.test(bucketName)) {
    throw new Error('CloudBase PG 存储桶名称不正确');
  }
  const app = await getCloudBaseApp({ sdk, envId });
  const { uid } = await ensureAnonymousSession(app);
  const objectName = createObjectName(uid, file, now, randomId);
  const uploaded = mode === 'pg'
    ? await uploadPostgres(app, objectName, file, bucketName)
    : await uploadClassic(app, objectName, file);
  let parsed;
  try { parsed = new URL(uploaded.imageUrl); } catch { throw new Error('CloudBase 未返回有效的图片 HTTPS 链接'); }
  if (parsed.protocol !== 'https:') throw new Error('CloudBase 图片链接必须使用 HTTPS');
  return { ...uploaded, imageUrl: parsed.toString(), ownerId: uid, mode };
}

export function resetCloudBaseStorageClientForTests() {
  appCache = null;
  authReady = false;
  ownerId = '';
}

export const cloudBaseStorageConfig = Object.freeze({
  envId: DEFAULT_CLOUDBASE_ENV_ID,
  defaultMode: 'pg',
  defaultBucket: DEFAULT_PG_BUCKET,
  maxImageBytes: MAX_IMAGE_BYTES,
  acceptedImageTypes: [...ALLOWED_IMAGE_TYPES]
});
