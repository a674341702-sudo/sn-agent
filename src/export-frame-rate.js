/**
 * Keep the full timeline duration on phones by reducing FPS before rejecting
 * an otherwise valid long composition. The frame cap still protects FFmpeg
 * WASM memory; only temporal smoothness is traded, never scene duration.
 */
export function resolveMobileExportFrameRate(duration, requestedFps, maxFrames = 900, minFps = 10) {
  if (!Number.isFinite(duration) || duration <= 0 ||
      !Number.isInteger(requestedFps) || requestedFps < 1 || requestedFps > 60 ||
      !Number.isSafeInteger(maxFrames) || maxFrames <= 0 ||
      !Number.isInteger(minFps) || minFps < 1 || minFps > requestedFps) {
    throw new Error('手机导出帧率参数无效，请恢复默认导出设置后重试。');
  }
  const requestedFrames = Math.ceil(duration * requestedFps);
  if (requestedFrames <= maxFrames) {
    return { fps: requestedFps, requestedFps, totalFrames: requestedFrames, adjusted: false };
  }
  let fps = Math.min(requestedFps, Math.floor(maxFrames / duration));
  while (fps >= minFps && Math.ceil(duration * fps) > maxFrames) fps--;
  if (fps < minFps) {
    throw new Error(`视频时长约 ${Math.ceil(duration)} 秒，超过手机安全导出能力。请分段导出，或使用电脑导出。`);
  }
  return {
    fps,
    requestedFps,
    totalFrames: Math.ceil(duration * fps),
    adjusted: fps !== requestedFps
  };
}
