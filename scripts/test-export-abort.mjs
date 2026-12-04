import assert from 'node:assert/strict';
import { rethrowExportAbort } from '../src/ffmpeg-worker.js';

const abort = new Error('user cancelled');
abort.name = 'AbortError';
assert.throws(() => rethrowExportAbort(abort), error => error === abort && error.name === 'AbortError');
assert.doesNotThrow(() => rethrowExportAbort(new Error('decode failed')));
assert.doesNotThrow(() => rethrowExportAbort(null));
console.log('Export cancellation propagation tests passed.');

const workerSource = await (await import('node:fs/promises')).readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8');
// Cancellation remains active while the final MP4 is read from FFmpeg's virtual filesystem.
assert.match(workerSource, /abortSignal\) abortSignal\.addEventListener\('abort', terminateEncoder, \{ once: true \}\);[\s\S]*?runFFmpegFileOperation\(encoder\.readFile\('export\.mp4'\), '读取最终 MP4 文件'\)[\s\S]*?checkAborted\(\);/);
// FFmpeg filesystem operations must have a bounded wait and terminate the worker on timeout/cancel.
assert.match(workerSource, /runFFmpegFileOperation = async \(operation, label, timeoutMs = 120000\)/);
assert.match(workerSource, /连续 120 秒没有响应/);
assert.match(workerSource, /abortHandler = \(\) => \{[\s\S]*?terminateExportWorker\(\);[\s\S]*?AbortError/);
// Do not attempt virtual filesystem cleanup after the worker has been terminated.
assert.match(workerSource, /if \(!exportWorkerTerminated\) \{[\s\S]*?cleanupFiles\(inputFiles, exportFFmpeg\)[\s\S]*?catch \(cleanupError\)/);
console.log('MP4 readback cancellation and FFmpeg file-operation timeout guard tests passed.');
