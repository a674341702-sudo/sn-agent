import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [app, dockerfile, deploy, requirements, license, startup] = await Promise.all([
  readFile(new URL('../backend/modelscope-tts/app.py', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/Dockerfile', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/ms_deploy.json', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/requirements.txt', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/vendor/hojo/LICENSE.txt', import.meta.url), 'utf8'),
  readFile(new URL('../backend/modelscope-tts/start.sh', import.meta.url), 'utf8')
]);

const deployment = JSON.parse(deploy);
assert.equal(deployment.sdk_type, 'docker');
assert.equal(deployment.port, 7860);
assert.equal(deployment.resource_configuration, 'platform/2v-cpu-16g-mem');
assert.match(dockerfile, /modelscope-registry\.cn-beijing\.cr\.aliyuncs\.com/);
assert.match(dockerfile, /XIAOZHI_TTS_ENGINE=edge/);
assert.match(dockerfile, /ffmpeg/);
assert.match(dockerfile, /COPY merchant_pipeline\.py/);
assert.match(requirements, /edge-tts>=7\.2\.0/);
assert.match(dockerfile, /CMD \["\/app\/start\.sh"\]/);
assert.match(startup, /XIAOZHI_TTS_ENGINE/);
assert.match(startup, /uvicorn app:app/);
assert.match(app, /@app\.get\("\/health"\)/);
assert.match(app, /@app\.post\("\/v1\/tts"\)/);
assert.match(app, /np\.isfinite\(waveform\)\.all\(\)/);
assert.match(app, /"xiaozhi_zh_f_warm": \{"voice": "zh-CN-XiaoxiaoNeural"/);
assert.match(app, /"xiaozhi_zh_m_steady": \{"voice": "zh-CN-YunyangNeural"/);
assert.match(app, /_synthesize_edge_wav/);
assert.match(app, /ffmpeg/);
assert.match(requirements, /httpx==0\.28\.1/);
assert.match(license, /Apache License/);
console.log('统一 TTS Edge 四音色后端契约测试通过');
