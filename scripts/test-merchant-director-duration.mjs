import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, main] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../src/main.js', import.meta.url), 'utf8')
]);

assert.ok(
  html.includes('<select id="sn-director-duration">') &&
  html.includes('<option value="30"') &&
  html.includes('<option value="45"') &&
  html.includes('<option value="60"'),
  'SN director UI must offer 30, 45 and 60 second durations'
);
assert.ok(
  main.includes('const targetSeconds = [30, 45, 60].includes'),
  'Selected duration must be validated and read from the SN director UI'
);
assert.ok(main.includes('duration: targetSeconds,'), 'Cloud director request must receive selected duration');
assert.ok(
  main.includes('        targetSeconds\n      });'),
  'Director quality audit must receive the same selected duration'
);

console.log('Merchant director duration regression tests passed (30/45/60 seconds).');
