/**
 * Convert browser/exporter failures into practical Chinese guidance.
 * Preserve useful unknown errors instead of hiding their original detail.
 */
export function getExportErrorMessage(error) {
  const raw = String(error?.message || (typeof error === 'string' ? error : '导出处理失败'));
  if (/ffmpeg.*(?:超过\s*90\s*秒|超时)|核心加载.*超时|加载.*timed?\s*out/i.test(raw)) {
    return '本地 MP4 编码组件加载超时，视频尚未开始编码。请保持网络稳定并刷新工作台后重试；如果反复出现，需要检查站点内 ffmpeg-core 两个文件是否成功部署。';
  }
  if (/编码连续 180 秒没有进度或日志更新/i.test(raw)) {
    return 'MP4 编码线程长时间没有任何响应，已自动停止，避免页面一直卡住。请先将视频缩短、降低到 720p/24fps，并关闭其他占用内存的应用后重试；如果仍出现，请记录导出停留的百分比。';
  }
  if (/等待视频画面定位超时/i.test(raw)) {
    return '视频素材在手机上无法及时定位到目标画面。请先单独播放该视频确认正常，必要时转成 MP4（H.264）后重新导入。原始诊断信息：' + raw;
  }
  if (/timeout|timed out|超时/i.test(raw)) {
    return '视频导出某个处理阶段等待超时。请记录失败时的进度百分比和阶段提示；如果反复出现，先缩短视频或降低帧率，再检查具体卡住的阶段。详细信息：' + raw;
  }
  if (/out of memory|memory access out of bounds|allocation failed|array buffer allocation|cannot enlarge memory|not enough memory/i.test(raw)) {
    return '手机可用内存不足，视频没有导出。请关闭其他应用后重试；素材控制在4–6个以内，单段视频尽量短，并选择“手机稳定优先”。';
  }
  if (/failed to fetch|fetch failed|networkerror|network request failed|err_internet_disconnected|err_network_changed|网络连接失败|网络不可用/i.test(raw)) {
    return '视频导出引擎下载失败，通常是网络连接不稳定。请切换稳定网络后重新导出；首次导出需要加载编码组件，请保持页面打开。';
  }
  if (/not supported|unsupported|codec|编码格式|编码器/i.test(raw)) {
    return '当前浏览器或素材编码格式不兼容。建议使用最新版 Chrome，并将视频转换为 MP4（H.264）后重新上传。';
  }
  if (/decode|demux|failed to load|could not be loaded|读取视频|解码/i.test(raw)) {
    return '有素材无法正常读取，可能是文件损坏或编码不兼容。请单独播放检查该素材，或转换为 MP4（H.264）后再试。';
  }
  if (/securityerror|tainted|cross.?origin|跨域/i.test(raw)) {
    return '浏览器安全限制阻止了素材处理。请使用本机直接选择的照片或视频，不要使用网页外链素材。';
  }
  return raw;
}
