import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const worker = await readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/style.css', import.meta.url), 'utf8');

assert.match(html, /id="export-download-fallback"[^>]*hidden/);
assert.match(main, /const downloadUrl = downloadBlob\(blob, filename\)/);
assert.match(main, /downloadFallback\.href = downloadUrl/);
assert.match(main, /downloadFallback\.download = filename/);
assert.match(main, /downloadFallback\.hidden = false/);
assert.match(main, /5 \* 60 \* 1000/);
assert.match(worker, /return url;/);
assert.match(worker, /5 \* 60 \* 1000/);
assert.match(css, /\.export-download-fallback\s*\{/);
assert.match(css, /env\(safe-area-inset-bottom\)/);
console.log('Mobile export download fallback tests passed.');
assert.match(main, /Number\(saved\.bytes\) !== blob\.size/);
assert.match(main, /视频已保存到手机相册：SN智能体相册/);
assert.doesNotMatch(main, /document\.body\.classList\.remove\('home-mode'\)/, 'automatic video creation must not reveal the legacy editor after export');


assert.match(main, /let exportDownloadFallbackTimer = null/);
assert.match(main, /downloadFallback\.onclick = \(\) =>/);
assert.doesNotMatch(main, /downloadFallback\.onclick = \(\) =>[\s\S]{0,160}preventDefault/);
assert.match(main, /const retryUrl = downloadBlob\(blob, filename\)/);
assert.match(main, /if \(exportDownloadFallbackTimer\) clearTimeout\(exportDownloadFallbackTimer\)/);

const mediaSaverInstaller = await readFile(new URL('../scripts/install-android-media-saver.mjs', import.meta.url), 'utf8');
assert.match(mediaSaverInstaller, /MediaStore\.Video\.Media\.RELATIVE_PATH, \\?"DCIM\/SN智能体\\?"/);
assert.match(mediaSaverInstaller, /result\.put\(\\?"folder\\?", \\?"DCIM\/SN智能体\\?"\)/);
assert.doesNotMatch(mediaSaverInstaller, /result\.put\(\\?"folder\\?", \\?"Movies\/SN智能体\\?"\)/);

assert.match(main, /正在把 MP4 写入手机 DCIM\/SN智能体 文件夹/);
assert.doesNotMatch(main, /正在把 MP4 写入手机 Movies\/SN智能体 文件夹/);

assert.match(main, /let savedToGallery = false/);
assert.match(main, /catch \(saveError\)/);
assert.match(main, /手机相册保存未完成，已准备下载备用入口/);
assert.match(main, /if \(!savedToGallery\)/);
assert.match(main, /downloadFallback\.onclick = \(\) =>/);
assert.doesNotMatch(main, /downloadFallback\.onclick\s*=\s*(?:event\s*=>|\(\)\s*=>)[\s\S]{0,160}(?:event\.preventDefault\(\)|preventDefault\s*\()/,
  'the first fallback tap must not cancel the browser download');
