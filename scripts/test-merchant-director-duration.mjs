import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, main] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../src/main.js', import.meta.url), 'utf8')
]);

assert.match(html, /<select id="sn-director-duration">[\\s\\S]*?<option value="30" selected>[\\s\\S]*?<option value="45">[\\s\\S]*?<option value="60">/,
  'SN director UI must offer 30, 45 and 60 second durations');
assert.match(main, /const targetSeconds = \\[30, 45, 60\\]\\.includes\\(Number\\(document\\.querySelector\\('#sn-director-duration'\\)\\?\\.value\\)\\)/,
  'Selected duration must be validated and read from the SN director UI');
assert.match(main, /duration: targetSeconds,/, 'Cloud director request must receive selected duration');
assert.match(main, /targetSeconds\\s*\\n\\s*\\}\\);/, 'Director quality audit must receive the same selected duration');

console.log('Merchant director duration regression tests passed (30/45/60 seconds).');
