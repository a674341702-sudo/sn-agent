import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [worker, main] = await Promise.all([
  readFile(new URL('../src/ffmpeg-worker.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/main.js', import.meta.url), 'utf8')
]);

const wavPreflight = worker.indexOf('const expectedWavBytes = getAudioWavByteLength(audioBuffer);');
const wavBudgetCheck = worker.indexOf('assertFrameMemoryBudget(0, expectedWavBytes, maxFrameBytes);', wavPreflight);
const wavAllocation = worker.indexOf('audioBufferToWav(audioBuffer, abortSignal)', wavBudgetCheck);
assert.ok(wavPreflight >= 0 && wavBudgetCheck > wavPreflight && wavAllocation > wavBudgetCheck,
  '必须在分配完整 WAV 缓冲区之前预估大小并检查手机导出内存预算');
assert.ok(worker.includes('const sampleRate = 48000;') && worker.includes('const channels = 2;'),
  '导出混音必须统一为 48kHz 双声道，确保人声和配乐格式一致');
assert.ok(worker.includes("composition.clips.filter(c => {") && worker.includes("if (c.type !== 'audio') return false;"),
  '导出混音只读取明确添加的音频片段，不能自动混入视频素材自带原声');
assert.ok(worker.includes("if (clip.type !== 'audio') return false;"),
  '音频内存预检必须与实际混音规则一致，排除视频素材原声');
assert.ok(worker.includes('const startVolume = Math.max(0, initialVolume ?? baseVolume)') && worker.includes('gain.gain.linearRampToValueAtTime(startVolume, clipStart + edgeFade)'),
  '每条音轨必须在平滑淡入后应用各自的音量设置，避免人声/配乐音量控制失效');
assert.ok(worker.includes('source.start(playback.start, playback.offset, playback.duration)'),
  '配音和配乐必须按时间线起点、裁剪偏移和时长参与混音');
assert.ok(worker.includes("args.push('-i', 'audio.wav')"),
  '混音 WAV 必须作为 MP4 的输入音轨');
assert.ok(worker.includes("args.push('-c:a', 'aac'"),
  '最终 MP4 必须把混音编码为 AAC 音轨');
assert.ok(worker.includes('hasActiveTimelineAudio(composition)'),
  '若时间线上有可听音轨但没有成功混音，Mediabunny 与 FFmpeg 都必须拒绝静默导出');
assert.ok(worker.includes('时间线上存在配音或背景音乐，但解码后没有有效混音数据'),
  'FFmpeg 兼容引擎必须在混音为空时阻止静音 MP4');
assert.ok(worker.includes('inspectAudioBufferSignal(mixed)'),
  '编码前必须检查混音信号，拒绝静音或无效采样');
const audioInputIndex = worker.indexOf("args.push('-i', 'audio.wav')");
const aacCodecIndex = worker.indexOf("args.push('-c:a', 'aac'");
assert.ok(audioInputIndex >= 0 && aacCodecIndex > audioInputIndex,
  '存在配音或配乐时，最终 MP4 必须实际挂载 AAC 音轨');

const productionExport = worker.slice(worker.indexOf('export async function exportComposition'));
assert.ok(productionExport.includes('Mainland-first production route: use the proven, self-hosted FFmpeg/WASM'),
  '正式商家 MP4 导出必须以国内自托管 FFmpeg 为主引擎');
assert.ok(!productionExport.includes('exportWithMediabunny('),
  '正式商家 MP4 导出不应先尝试设备 WebCodecs 编码');
assert.ok(productionExport.includes('await loadFFmpeg(undefined, abortSignal)'),
  '正式 MP4 导出必须加载项目内自托管的 FFmpeg 引擎');

const fallbackExport = worker.slice(
  worker.indexOf('export async function exportWithMediabunny'),
  worker.indexOf('export async function exportComposition')
);
assert.match(fallbackExport, /resolveMobileExportFrameRate\(duration, requestedFps, maxFrames, 10\)/,
  '备用硬件编码路径也必须自动降低帧率，不能再次用原始帧率拒绝长视频');
assert.match(productionExport, /resolveMobileExportFrameRate\(duration, requestedFps, maxFrames, 10\)/,
  '正式 FFmpeg 路径必须使用自动帧率规划');
assert.match(worker, /renderMixedAudio\(composition/,
  '导出必须先混合时间线中的配音、音乐和允许保留的现场声');
assert.match(worker, /throw new Error\(\`配乐或配音处理失败，已停止导出/,
  '音频解码失败时不得静默导出无声视频');
assert.match(worker, /'-c:v', 'libx264'/,
  'MP4视频必须使用H.264编码');
assert.match(worker, /'-c:a', 'aac'/,
  '有音轨时必须使用AAC编码');
assert.match(worker, /'-pix_fmt', 'yuv420p'/,
  '输出必须使用手机播放器兼容的yuv420p像素格式');
assert.match(worker, /const offCtx = offscreenCanvas\.getContext\('2d'\);[\s\S]*?if \(!offCtx\)[\s\S]*?手机浏览器无法创建视频渲染画布/,
  '手机端无法创建 Canvas 2D 上下文时必须给出可理解的错误，而不是继续渲染并崩溃');
assert.match(worker, /'-t', duration\.toFixed\(3\)/,
  '输出时长必须受时间线总时长约束');
assert.match(worker, /return \{ blob: createMp4Blob\(mp4Data\), ext: 'mp4' \}/,
  'FFmpeg结果必须包装成MP4 Blob');
assert.match(worker, /a\.download = filename/,
  '导出文件必须设置可识别的下载文件名');
assert.match(worker, /setTimeout\(\(\) => URL\.revokeObjectURL\(url\), 5 \* 60 \* 1000\)/,
  '移动端下载启动后必须保留Blob URL一段时间');
assert.match(main, /exportWidthEl\) exportWidthEl\.value = String\(dims\.width\)[\s\S]*?exportHeightEl\) exportHeightEl\.value = String\(dims\.height\)/,
  '选择竖屏或方形画幅后，MP4导出尺寸必须同步，不能沿用旧画幅');
assert.match(main, /clip\.startTime = clipStartTime;[\s\S]*?clip\.duration = shotDuration/,
  '导演生成的画面必须按双视频轨道连续叠化，不能因轨道自动避让产生黑屏空档');
assert.match(main, /trackIndex: visualTrackIndex/,
  '导演镜头必须在两条视频轨道之间交替，为真实叠化预留重叠区间');
assert.match(main, /downloadBlob\(blob, filename\)/,
  '主工作台必须将完成的MP4交给浏览器下载');
assert.match(main, /signal\.aborted/,
  '主工作台必须处理用户取消导出');
assert.match(main, /isExporting = false/,
  '导出成功或失败后都必须恢复导出按钮状态');

assert.match(worker, /runFFmpegFileOperation/,
  'FFmpeg 虚拟文件系统的读写操作必须有独立的无响应保护');
assert.match(worker, /exportFFmpeg\.writeFile\('audio\.wav', wavData\)/,
  '混音文件写入必须通过受保护的文件操作包装器');
assert.match(worker, /exportFFmpeg\.writeFile\(frameName, frameBuffer\)/,
  '逐帧 JPEG 写入必须通过受保护的文件操作包装器');
assert.match(worker, /encoder\.readFile\('export\.mp4'\)/,
  '最终 MP4 读取必须通过受保护的文件操作包装器');
assert.match(worker, /if \(!exportWorkerTerminated\) \{[\s\S]*?cleanupFiles\(inputFiles, exportFFmpeg\)[\s\S]*?catch \(cleanupError\)/,
  'FFmpeg 工作线程被终止后必须跳过虚拟文件系统清理，避免清理阶段再次卡死');

assert.match(worker, /timeoutMs = 120000/,
  '手机端 FFmpeg 文件读写必须具备 120 秒无响应保护');
assert.match(worker, /abortSignal\?\.addEventListener\('abort', abortHandler/,
  'FFmpeg 文件读写阶段也必须响应用户取消导出');

assert.match(worker, /encodingIdleTimeout/,
  'MP4 编码必须有无活动看门狗，避免 FFmpeg 工作线程卡死后无限等待');
assert.match(worker, /setTimeout\(\(\) => \{[\s\S]*?terminateEncoder\(\);[\s\S]*?180000\)/,
  '只有连续 180 秒没有日志或进度时才终止卡死的编码线程');
assert.match(worker, /resetEncodingIdleTimer\(\);[\s\S]*?ffmpeg\.on\('log', logCb\);[\s\S]*?ffmpeg\.on\('progress', progressCb\)/,
  '编码日志和进度事件都必须刷新无活动计时器');
assert.match(worker, /Promise\.race\(\[encoder\.exec\(args\), encodingIdleTimeout\]\)/,
  '编码等待必须能从卡死状态中恢复并向界面报告具体原因');
assert.match(worker, /clearTimeout\(encodingIdleTimer\)/,
  '编码结束或失败后必须清理无活动计时器');

console.log('MP4端到端导出契约测试通过：混音、H.264/AAC、MP4 Blob、手机浏览器下载与取消流程均已核对。');

// PR validation refresh: keep the source-audio exclusion contract covered by CI.
