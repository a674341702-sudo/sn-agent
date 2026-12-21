'use strict';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const {
  atlasConfig, parseImageDataUrl, submitAtlasImageToVideo,
  describeAtlasImageToVideo, getAtlasVideoResult
} = require('../backend/cloudbase-ai/atlas-video.js');

const env = {
  SN_ATLAS_API_KEY: 'test-atlas-key',
  SN_ATLAS_VIDEO_MODEL: 'kling-v2.0',
  SN_ATLAS_VIDEO_MODELS: 'kling-v2.0,bytedance/seedance-2.0'
};
const image = 'data:image/jpeg;base64,' + Buffer.from('test-image-bytes').toString('base64');
assert.deepEqual(atlasConfig(env).models, ['kling-v2.0', 'bytedance/seedance-2.0']);
assert.equal(parseImageDataUrl(image).mime, 'image/jpeg');
assert.throws(() => parseImageDataUrl('https://example.com/a.jpg'), /Base64/);

let calls = [];
const submitted = await submitAtlasImageToVideo({
  dataUrl: image, prompt: '镜头平稳推进，保持商家门头和商品外观真实', model: 'bytedance/seedance-2.0',
  orientation: 'portrait', env,
  fetchImpl: async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/uploadMedia')) {
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.Authorization, 'Bearer test-atlas-key');
      const file = options.body.get('file');
      assert.ok(file);
      assert.equal(file.type, 'image/jpeg');
      return new Response(JSON.stringify({ url: 'https://media.atlascloud.ai/sn-source.jpg' }), { status: 200 });
    }
    if (url.endsWith('/generateVideo')) {
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'bytedance/seedance-2.0');
      assert.equal(body.image_url, 'https://media.atlascloud.ai/sn-source.jpg');
      assert.match(body.prompt, /保持商家门头/);
      return new Response(JSON.stringify({ data: { id: 'prediction-123' } }), { status: 200 });
    }
    throw new Error('Unexpected Atlas URL ' + url);
  }
});
assert.equal(calls.length, 2);
assert.equal(submitted.task_id, 'prediction-123');
assert.equal(submitted.provider, 'Atlas Cloud');

await assert.rejects(() => submitAtlasImageToVideo({
  dataUrl: image, prompt: '镜头平稳推进，保持商家门头和商品外观真实', model: 'unapproved-model',
  env, fetchImpl: async () => { throw new Error('must reject before network'); }
}), /不在服务端允许列表/);

const status = await describeAtlasImageToVideo({
  jobId: 'prediction-123', env,
  fetchImpl: async url => {
    assert.equal(url, 'https://api.atlascloud.ai/api/v1/model/prediction/prediction-123');
    return new Response(JSON.stringify({ data: { id: 'prediction-123', status: 'processing', outputs: [] } }), { status: 200 });
  }
});
assert.equal(status.status, 'running');

const result = await getAtlasVideoResult({
  jobId: 'prediction-123', env,
  fetchImpl: async () => new Response(JSON.stringify({
    data: { status: 'completed', outputs: ['https://cdn.atlascloud.ai/result.mp4'] }
  }), { status: 200 })
});
assert.equal(result.video_url, 'https://cdn.atlascloud.ai/result.mp4');
await assert.rejects(() => getAtlasVideoResult({
  jobId: 'prediction-123', env,
  fetchImpl: async () => new Response(JSON.stringify({
    data: { status: 'completed', outputs: ['https://evil.example.com/video.mp4'] }
  }), { status: 200 })
}), /不属于受信任/);

await assert.rejects(() => getAtlasVideoResult({
  jobId: 'prediction-123', env,
  fetchImpl: async () => new Response(JSON.stringify({
    data: { status: 'completed', outputs: ['http://insecure.example.com/video.mp4'] }
  }), { status: 200 })
}), /不属于受信任/);

console.log('Atlas Cloud video adapter tests passed.');
