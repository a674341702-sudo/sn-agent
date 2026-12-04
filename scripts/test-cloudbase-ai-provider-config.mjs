import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../backend/cloudbase-ai/index.js', import.meta.url), 'utf8');
assert.match(source, /SN_DIRECTOR_API_KEY \|\| process\.env\.SN_AI_API_KEY \|\| process\.env\.TOKENHUB_API_KEY/);
assert.match(source, /SN_DIRECTOR_BASE_URL \|\| process\.env\.SN_AI_BASE_URL \|\| process\.env\.TOKENHUB_BASE_URL/);
assert.match(source, /SN_DIRECTOR_MODEL \|\| process\.env\.SN_AI_MODEL \|\| process\.env\.TOKENHUB_MODEL/);
assert.match(source, /SN_DIRECTOR_PROVIDER \|\| process\.env\.SN_AI_PROVIDER/);
assert.match(source, /creativeDirection \? creativeDirection \+ "\\n"/);
assert.match(source, /modelConfigured: Boolean\(process\.env\.SN_DIRECTOR_API_KEY/);
console.log('CloudBase director shared provider configuration tests passed.');
