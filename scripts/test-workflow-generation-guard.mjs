import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/auto-workflow.js', import.meta.url), 'utf8');
const guardDeclaration = source.indexOf('const assertGenerationCurrent = () =>');
const firstGuardCall = source.indexOf('assertGenerationCurrent();');
const remoteAnalysis = source.indexOf("remoteMediaAnalysis = await analyzeMerchantMedia(files, { industry: profile.industry || '' })");
const remoteDirector = source.indexOf('remoteProductionPlan = await generateMerchantProductionPlan(');

assert.ok(guardDeclaration >= 0, 'generation guard must be declared');
assert.ok(firstGuardCall >= 0, 'generation guard must be used');
assert.ok(remoteAnalysis >= 0 && remoteDirector >= 0, 'remote analysis and director steps must exist');
assert.ok(guardDeclaration < remoteAnalysis, 'generation guard must be initialized before visual analysis');
assert.ok(guardDeclaration < remoteDirector, 'generation guard must be initialized before director planning');
assert.ok(firstGuardCall > guardDeclaration, 'guard call must happen after initialization');
assert.equal((source.match(/const assertGenerationCurrent = \(\) =>/g) || []).length, 1,
  'generation guard must be declared exactly once');

console.log('Workflow generation guard regression test passed.');
