import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../backend/cloudbase-ai/index.js', import.meta.url), 'utf8');
const mediaSource = readFileSync(new URL('../backend/cloudbase-ai/tencent-media.js', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/deploy-ai-cloudbase.yml', import.meta.url), 'utf8');
assert.match(source, /SN_DIRECTOR_API_KEY \|\| process\.env\.SN_AI_API_KEY \|\| process\.env\.TOKENHUB_API_KEY/);
assert.match(source, /SN_DIRECTOR_BASE_URL \|\| process\.env\.SN_AI_BASE_URL \|\| process\.env\.TOKENHUB_BASE_URL/);
assert.match(source, /SN_DIRECTOR_MODEL \|\| process\.env\.SN_AI_MODEL \|\| process\.env\.TOKENHUB_MODEL/);
assert.match(source, /SN_DIRECTOR_PROVIDER \|\| process\.env\.SN_AI_PROVIDER/);
assert.match(source, /creativeDirection \? creativeDirection \+ "\\n"/);
assert.match(source, /modelConfigured: Boolean\(process\.env\.SN_DIRECTOR_API_KEY/);
assert.match(source, /synthesizeTencentTts/);
assert.match(source, /getTencentVoiceCatalog/);
assert.match(source, /upscaleImageWithTencentTiia/);
assert.match(source, /configured_unverified/);
assert.match(source, /实时资源容量与任务权限须以实际任务结果为准/);
assert.match(mediaSource, /RequestId: /);
assert.match(source, /path\.endsWith\('\/v1\/tts'\)/);
console.log('CloudBase director shared provider configuration tests passed.');

assert.ok(workflow.includes("SN_DIRECTOR_API_KEY: ${{ secrets.SN_DIRECTOR_API_KEY }}"));
assert.ok(workflow.includes("process.env.SN_DIRECTOR_API_KEY || process.env.SN_AI_API_KEY"));
assert.ok(workflow.includes('test -n "$SN_DIRECTOR_API_KEY" || test -n "$SN_AI_API_KEY"'));
assert.ok(workflow.includes('SN_TENCENT_SECRET_ID: process.env.TCB_SECRET_ID'));
assert.ok(workflow.includes('SN_TENCENT_SECRET_KEY: process.env.TCB_SECRET_KEY'));
