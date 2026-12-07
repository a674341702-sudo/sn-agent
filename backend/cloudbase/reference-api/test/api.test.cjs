const test = require('node:test');
const assert = require('node:assert/strict');
const { main } = require('../index.js');

function bodyOf(response) {
  return JSON.parse(response.body);
}

function makeTaskRef(uid, taskId, secret) {
  const crypto = require('node:crypto');
  const payload = Buffer.from(JSON.stringify({ uid, taskId, exp: Date.now() + 60_000 })).toString('base64url');
  const key = crypto.createHash('sha256').update('sn-video-task-v1:' + secret).digest();
  const signature = crypto.createHmac('sha256', key).update(payload).digest('base64url');
  return payload + '.' + signature;
}

test('GET /health returns explicit parser-not-configured status', async () => {
  const response = await main({ httpMethod: 'GET', path: '/health' });
  assert.equal(response.statusCode, 200);
  assert.equal(bodyOf(response).parser, 'not_configured');
});

test('valid Douyin URL is validated but never fetched', async () => {
  const response = await main({
    httpMethod: 'POST',
    path: '/reference/inspect',
    body: { url: 'https://v.douyin.com/example/' }
  });
  assert.equal(response.statusCode, 501);
  assert.equal(bodyOf(response).code, 'PARSER_NOT_CONFIGURED');
  assert.equal(bodyOf(response).platform, 'douyin');
});

test('valid Xiaohongshu URL is recognized', async () => {
  const response = await main({
    httpMethod: 'POST',
    path: '/reference/inspect',
    body: { url: 'https://www.xiaohongshu.com/explore/example' }
  });
  assert.equal(response.statusCode, 501);
  assert.equal(bodyOf(response).platform, 'xiaohongshu');
});

test('untrusted host is rejected', async () => {
  const response = await main({
    httpMethod: 'POST',
    path: '/reference/inspect',
    body: { url: 'https://example.com/' }
  });
  assert.equal(response.statusCode, 400);
  assert.equal(bodyOf(response).code, 'INVALID_URL');
});

test('credentials and non-standard ports are rejected', async () => {
  for (const url of [
    'https://user:pass@douyin.com/video/1',
    'https://douyin.com:8443/video/1'
  ]) {
    const response = await main({
      httpMethod: 'POST',
      path: '/reference/inspect',
      body: { url }
    });
    assert.equal(response.statusCode, 400);
  }
});

test('malformed JSON is rejected', async () => {
  const response = await main({
    httpMethod: 'POST',
    path: '/reference/inspect',
    body: '{broken'
  });
  assert.equal(response.statusCode, 400);
  assert.equal(bodyOf(response).code, 'INVALID_JSON');
});

test('CORS only reflects an explicitly configured origin', async () => {
  process.env.CORS_ALLOWED_ORIGINS = 'https://a674341702-sudo.github.io';
  const allowed = await main({
    httpMethod: 'GET',
    path: '/health',
    headers: { Origin: 'https://a674341702-sudo.github.io' }
  });
  const denied = await main({
    httpMethod: 'GET',
    path: '/health',
    headers: { origin: 'https://attacker.example' }
  });
  assert.equal(allowed.headers['access-control-allow-origin'], 'https://a674341702-sudo.github.io');
  assert.equal(denied.headers['access-control-allow-origin'], undefined);
});

test('unknown routes return 404', async () => {
  const response = await main({ httpMethod: 'POST', path: '/unknown', body: {} });
  assert.equal(response.statusCode, 404);
});

test('API Gateway v2 request shape and query-string paths are normalized', async () => {
  const response = await main({
    requestContext: {
      http: { method: 'GET', path: '/api/health' }
    }
  });
  assert.equal(response.statusCode, 200);
  assert.equal(bodyOf(response).service, 'xiaozhi-reference-api');
});

test('base64 encoded JSON request bodies are supported', async () => {
  const body = Buffer.from(JSON.stringify({
    url: 'https://v.douyin.com/example/'
  })).toString('base64');
  const response = await main({
    httpMethod: 'POST',
    path: '/api/reference/inspect?source=share',
    isBase64Encoded: true,
    body
  });
  assert.equal(response.statusCode, 501);
  assert.equal(bodyOf(response).platform, 'douyin');
});

test('oversized request bodies are rejected', async () => {
  const response = await main({
    httpMethod: 'POST',
    path: '/reference/inspect',
    body: JSON.stringify({ url: 'https://douyin.com/', extra: 'x'.repeat(17 * 1024) })
  });
  assert.equal(response.statusCode, 413);
  assert.equal(bodyOf(response).code, 'BODY_TOO_LARGE');
});

test('unknown subdomains that merely end in a platform domain are rejected', async () => {
  for (const url of [
    'https://attacker.douyin.com/video/1',
    'https://fake.xiaohongshu.com/explore/1',
    'https://douyin.com.attacker.example/video/1'
  ]) {
    const response = await main({
      httpMethod: 'POST',
      path: '/reference/inspect',
      body: { url }
    });
    assert.equal(response.statusCode, 400, url);
    assert.equal(bodyOf(response).code, 'INVALID_URL', url);
  }
});

test('CORS preflight returns configured origin headers', async () => {
  process.env.CORS_ALLOWED_ORIGINS = 'https://a674341702-sudo.github.io';
  const response = await main({
    httpMethod: 'OPTIONS',
    path: '/reference/inspect',
    headers: { origin: 'https://a674341702-sudo.github.io' }
  });
  assert.equal(response.statusCode, 204);
  assert.equal(response.headers['access-control-allow-origin'], 'https://a674341702-sudo.github.io');
  assert.equal(response.headers['access-control-allow-methods'], 'GET,POST,OPTIONS');
  assert.match(response.headers['access-control-allow-headers'], /authorization/i);
});


test('POST /video/generate submits an async task through the isolated adapter', async () => {
  const previousKey = process.env.DASHSCOPE_API_KEY;
  const previousEndpoint = process.env.DASHSCOPE_VIDEO_ENDPOINT;
  const previousFetch = global.fetch;
  process.env.DASHSCOPE_API_KEY = 'test-key-never-real';
  process.env.DASHSCOPE_VIDEO_ENDPOINT = 'https://ws-example.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis';
  global.fetch = async (url, options) => {
    if (String(url).includes('/auth/v1/user/me')) return { ok: true, status: 200, json: async () => ({ sub: 'test-video-user' }) };
    assert.equal(url, process.env.DASHSCOPE_VIDEO_ENDPOINT);
    assert.equal(options.headers['X-DashScope-Async'], 'enable');
    return { ok: true, status: 200, json: async () => ({ output: { task_id: 'route_task_1', task_status: 'PENDING' } }) };
  };
  try {
    const response = await main({
      httpMethod: 'POST',
      path: '/video/generate',
      headers: { authorization: 'Bearer test-user-token' },
      body: {
        image_url: 'https://cdn.example.com/shop.jpg',
        prompt: '门店宣传镜头缓慢推进，主体保持稳定'
      }
    });
    assert.equal(response.statusCode, 202);
    assert.equal(bodyOf(response).task_id, 'route_task_1');
    assert.equal(typeof bodyOf(response).task_ref, 'string');
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.DASHSCOPE_API_KEY;
    else process.env.DASHSCOPE_API_KEY = previousKey;
    if (previousEndpoint === undefined) delete process.env.DASHSCOPE_VIDEO_ENDPOINT;
    else process.env.DASHSCOPE_VIDEO_ENDPOINT = previousEndpoint;
  }
});

test('GET /video/status queries task state without starting another generation', async () => {
  const previousKey = process.env.DASHSCOPE_API_KEY;
  const previousEndpoint = process.env.DASHSCOPE_VIDEO_ENDPOINT;
  const previousFetch = global.fetch;
  process.env.DASHSCOPE_API_KEY = 'test-key-never-real';
  process.env.DASHSCOPE_VIDEO_ENDPOINT = 'https://ws-example.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis';
  global.fetch = async (url, options) => {
    if (String(url).includes('/auth/v1/user/me')) return { ok: true, status: 200, json: async () => ({ sub: 'test-video-user' }) };
    assert.equal(url, 'https://ws-example.cn-beijing.maas.aliyuncs.com/api/v1/tasks/route_task_1');
    assert.equal(options.method, 'GET');
    return { ok: true, status: 200, json: async () => ({ output: { task_status: 'RUNNING' } }) };
  };
  try {
    const response = await main({
      httpMethod: 'GET',
      path: '/video/status',
      headers: { authorization: 'Bearer test-user-token' },
      queryStringParameters: { task_ref: makeTaskRef('test-video-user', 'route_task_1', 'test-key-never-real') }
    });
    assert.equal(response.statusCode, 200);
    assert.equal(bodyOf(response).task_status, 'RUNNING');
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.DASHSCOPE_API_KEY;
    else process.env.DASHSCOPE_API_KEY = previousKey;
    if (previousEndpoint === undefined) delete process.env.DASHSCOPE_VIDEO_ENDPOINT;
    else process.env.DASHSCOPE_VIDEO_ENDPOINT = previousEndpoint;
  }
});


test('video generation rejects unauthenticated requests before provider submission', async () => {
  const previousKey = process.env.DASHSCOPE_API_KEY;
  const previousEndpoint = process.env.DASHSCOPE_VIDEO_ENDPOINT;
  const previousFetch = global.fetch;
  process.env.DASHSCOPE_API_KEY = 'test-key-never-real';
  process.env.DASHSCOPE_VIDEO_ENDPOINT = 'https://ws-example.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis';
  let providerCalled = false;
  global.fetch = async () => { providerCalled = true; throw new Error('should not be called'); };
  try {
    const response = await main({
      httpMethod: 'POST',
      path: '/video/generate',
      body: { image_url: 'https://cdn.example.com/shop.jpg', prompt: '门店宣传镜头缓慢推进，主体保持稳定' }
    });
    assert.equal(response.statusCode, 401);
    assert.equal(bodyOf(response).code, 'UNAUTHORIZED');
    assert.equal(providerCalled, false);
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.DASHSCOPE_API_KEY;
    else process.env.DASHSCOPE_API_KEY = previousKey;
    if (previousEndpoint === undefined) delete process.env.DASHSCOPE_VIDEO_ENDPOINT;
    else process.env.DASHSCOPE_VIDEO_ENDPOINT = previousEndpoint;
  }
});

test('GET /video/status requires an owner-bound task reference', async () => {
  const response = await main({ httpMethod: 'GET', path: '/video/status' });
  assert.equal(response.statusCode, 400);
  assert.equal(bodyOf(response).code, 'MISSING_TASK_REF');
});

test('GET /video/status denies another authenticated user task reference', async () => {
  const previousKey = process.env.DASHSCOPE_API_KEY;
  const previousEndpoint = process.env.DASHSCOPE_VIDEO_ENDPOINT;
  const previousFetch = global.fetch;
  process.env.DASHSCOPE_API_KEY = 'test-key-never-real';
  process.env.DASHSCOPE_VIDEO_ENDPOINT = 'https://ws-example.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis';
  let providerCalled = false;
  global.fetch = async (url) => {
    if (String(url).includes('/auth/v1/user/me')) return { ok: true, status: 200, json: async () => ({ sub: 'different-user' }) };
    providerCalled = true;
    throw new Error('provider must not be called for a foreign task');
  };
  try {
    const taskRef = makeTaskRef('original-owner', 'route_task_1', 'test-key-never-real');
    const response = await main({
      httpMethod: 'GET',
      path: '/video/status',
      headers: { authorization: 'Bearer test-user-token' },
      queryStringParameters: { task_ref: taskRef }
    });
    assert.equal(response.statusCode, 403);
    assert.equal(bodyOf(response).code, 'TASK_ACCESS_DENIED');
    assert.equal(providerCalled, false);
  } finally {
    global.fetch = previousFetch;
    if (previousKey === undefined) delete process.env.DASHSCOPE_API_KEY;
    else process.env.DASHSCOPE_API_KEY = previousKey;
    if (previousEndpoint === undefined) delete process.env.DASHSCOPE_VIDEO_ENDPOINT;
    else process.env.DASHSCOPE_VIDEO_ENDPOINT = previousEndpoint;
  }
});

test('POST / auth-anonymous proxies credentials without exposing device headers to browser CORS', async () => {
  const previousFetch = global.fetch;
  const previousOrigins = process.env.CORS_ALLOWED_ORIGINS;
  process.env.CORS_ALLOWED_ORIGINS = 'https://a674341702-sudo.github.io';
  let upstreamRequest;
  global.fetch = async (url, options) => {
    upstreamRequest = { url, options };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        access_token: 'isolated-access-token',
        refresh_token: 'isolated-refresh-token',
        expires_in: 3600,
        sub: 'merchant-device-user'
      })
    };
  };
  try {
    const response = await main({
      httpMethod: 'POST',
      path: '/',
      headers: { origin: 'https://a674341702-sudo.github.io' },
      body: {
        action: 'auth-anonymous',
        deviceId: '0123456789abcdef0123456789abcdef'
      }
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['access-control-allow-origin'], 'https://a674341702-sudo.github.io');
    assert.equal(bodyOf(response).access_token, 'isolated-access-token');
    assert.equal(bodyOf(response).refresh_token, 'isolated-refresh-token');
    assert.equal(bodyOf(response).sub, undefined);
    assert.equal(upstreamRequest.options.headers['x-device-id'], '0123456789abcdef0123456789abcdef');
  } finally {
    global.fetch = previousFetch;
    if (previousOrigins === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
    else process.env.CORS_ALLOWED_ORIGINS = previousOrigins;
  }
});

test('anonymous auth proxy rejects unapproved origins and malformed device ids', async () => {
  const previousOrigins = process.env.CORS_ALLOWED_ORIGINS;
  process.env.CORS_ALLOWED_ORIGINS = 'https://a674341702-sudo.github.io';
  try {
    const denied = await main({
      httpMethod: 'POST', path: '/',
      headers: { origin: 'https://attacker.example' },
      body: { action: 'auth-anonymous', deviceId: '0123456789abcdef0123456789abcdef' }
    });
    assert.equal(denied.statusCode, 403);
    const invalid = await main({
      httpMethod: 'POST', path: '/',
      headers: { origin: 'https://a674341702-sudo.github.io' },
      body: { action: 'auth-anonymous', deviceId: 'bad' }
    });
    assert.equal(invalid.statusCode, 400);
    assert.equal(bodyOf(invalid).code, 'INVALID_DEVICE_ID');
  } finally {
    if (previousOrigins === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
    else process.env.CORS_ALLOWED_ORIGINS = previousOrigins;
  }
});

test('anonymous auth proxy accepts a query-based simple POST', async () => {
  const previousFetch = global.fetch;
  const previousOrigins = process.env.CORS_ALLOWED_ORIGINS;
  process.env.CORS_ALLOWED_ORIGINS = 'https://a674341702-sudo.github.io';
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ access_token: 'query-access', refresh_token: 'query-refresh' })
  });
  try {
    const response = await main({
      httpMethod: 'POST',
      path: '/?action=auth-anonymous&device_id=0123456789abcdef0123456789abcdef',
      headers: { origin: 'https://a674341702-sudo.github.io' },
      body: ''
    });
    assert.equal(response.statusCode, 200);
    assert.equal(bodyOf(response).access_token, 'query-access');
  } finally {
    global.fetch = previousFetch;
    if (previousOrigins === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
    else process.env.CORS_ALLOWED_ORIGINS = previousOrigins;
  }
});

test('anonymous auth proxy accepts a path-based simple POST', async () => {
  const previousFetch = global.fetch;
  const previousOrigins = process.env.CORS_ALLOWED_ORIGINS;
  process.env.CORS_ALLOWED_ORIGINS = 'https://a674341702-sudo.github.io';
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ access_token: 'path-access', refresh_token: 'path-refresh' })
  });
  try {
    const response = await main({
      httpMethod: 'POST',
      path: '/auth-anonymous/0123456789abcdef0123456789abcdef',
      headers: { origin: 'https://a674341702-sudo.github.io' },
      body: ''
    });
    assert.equal(response.statusCode, 200);
    assert.equal(bodyOf(response).access_token, 'path-access');
  } finally {
    global.fetch = previousFetch;
    if (previousOrigins === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
    else process.env.CORS_ALLOWED_ORIGINS = previousOrigins;
  }
});
