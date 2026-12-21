import { analyzeReferenceVideoKeyframes, analyzeReferenceVideoCuts } from './vision/reference-video-client.js';
import { buildReferenceVideoRecipe, formatReferenceVideoRecipe } from './vision/reference-video-recipe.js';

/**
 * Reference-video study mode.
 * Uses a user-provided reference clip to create a visual shot guide.
 * It does not copy/reuse the reference video's frames, audio, watermark or music
 * in the final merchant composition.
 */
export function initReferenceVideoStudio(workflowModal) {
  const anchor = workflowModal.querySelector('.xzw-section');
  if (!anchor) return;

  const section = document.createElement('div');
  section.className = 'xzw-section';
  section.id = 'xzw-reference-studio';
  section.innerHTML = `
    <h3>参考视频 · 爆款仿拍研究室</h3>
    <p class="xzw-note">上传你有权保存和分析的参考视频。这里会提取少量画面作为分镜观察样本，帮助你用客户自己的素材重新拍摄和剪辑；不会把参考视频画面、声音或水印直接放进成片。</p>
    <label class="xzw-field"><span>选择参考视频（仅用于分析）</span><input id="xzw-reference-file" type="file" accept="video/*,.mp4,.mov,.webm"></label>
    <div id="xzw-reference-meta" class="xzw-note">尚未选择参考视频</div>
    <video id="xzw-reference-player" controls playsinline preload="metadata" style="display:none;width:100%;max-height:240px;background:#000;border-radius:10px"></video>
    <div class="xzw-actions"><button class="xzw-secondary" id="xzw-reference-analyze" type="button" disabled>提取关键画面样本</button><button class="xzw-secondary" id="xzw-reference-clear" type="button">清除参考视频</button></div>
    <div id="xzw-reference-frames" class="xzw-grid"></div>
    <label class="xzw-field"><span>观察到的镜头结构（可修改）</span><textarea id="xzw-reference-notes" placeholder="例如：0-3秒门头远景；3-7秒招牌菜特写；7-12秒顾客用餐；12-18秒环境展示；18-25秒优惠和地址。请根据实际视频填写。"></textarea></label>
    <div class="xzw-actions"><button class="xzw-secondary" id="xzw-reference-template" type="button">生成仿拍分镜建议</button><button class="xzw-secondary" id="xzw-reference-copy" type="button">复制分镜建议</button></div>
    <div id="xzw-reference-plan" class="xzw-status" aria-live="polite">选择参考视频后，可以提取关键画面并记录镜头节奏。</div>
  `;
  anchor.parentNode.insertBefore(section, anchor.nextSibling);

  const $ = id => { const element = section.querySelector('#' + id); if (!element) throw new Error('参考视频模块缺少页面元素 #' + id); return element; };
  // Link context is passed from the homepage after a supported share URL is recognized.
  // The link is shown as a reference only; this module does not scrape platform pages.
  const sourcePanel = document.createElement('div');
  sourcePanel.id = 'xzw-reference-source';
  sourcePanel.className = 'xzw-note';
  sourcePanel.style.cssText = 'display:none;padding:10px;border:1px solid #64748b55;border-radius:10px;margin:8px 0;overflow-wrap:anywhere';
  sourcePanel.innerHTML = '<strong>已关联分享链接</strong><div id="xzw-reference-source-platform"></div><a id="xzw-reference-source-link" target="_blank" rel="noopener noreferrer">打开原视频页面</a><div id="xzw-reference-source-notes"></div>';
  section.insertBefore(sourcePanel, section.children[2] || null);

  section.addEventListener('xiaozhi:reference-link', event => {
    const detail = event.detail || {};
    let safeUrl;
    try {
      safeUrl = new URL(String(detail.url || ''));
      if (!['http:', 'https:'].includes(safeUrl.protocol)) return;
    } catch (_) { return; }
    const allowed = ['douyin.com','iesdouyin.com','v.douyin.com','xiaohongshu.com','xhslink.com','xhslink.cn'];
    const host = safeUrl.hostname.toLowerCase().replace(/^www\\./, '');
    if (!allowed.some(domain => host === domain || host.endsWith('.' + domain))) return;
    sourcePanel.style.display = 'block';
    $('xzw-reference-source-platform').textContent = (detail.platform || '社交平台') + '分享链接';
    const link = $('xzw-reference-source-link');
    link.href = safeUrl.href;
    link.textContent = '打开原视频页面 ↗';
    $('xzw-reference-source-notes').textContent = detail.notes ? '补充说明：' + detail.notes : '打开原视频后，可手动记录镜头结构；也可上传你有权分析的视频文件提取关键画面。';
    const notes = $('xzw-reference-notes');
    const context = ['参考平台：' + (detail.platform || ''), '分享链接：' + safeUrl.href, detail.notes ? '用户观察：' + detail.notes : '待补充：开头钩子、镜头顺序、字幕节奏、结尾引导'].filter(Boolean).join('\n');
    if (!notes.value.trim() || notes.dataset.fromShareLink === 'true') {
      notes.value = context;
      notes.dataset.fromShareLink = 'true';
    }
    plan.textContent = '链接已关联。网页不会自动抓取该平台内容；请打开原视频观察，或上传有权使用的参考视频提取关键画面。';
  });

  const notesInput = $('xzw-reference-notes');
  notesInput.addEventListener('input', () => {
    workflowModal.dataset.referenceNotes = notesInput.value.trim().slice(0, 4000);
  });
  const fileInput = $('xzw-reference-file');
  const player = $('xzw-reference-player');
  const meta = $('xzw-reference-meta');
  const frames = $('xzw-reference-frames');
  const plan = $('xzw-reference-plan');
  let objectUrl = null;
  let duration = 0;
  let frameUrls = [];

  function clearFrames() {
    frameUrls.forEach(url => URL.revokeObjectURL(url));
    frameUrls = [];
    frames.replaceChildren();
  }
  function clearReference() {
    clearFrames();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
    duration = 0;
    player.pause();
    player.removeAttribute('src');
    player.load();
    player.style.display = 'none';
    fileInput.value = '';
    $('xzw-reference-analyze').disabled = true;
    meta.textContent = '尚未选择参考视频';
    $('xzw-reference-notes').value = '';
    workflowModal.dataset.referenceNotes = '';
    workflowModal.dataset.referenceKeyframes = '';
    workflowModal.dataset.referenceDuration = '';
    workflowModal.dataset.referenceAnalysis = '';
    plan.textContent = '选择参考视频后，可以提取关键画面并记录镜头节奏。';
  }

  fileInput.addEventListener('change', () => {
    clearFrames();
    $('xzw-reference-notes').value = '';
    workflowModal.dataset.referenceNotes = '';
    workflowModal.dataset.referenceKeyframes = '';
    workflowModal.dataset.referenceDuration = '';
    workflowModal.dataset.referenceAnalysis = '';
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    const file = fileInput.files?.[0];
    if (!file) return;
    // Android pickers sometimes report an empty or generic MIME type.
    if (!isSupportedReferenceVideoFile(file)) {
      meta.textContent = '文件格式不正确，请选择 MP4、MOV 或 WebM 视频文件。';
      fileInput.value = '';
      return;
    }
    if (file.size > 120 * 1024 * 1024) {
      meta.textContent = '参考视频超过120MB。手机分析建议使用较短、较小的参考片段。';
      fileInput.value = '';
      return;
    }
    objectUrl = URL.createObjectURL(file);
    player.src = objectUrl;
    player.style.display = 'block';
    meta.textContent = '正在读取视频信息……';
    player.onloadedmetadata = () => {
      duration = Number.isFinite(player.duration) ? player.duration : 0;
      const mins = Math.floor(duration / 60);
      const secs = Math.round(duration % 60);
      meta.textContent = '已载入：' + file.name + ' · ' + (mins ? mins + '分' : '') + secs + '秒 · ' + (player.videoWidth || '?') + '×' + (player.videoHeight || '?');
      $('xzw-reference-analyze').disabled = !(duration > 0 && player.videoWidth > 0);
    };
    player.onerror = () => { meta.textContent = '视频无法读取。请尝试 MP4（H.264）格式。'; };
  });

  async function seekTo(time) {
    if (Math.abs(player.currentTime - time) < 0.05) return;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { cleanup(); reject(new Error('读取画面超时')); }, 5000);
      const cleanup = () => {
        clearTimeout(timer);
        player.removeEventListener('seeked', done);
        player.removeEventListener('error', fail);
      };
      const done = () => { cleanup(); resolve(); };
      const fail = () => { cleanup(); reject(new Error('视频解码失败')); };
      player.addEventListener('seeked', done, { once: true });
      player.addEventListener('error', fail, { once: true });
      player.currentTime = Math.min(Math.max(0, time), Math.max(0, duration - 0.08));
    });
  }

  $('xzw-reference-analyze').addEventListener('click', async () => {
    const button = $('xzw-reference-analyze');
    const referenceFile = fileInput.files?.[0];
    button.disabled = true;
    clearFrames();
    plan.textContent = '正在提取参考画面的样本……';
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const width = 320;
      const height = Math.max(1, Math.round(width * (player.videoHeight / player.videoWidth)));
      canvas.width = width;
      canvas.height = Math.min(560, height);
      const points = [0.08, 0.30, 0.52, 0.74, 0.92].map(p => Math.max(0, (duration - 0.1) * p));
      const analysisFrames = [];
      const analysisTimes = [];
      workflowModal.dataset.referenceKeyframes = points.map(value => value.toFixed(2)).join(',');
      workflowModal.dataset.referenceDuration = String(duration);
      for (let i = 0; i < points.length; i++) {
        await seekTo(points[i]);
        ctx.drawImage(player, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.72));
        if (!blob) continue;
        analysisFrames.push(blob);
        analysisTimes.push(points[i]);
        const url = URL.createObjectURL(blob);
        frameUrls.push(url);
        const card = document.createElement('div');
        card.style.cssText = 'border:1px solid #41415e;border-radius:10px;padding:6px;min-width:0';
        const img = document.createElement('img');
        img.src = url;
        img.alt = '参考视频约' + points[i].toFixed(1) + '秒画面';
        img.style.cssText = 'width:100%;display:block;border-radius:7px;aspect-ratio:9/16;object-fit:contain;background:#080812';
        const label = document.createElement('div');
        label.className = 'xzw-note';
        label.textContent = points[i].toFixed(1) + '秒';
        card.append(img, label);
        frames.append(card);
      }
      player.pause();
      plan.textContent = '已提取 ' + frameUrls.length + ' 张样本画面，正在尝试 AI 分析镜头结构……';
      const [analysisResult, cutResult] = await Promise.allSettled([
        analyzeReferenceVideoKeyframes(analysisFrames, analysisTimes, duration),
        analyzeReferenceVideoCuts(referenceFile)
      ]);
      const analysis = analysisResult.status === 'fulfilled' ? analysisResult.value : null;
      const cuts = cutResult.status === 'fulfilled' ? cutResult.value : null;
      if (analysis?.length || cuts?.cuts?.length) {
        workflowModal.dataset.referenceAnalysis = JSON.stringify({ visual: analysis || [], cuts: cuts || null });
        const sections = [];
        if (cuts?.cuts?.length) {
          sections.push('【' + String(cuts.engine || '镜头切点分析') + '】共识别 ' + cuts.shot_count + ' 个镜头段落，平均每镜头 ' + cuts.average_shot_seconds.toFixed(1) + ' 秒。');
          sections.push(cuts.cuts.slice(0, 30).map(segment =>
            segment.start_seconds.toFixed(1) + '–' + segment.end_seconds.toFixed(1) + '秒（' + segment.duration_seconds.toFixed(1) + '秒）'
          ).join('；'));
        }
        if (analysis?.length) {
          sections.push('【AI画面语义观察】');
          sections.push(analysis.map(segment =>
            segment.start_seconds.toFixed(1) + '–' + segment.end_seconds.toFixed(1) + '秒｜' +
            [segment.scene, segment.shot_size, segment.camera_motion, segment.caption_rhythm].filter(Boolean).join('；') +
            (segment.notes ? '。' + segment.notes : '')
          ).join('\n'));
        } else {
          sections.push('说明：当前只完成镜头切点/节奏统计，尚未识别景别、运镜和画面主体；这些视觉判断需要配置视觉模型。');
        }
        const recipe = buildReferenceVideoRecipe({ visualSegments: analysis || [], cuts, duration });
        const recipeText = formatReferenceVideoRecipe(recipe);
        const generatedNotes = '参考视频分析（仅学习抽象拍摄方法，不复用原视频素材）：\n' + sections.join('\n') + (recipeText ? '\n\n' + recipeText : '');
        $('xzw-reference-notes').value = generatedNotes;
        workflowModal.dataset.referenceNotes = generatedNotes.slice(0, 4000);
        const visualStatus = analysis?.length ? 'AI画面识别 ' + analysis.length + ' 段' : '视觉模型未配置';
        const cutStatus = cuts?.cuts?.length ? String(cuts.engine || '镜头分析') + '识别 ' + cuts.shot_count + ' 个镜头，平均 ' + cuts.average_shot_seconds.toFixed(1) + ' 秒/镜头' : '镜头切点分析不可用';
        plan.textContent = '参考片分析完成：' + cutStatus + '；' + visualStatus + '。分析结果已填入导演参考笔记。\n\n' + sections.join('\n\n');
      } else {
        const errors = [analysisResult, cutResult].filter(item => item.status === 'rejected').map(item => item.reason?.message).filter(Boolean);
        plan.textContent = '已提取 ' + frameUrls.length + ' 张样本画面，但自动分析服务暂不可用。' + (errors[0] || '可以继续手动记录镜头结构。');
      }
    } catch (error) {
      plan.textContent = '提取失败：' + (error?.message || '未知错误') + '。可以播放参考视频，手动记录镜头节奏。';
    } finally {
      button.disabled = false;
    }
  });

  $('xzw-reference-template').addEventListener('click', () => {
    const notes = $('xzw-reference-notes').value.trim();
    workflowModal.dataset.referenceNotes = notes.slice(0, 4000);
    if (!notes) {
      plan.textContent = '请先写下你观察到的镜头顺序或时间点，再生成仿拍建议。';
      return;
    }
    const lines = notes.split(/[\n；;]+/).map(s => s.trim()).filter(Boolean);
    const suggestions = lines.map((line, index) =>
      '镜头' + (index + 1) + '：' + line + '\n客户素材替换建议：使用客户自己的门头、环境、产品、服务或人物素材，保留该镜头的景别与节奏，不复制原视频画面。'
    );
    plan.textContent = '仿拍分镜建议（根据你填写的观察笔记整理，非自动AI识别）：\n\n' + suggestions.join('\n\n');
  });
  $('xzw-reference-copy').addEventListener('click', async () => {
    const text = plan.textContent || '';
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      plan.textContent += '\n\n已复制到剪贴板。';
    } catch (_) {
      plan.textContent += '\n\n当前浏览器不允许自动复制，请长按文字手动复制。';
    }
  });
  $('xzw-reference-clear').addEventListener('click', clearReference);
  workflowModal.querySelector('.xzw-close')?.addEventListener('click', () => {
    clearReference();
    workflowModal.classList.remove('open');
  });
}
