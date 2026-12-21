import assert from 'node:assert/strict';
import { analyzeReferenceVideoCuts, detectSceneCutsFromHistograms } from '../src/vision/reference-video-client.js';

const file = new Blob([new Uint8Array(2048)], { type: 'video/mp4' });
Object.defineProperty(file, 'name', { value: 'reference.mp4' });
let request;
const result = await analyzeReferenceVideoCuts(file, {
  config: { ttsEndpoint: 'https://media.example.com' },
  fetchImpl: async (url, options) => {
    request = { url, options };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        engine: 'PySceneDetect',
        shot_count: 2,
        average_shot_seconds: 3.5,
        cuts: [
          { start_seconds: 0, end_seconds: 3, duration_seconds: 3 },
          { start_seconds: 3, end_seconds: 7, duration_seconds: 4 }
        ]
      })
    };
  }
});
assert.equal(request.url, 'https://media.example.com/v1/video/analyze');
assert.equal(request.options.credentials, 'omit');
assert.equal(request.options.body.get('video').name, 'reference.mp4');
assert.equal(result.shot_count, 2);
assert.equal(result.cuts[1].duration_seconds, 4);
assert.equal(await analyzeReferenceVideoCuts(file, { config: {} }), null);
await assert.rejects(() => analyzeReferenceVideoCuts(file, {
  config: { ttsEndpoint: 'https://media.example.com' },
  fetchImpl: async () => ({ ok: true, json: async () => ({ success: true, cuts: [{ start_seconds: 3, end_seconds: 2 }] }) })
}), /无效时间/);
console.log('PySceneDetect reference client tests passed.');

const dark = new Array(48).fill(0);
dark[0] = 1; dark[16] = 1; dark[32] = 1;
const bright = new Array(48).fill(0);
bright[15] = 1; bright[31] = 1; bright[47] = 1;
const localCuts = detectSceneCutsFromHistograms(
  [dark, dark, dark, bright, bright, bright],
  [0, 1, 2, 3, 4, 5],
  6
);
assert.equal(localCuts.engine, 'SN本地画面变化检测（近似切点）');
assert.equal(localCuts.shot_count, 2);
assert.equal(localCuts.cuts[0].start_seconds, 0);
assert.equal(localCuts.cuts[0].end_seconds, 3);
assert.equal(localCuts.cuts[1].end_seconds, 6);
const noCut = detectSceneCutsFromHistograms([dark, dark, dark], [0, 1, 2], 2);
assert.equal(noCut.shot_count, 1);
console.log('Local reference scene-cut fallback tests passed.');
