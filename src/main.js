/**
 * Viz — First Local Video Editor
 * Main Application Orchestrator
 */
import './style.css';
import { Composition } from './composition.js';
import { CanvasPreview } from './canvas-preview.js';
import { MultiTimeline } from './multi-timeline.js';
import { MediaManager } from './media-manager.js';
import { PropertiesPanel } from './properties-panel.js';
import { ClipboardManager } from './clipboard.js';
import { ContextMenu } from './context-menu.js';
import { Toolbar } from './toolbar.js';
import { createDefaultStore } from './state.js';
import { loadFFmpeg, exportComposition, downloadBlob } from './ffmpeg-worker.js';
import { isAndroidMediaSaverAvailable, saveBlobToAndroidMediaStore } from './android-media-saver.js';
import { formatTime, showToast } from './utils.js';
import { getExportErrorMessage } from './export-error-message.js';
import { getClipPlaybackState, getMediaElementVolume, isTrackAudioEnabled } from './keyframes.js';
import { LiveAudioMixer } from './live-audio-mixer.js';
import { initSubtitleStudio } from './subtitle-studio.js';
import { saveLocalProject, loadLocalProject, loadLastActiveLocalProject, listLocalProjects, deleteLocalProject, createLocalProjectId, stripTemporaryMediaUrls } from './local-project-store.js';
import { createProjectBundle, readProjectBundle } from './project-bundle.js';
import { sanitizeProjectDocument, MAX_PROJECT_DOCUMENT_BYTES } from './project-validation.js';
import { createSerialTaskQueue } from './serial-task-queue.js';
import { shouldWarnBeforeProjectExit } from './local-save-guard.js';
import { getLocalStorageFailureMessage } from './local-storage-diagnostics.js';
import { revokeProxy } from './proxy.js';
import { assertProjectMediaComplete } from './project-media-integrity.js';
import { buildProjectMediaRestorePlan } from './project-media-restore-plan.js';
import { HOME_ACTION_TARGETS } from './home-action-targets.js';
import { getPhotoMotionKeyframes } from './photo-motion.js';
import { getShotTransitionDuration } from './shot-continuity.js';
import { getMerchantShotPlan, inferMerchantIndustry } from './merchant-templates.js';
import { requestMerchantDirectorPlan, applyMerchantDirectorPlan } from './merchant-director-bridge.js';
import { createDefaultMusicFile } from './default-music.js';
import { getImageToVideoCapabilities, generateImageToVideoClip } from './image-to-video-client.js';
import { uploadImageToCloudBase } from './cloudbase-storage-client.js';
import { selectImageToVideoShots, buildImageToVideoPrompt, isStillImageFile, selectVideoModelForShot } from './image-to-video-director.js';
import { isRemoteTtsConfigured, checkRemoteTtsHealth, getRemoteTtsVoiceCatalog, synthesizeMerchantVoice } from './tts/remote-tts-client.js';
import { analyzeMerchantMedia } from './vision/merchant-media-client.js';
import { generateMerchantMusic } from './music/remote-music-client.js';
import { enhanceMerchantHeroImage } from './image-enhancement-client.js';
import { synthesizeMerchantNarration } from './tts/merchant-narration.js';
import { transcribeMerchantAudio, generateAiImage } from './provider-adapter-client.js';
import { isAndroidSystemTtsAvailable, getAndroidSystemTtsStatus, synthesizeWithAndroidSystemTts } from './tts/android-system-tts.js';
import { normalizePickedMediaFile } from './media-file-selection.js';
import { auditGeneratedVideoClip } from './vision/video-quality-client.js';

// --- Global State ---
let composition = null;
let canvasPreview = null;
let multiTimeline = null;
let mediaManager = null;
let propertiesPanel = null;
let clipboardManager = null;
let contextMenu = null;
let toolbar = null;
let store = null;

let liveAudioMixer = new LiveAudioMixer();
let isPlaying = false;
let playAnimFrameId = null;
let lastPlayTimestamp = 0;
let playbackRate = 1;

let inPoint = 0;
let outPoint = 0;

// --- DOM References ---
const previewCanvasEl = document.getElementById('preview-canvas');
const timelineContainerEl = document.getElementById('multitimeline-container');
const propertiesContainerEl = document.getElementById('properties-panel-container');

const ctrlPlayBtn = document.getElementById('ctrl-play');
const ctrlStopBtn = document.getElementById('ctrl-stop');
const ctrlTimeEl = document.getElementById('ctrl-time');
const previewTimeEl = document.getElementById('preview-time');
const previewBadgeEl = document.getElementById('preview-badge');
const previewRatioSelectEl = document.getElementById('preview-ratio-select');
const headerStatusEl = document.getElementById('header-status');
const headerFilenameEl = document.getElementById('header-filename');

const zoomInBtn = document.getElementById('zoom-in');
const zoomOutBtn = document.getElementById('zoom-out');
const zoomLevelEl = document.getElementById('zoom-level');

const btnUndo = document.getElementById('btn-undo');
const btnRedo = document.getElementById('btn-redo');

const btnCopy = document.getElementById('btn-copy');
const btnPaste = document.getElementById('btn-paste');
const btnDuplicate = document.getElementById('btn-duplicate');
const btnDelete = document.getElementById('btn-delete');
const btnExport = document.getElementById('btn-export');
btnExport?.addEventListener('click', () => handleExport());
const btnExportAudioDiagnostic = document.getElementById('btn-export-audio-diagnostic');
let audioDiagnosticRequested = false;
btnExportAudioDiagnostic?.addEventListener('click', () => {
  audioDiagnosticRequested = true;
  handleExport();
});

const progressOverlay = document.getElementById('progress-overlay');
const progressBar = document.getElementById('progress-bar');
const progressPercent = document.getElementById('progress-percent');
const progressTitle = document.getElementById('progress-title');
const progressSubtitle = document.getElementById('progress-subtitle');
const progressCancelBtn = document.getElementById('progress-cancel-btn');

const exportWidthEl = document.getElementById('export-width');
const exportHeightEl = document.getElementById('export-height');
const exportFpsEl = document.getElementById('export-fps');
const exportQualityEl = document.getElementById('export-quality');

let exportAbortController = null;
let isExporting = false;
let exportDownloadFallbackTimer = null;
let localRestoreComplete = false;
let localAutosaveTimer = null;
let localAutosaveInProgress = false;
let localAutosavePendingCount = 0;
const enqueueLocalSave = createSerialTaskQueue();
let localAutosaveDirty = false;
let localAutosaveErrorShown = false;
let isRestoringLocalProject = false;
let activeProjectId = 'last-open-project';
let activeProjectName = 'SN智能体项目';
const localSaveStatusEl = document.getElementById('local-save-status');

const mediaUrlRegistry = new Map(); // clipId -> objectUrl for cleanup

function bindHomeDashboard() {
  const workspace = document.getElementById('sn-director-workspace');
  const fileInput = document.getElementById('sn-director-files');
  const assetList = document.getElementById('sn-director-assets');
  const promptInput = document.getElementById('sn-director-prompt');
  const resultPanel = document.getElementById('sn-director-result');
  const shotList = document.getElementById('sn-director-shotlist');
  const summary = document.getElementById('sn-director-summary');
  let selectedAssets = [];
  const uploadedCloudAssets = new Map();
  const cloudUploadButton = document.getElementById('sn-director-cloud-upload');
  const cloudUploadStatus = document.getElementById('sn-director-cloud-status');
  // Object URLs power immediate local thumbnails; release them when the
  // selection changes so repeated mobile imports do not leak memory.
  let selectedAssetPreviewUrls = [];
  const copyPresets = {
    food: [
      { title: '招牌菜品 · 食欲开场', brief: '请为餐饮门店制作一条短视频宣传片。以我上传素材中最有吸引力的真实菜品作为开场，依次展示菜品细节、制作过程（仅在有相关素材时）、用餐环境，最后自然引导顾客到店或咨询。文案要有画面感和食欲，不编造菜名、食材、价格、优惠或口味评价。' },
      { title: '门店环境 · 到店体验', brief: '请为这家餐饮门店制作一条真实、有氛围的宣传视频。先展示门店环境，再呈现真实菜品和用餐场景，突出舒适、干净、有特色的实际体验，最后引导顾客到店。只根据我提供的素材和信息创作，不虚构服务、评价或优惠。' },
      { title: '新品上新 · 特色推荐', brief: '请围绕我提供的新品或特色菜素材，制作一条节奏明快的推荐短视频。用细节特写吸引注意，再展示整体呈现和真实用餐场景，结尾引导顾客了解或到店。没有提供的价格、折扣、食材和产品信息不要自行补充。' }
    ],
    hotel: [
      { title: '客房展示 · 沉浸入住', brief: '请为酒店或民宿制作一条有空间沉浸感的宣传片。先展示房间整体，再展示床品、卫浴、窗景和实际设施，最后用真实环境画面收尾并引导咨询。根据素材安排镜头，不虚构房型、设施、价格或评价。' },
      { title: '窗景氛围 · 慢享时光', brief: '请制作一条突出酒店或民宿氛围的短视频。以真实窗景或空间画面开场，慢慢呈现房间细节、光线和公共区域，营造放松、舒适的入住想象。只展示素材中确实存在的景观和设施，不夸大描述。' },
      { title: '周末出行 · 住宿推荐', brief: '请为酒店或民宿制作一条面向出行人群的住宿推荐视频。围绕真实客房、公共空间和周边素材组织内容，清楚呈现实际体验与特色，结尾引导用户咨询。未提供的交通距离、配套、价格和优惠不要编造。' }
    ],
    beauty: [
      { title: '环境展示 · 专业体验', brief: '请为美业门店制作一条高级、真实的体验宣传片。先展示门店环境，再呈现实际服务流程、空间细节和项目场景，突出真实体验。不要编造资质、服务项目、顾客评价或效果承诺。' },
      { title: '服务过程 · 细节呈现', brief: '请根据我上传的真实素材，制作一条展示美业服务过程的短视频。用清晰、有节奏的镜头呈现环境、操作细节和服务过程，保持专业可信，不展示素材中没有的步骤，不承诺未经证实的效果。' },
      { title: '项目介绍 · 到店咨询', brief: '请围绕门店实际提供的项目制作一条介绍视频。先用环境或服务画面吸引注意，再呈现项目相关细节，最后引导顾客到店了解或咨询。项目名称、资质、价格和效果只使用我明确提供的信息。' }
    ],
    retail: [
      { title: '产品卖点 · 质感展示', brief: '请为我提供的商品制作一条突出质感的宣传视频。先展示产品整体，再通过近景呈现外观、材质和真实细节，结合实际使用场景说明特点。不要编造功能、材质、价格或质量认证。' },
      { title: '使用场景 · 生活方式', brief: '请围绕商品真实的使用场景制作一条短视频。通过连贯镜头展示产品外观、使用过程和实际细节，让观众直观理解它适合怎样的场景。只呈现素材和资料能够证明的内容，不夸大功效。' },
      { title: '新品推荐 · 简洁种草', brief: '请为这款商品制作一条简洁、有吸引力的新品推荐视频。用醒目的产品画面开场，依次展示外观细节、真实特点和使用场景，结尾引导用户了解商品。没有提供的价格、折扣、库存和性能信息不要自行编造。' }
    ]
  };
  const extraCopyPresets = {
    food: [
      { title: '烟火气 · 现做现吃', brief: '请用真实素材制作一条有烟火气的餐饮短视频。以真实烹饪、出餐或菜品画面开场，接着展示菜品细节和门店用餐环境，剪辑节奏自然、有食欲，结尾邀请观众到店体验。没有对应素材的制作过程、食材和口味不要虚构。' },
      { title: '朋友聚餐 · 氛围感', brief: '请为餐饮门店制作一条突出聚餐氛围的宣传视频。优先使用真实餐桌、菜品和环境素材，呈现朋友聚餐或日常用餐的场景感，最后自然引导预约或到店。不得虚构包间、容量、服务和优惠信息。' },
      { title: '特色推荐 · 一眼记住', brief: '请从我提供的素材中挑选最有辨识度的菜品或门店特色，制作一条容易记住的短视频。开头快速抓住注意力，中段用特写展示真实细节，结尾留下品牌或门店记忆点。不要自行编造招牌称号、销量和顾客评价。' }
    ],
    hotel: [
      { title: '入住动线 · 一镜沉浸', brief: '请根据真实素材设计一条有连贯动线的酒店或民宿视频，从入口或公共区域自然过渡到客房，再展示房间细节和窗景，让观众像亲自走进空间一样。只呈现实际拍到的区域，不假设未展示的设施。' },
      { title: '细节质感 · 舒适体验', brief: '请制作一条突出住宿细节的短视频，重点展示真实床品、采光、卫浴、家具和空间整洁度。采用柔和、稳定的镜头节奏，营造舒适感，不使用无法由素材证明的夸张形容或承诺。' },
      { title: '空间全貌 · 品牌印象', brief: '请为酒店或民宿制作一条品牌形象短片。用最具代表性的真实空间建立开场，依次呈现客房和公共区域的特色，最后以门店名称或真实品牌信息收尾。未提供的品牌故事、奖项和评价不要编写。' }
    ],
    beauty: [
      { title: '门店探访 · 第一印象', brief: '请制作一条带有探店视角的美业门店短视频。从门头或入口开始，依次展示接待区域、实际服务空间和环境细节，让观众快速了解门店。不要编造地理位置、营业时间、资质或服务项目。' },
      { title: '氛围美学 · 高级感', brief: '请根据门店真实环境和服务素材，制作一条简洁、有美感的品牌短片。通过光线、空间、材质和细节镜头呈现门店风格，画面干净、节奏舒缓，不添加无法证实的效果宣传。' },
      { title: '真实服务 · 信任建立', brief: '请围绕实际服务过程制作一条建立信任感的视频。清楚展示环境、服务准备和素材中真实出现的操作细节，表达专业、细致的服务态度。不要编造顾客反馈、治疗效果或保证性承诺。' }
    ],
    retail: [
      { title: '开箱展示 · 产品亮相', brief: '请为商品制作一条开箱或亮相风格的视频。用产品出现的瞬间吸引注意，再展示外观、包装和细节，最后呈现真实使用场景。只展示素材中实际包含的配件和功能，不虚构配置或性能。' },
      { title: '细节特写 · 做工展示', brief: '请制作一条突出商品细节和做工的短视频。通过多个近景展示真实材质、结构、纹理和设计特点，搭配简洁字幕与平稳运镜。不要根据图片猜测材质、产地、认证或耐用程度。' },
      { title: '送礼场景 · 需求表达', brief: '请根据商品真实特点制作一条礼赠场景推荐视频。展示商品外观、包装和适合的真实使用或赠送场景，表达清晰、自然。不要擅自声称适合特定人群、节日或具有未证实的功效。' }
    ]
  };
  let activeCopyCategory = 'food';
  let copyBatch = 0;
  const copySuggestions = document.getElementById('sn-copy-suggestions');
  const getActiveCopyPresets = () => [...(copyPresets[activeCopyCategory] || []), ...(extraCopyPresets[activeCopyCategory] || [])];
  const renderCopySuggestions = () => {
    if (!copySuggestions) return;
    copySuggestions.replaceChildren();
    const presets = getActiveCopyPresets();
    const start = copyBatch * 3;
    presets.slice(start, start + 3).forEach((preset, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.copySuggestion = String(start + index);
      button.textContent = preset.title;
      copySuggestions.append(button);
    });
    const refreshButton = document.getElementById('sn-copy-refresh');
    if (refreshButton) refreshButton.textContent = copyBatch === 0 ? '↻ 换一批文案（还有更多选择）' : '↻ 再换一批文案';
  };
  renderCopySuggestions();
  document.addEventListener('click', event => {
    const categoryButton = event.target.closest('[data-copy-category]');
    if (categoryButton) {
      activeCopyCategory = categoryButton.dataset.copyCategory;
      copyBatch = 0;
      document.querySelectorAll('[data-copy-category]').forEach(button => {
        button.setAttribute('aria-pressed', String(button === categoryButton));
      });
      renderCopySuggestions();
      return;
    }
    if (event.target.closest('#sn-copy-refresh')) {
      const totalBatches = Math.ceil(getActiveCopyPresets().length / 3);
      copyBatch = (copyBatch + 1) % Math.max(1, totalBatches);
      renderCopySuggestions();
      return;
    }
    const suggestionButton = event.target.closest('[data-copy-suggestion]');
    if (suggestionButton && promptInput) {
      const preset = getActiveCopyPresets()[Number(suggestionButton.dataset.copySuggestion)];
      if (!preset) return;
      promptInput.value = preset.brief;
      promptInput.dispatchEvent(new Event('input', { bubbles: true }));
      promptInput.focus();
      promptInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
      showToast('推荐文案已填入，可以按实际情况修改。', 'success');
    }
  });

  const openSNWorkspace = (focusPrompt = false) => {
    if (!workspace) {
      showToast('SN 导演工作区尚未加载，请刷新页面重试。', 'warning');
      return;
    }
    workspace.hidden = false;
    document.body.classList.add('sn-director-open');
    if (focusPrompt) setTimeout(() => promptInput?.focus(), 80);
  };
  const closeSNWorkspace = () => {
    if (workspace) workspace.hidden = true;
    document.body.classList.remove('sn-director-open');
  };

  document.addEventListener('click', event => {
    const actionButton = event.target.closest('[data-home-action]');
    if (!actionButton) return;
    const action = actionButton.dataset.homeAction;
    if (action === 'editor') {
      openSNWorkspace();
      return;
    }
    if (action === 'projects') {
      document.getElementById('btn-project-library')?.click();
      return;
    }
    openSNWorkspace(action === 'document');
    // Both primary creation and materials access begin with the user's own files.
    // Trigger the picker synchronously inside the original tap for mobile browsers.
    if (action === 'smart' || action === 'materials') fileInput?.click();
    if (action === 'viral') {
      if (promptInput && !promptInput.value.trim()) promptInput.value = '请帮我研究一个适合当前素材的创意方向，提炼故事主题、视觉风格和镜头节奏。只参考创作方法，不复制他人视频内容。';
    }
  });

  document.getElementById('sn-director-back')?.addEventListener('click', closeSNWorkspace);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && workspace && !workspace.hidden) closeSNWorkspace();
  });

  fileInput?.addEventListener('change', () => {
    selectedAssetPreviewUrls.forEach(url => URL.revokeObjectURL(url));
    selectedAssetPreviewUrls = [];
    selectedAssets = Array.from(fileInput.files || [], normalizePickedMediaFile);
    uploadedCloudAssets.clear();
    if (cloudUploadButton) { cloudUploadButton.disabled = !selectedAssets.some(file => /^image\/(jpeg|png|webp)$/i.test(file.type)); cloudUploadButton.textContent = '☁ 同步图片到云端'; }
    if (cloudUploadStatus) cloudUploadStatus.textContent = '素材暂存在本机；确认后可将 JPG、PNG、WebP 图片同步到私有云存储。';
    if (!assetList) return;
    assetList.replaceChildren();
    if (!selectedAssets.length) {
      const empty = document.createElement('p');
      empty.textContent = '还没有添加素材';
      assetList.append(empty);
      return;
    }
    selectedAssets.forEach((file, index) => {
      const item = document.createElement('div');
      item.className = 'sn-director-asset';
      item.style.display = 'flex';
      item.style.alignItems = 'center';
      item.style.gap = '10px';
      const number = document.createElement('b');
      number.textContent = String(index + 1).padStart(2, '0');
      const details = document.createElement('div');
      details.style.display = 'flex';
      details.style.flexDirection = 'column';
      details.style.minWidth = '0';
      const name = document.createElement('span');
      name.textContent = file.name;
      const size = document.createElement('small');
      size.textContent = ' · ' + (file.size / 1024 / 1024).toFixed(1) + ' MB';
      details.append(name, size);

      if (file.type && file.type.startsWith('image/')) {
        const thumbnail = document.createElement('img');
        const previewUrl = URL.createObjectURL(file);
        selectedAssetPreviewUrls.push(previewUrl);
        thumbnail.src = previewUrl;
        thumbnail.alt = file.name;
        thumbnail.loading = 'lazy';
        thumbnail.decoding = 'async';
        thumbnail.style.width = '64px';
        thumbnail.style.height = '64px';
        thumbnail.style.flex = '0 0 64px';
        thumbnail.style.objectFit = 'cover';
        thumbnail.style.borderRadius = '8px';
        thumbnail.style.background = 'rgba(255,255,255,0.08)';
        thumbnail.addEventListener('error', () => {
          thumbnail.replaceWith(Object.assign(document.createElement('span'), { textContent: '图片预览失败' }));
        }, { once: true });
        item.append(number, thumbnail, details);
      } else {
        const mediaType = document.createElement('span');
        mediaType.textContent = file.type && file.type.startsWith('video/') ? '▶ 视频' : '♪ 音频';
        item.append(number, mediaType, details);
      }
      assetList.append(item);
    });
    if (resultPanel) resultPanel.hidden = true;
  });

  const inspirationPrompt = document.getElementById('sn-director-inspiration-prompt');
  const inspirationGenerate = document.getElementById('sn-director-inspiration-generate');
  const inspirationResults = document.getElementById('sn-director-inspiration-results');
  inspirationGenerate?.addEventListener('click', async () => {
    const prompt = inspirationPrompt?.value.trim() || '';
    if (prompt.length < 4) {
      showToast('请先写下想生成的视觉灵感描述。', 'warning');
      inspirationPrompt?.focus();
      return;
    }
    inspirationGenerate.disabled = true;
    inspirationGenerate.textContent = '正在生成参考图…';
    if (inspirationResults) inspirationResults.textContent = '正在请求图片生成服务；生成图只用于灵感参考，不会加入商家真实素材或成片。';
    try {
      const result = await generateAiImage({ prompt, n: 1 });
      if (!inspirationResults) return;
      inspirationResults.replaceChildren();
      result.images.forEach((item, index) => {
        const figure = document.createElement('figure');
        figure.className = 'sn-director-inspiration-image';
        const image = document.createElement('img');
        image.src = item.src;
        image.alt = 'AI 视觉灵感参考图 ' + (index + 1);
        image.loading = 'lazy';
        const caption = document.createElement('figcaption');
        caption.textContent = 'AI 生成参考图 · 不会自动加入成片';
        figure.append(image, caption);
        inspirationResults.append(figure);
      });
      showToast('视觉灵感参考图已生成；它不会替代商家真实商品照片。', 'success', 5500);
    } catch (error) {
      const message = String(error?.message || '图片生成失败').slice(0, 180);
      if (inspirationResults) inspirationResults.textContent = '参考图生成未完成：' + message;
      showToast('图片生成暂不可用：' + message, 'error', 6500);
    } finally {
      inspirationGenerate.disabled = false;
      inspirationGenerate.textContent = '生成视觉灵感参考图';
    }
  });

  const directorAudioInput = document.getElementById('sn-director-audio');
  const directorAudioName = document.getElementById('sn-director-audio-name');
  const directorAudioTranscribe = document.getElementById('sn-director-audio-transcribe');
  let selectedDirectorAudio = null;
  directorAudioInput?.addEventListener('change', () => {
    selectedDirectorAudio = directorAudioInput.files?.[0] || null;
    if (directorAudioName) directorAudioName.textContent = selectedDirectorAudio
      ? selectedDirectorAudio.name + ' · ' + (selectedDirectorAudio.size / 1024 / 1024).toFixed(1) + ' MB'
      : '尚未选择音频';
    if (directorAudioTranscribe) directorAudioTranscribe.disabled = !selectedDirectorAudio;
  });
  directorAudioTranscribe?.addEventListener('click', async () => {
    if (!selectedDirectorAudio) {
      showToast('请先选择一段录音或音频文件。', 'warning');
      return;
    }
    directorAudioTranscribe.disabled = true;
    directorAudioTranscribe.textContent = '正在识别语音…';
    if (directorAudioName) directorAudioName.textContent = '正在上传音频并识别，请稍候…';
    try {
      const result = await transcribeMerchantAudio(selectedDirectorAudio, { language: 'zh' });
      if (promptInput) {
        const existing = promptInput.value.trim();
        promptInput.value = existing ? existing + '\n' + result.text : result.text;
        promptInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (directorAudioName) directorAudioName.textContent = '识别完成，文字已填入创作描述';
      showToast('语音识别完成，已将文字填入创作描述。', 'success', 5000);
    } catch (error) {
      const message = String(error?.message || '语音识别失败').slice(0, 180);
      if (directorAudioName) directorAudioName.textContent = '识别未完成：' + message;
      showToast('语音识别失败：' + message, 'error', 6500);
    } finally {
      directorAudioTranscribe.disabled = !selectedDirectorAudio;
      directorAudioTranscribe.textContent = '识别语音并填入文案';
    }
  });

  cloudUploadButton?.addEventListener('click', async () => {
    const imageFiles = selectedAssets.filter(file => /^image\/(jpeg|png|webp)$/i.test(file.type));
    if (!imageFiles.length) {
      showToast('请先选择 JPG、PNG 或 WebP 图片。', 'warning');
      return;
    }
    if (cloudUploadButton.disabled) return;
    cloudUploadButton.disabled = true;
    if (cloudUploadStatus) cloudUploadStatus.textContent = '正在连接 CloudBase，准备安全上传……';
    let completed = 0;
    try {
      for (const file of imageFiles) {
        if (!uploadedCloudAssets.has(file)) {
          const result = await uploadImageToCloudBase(file, { mode: 'pg', bucketName: 'sn-media' });
          uploadedCloudAssets.set(file, result);
        }
        completed += 1;
        if (cloudUploadStatus) cloudUploadStatus.textContent = '云端同步中：' + completed + '/' + imageFiles.length + ' 张图片';
      }
      if (cloudUploadStatus) cloudUploadStatus.textContent = '云端已就绪：' + completed + ' 张图片已保存到私有存储，可用于后续图生视频。视频生成尚未启动。';
      showToast('图片已同步到 CloudBase 私有存储。', 'success');
    } catch (error) {
      const message = String(error?.message || '未知错误').slice(0, 180);
      if (cloudUploadStatus) cloudUploadStatus.textContent = '云端同步未完成：' + message;
      showToast('云端上传失败：' + message, 'error');
    } finally {
      cloudUploadButton.disabled = !selectedAssets.some(file => /^image\/(jpeg|png|webp)$/i.test(file.type)) || imageFiles.every(file => uploadedCloudAssets.has(file));
      if (cloudUploadButton.disabled && imageFiles.every(file => uploadedCloudAssets.has(file))) {
        cloudUploadButton.textContent = '✓ 图片已同步';
      }
    }
  });

  document.getElementById('sn-director-plan')?.addEventListener('click', () => {
    const brief = promptInput?.value.trim() || '';
    if (!selectedAssets.length && !brief) {
      showToast('先上传一些素材，或告诉 SN 你想创作什么。', 'warning');
      promptInput?.focus();
      return;
    }
    const style = document.getElementById('sn-director-style')?.value || '电影质感';
    const ratio = document.getElementById('sn-director-ratio')?.value || '9:16';
    const usableAssets = selectedAssets.slice(0, 30);
    const shotNames = ['故事开场','主体亮相','细节与质感','空间与氛围','核心卖点','行动引导'];
    const shotDirections = [
      '用最有辨识度的画面建立第一印象；镜头缓慢推进，先抓住观众注意力。',
      '展示主体全貌与关键特征；采用稳定的中景或全景，交代主体与环境关系。',
      '选择纹理、材质、产品细节或服务动作；使用近景和轻微横移强化质感。',
      '通过环境、空间或使用场景建立沉浸感；根据素材决定平移、环绕或景深变化。',
      '围绕用户提供的真实卖点组织画面；避免添加素材和资料中没有的信息。',
      '用品牌、门店或产品的真实信息收尾；如未提供地址和联系方式，不擅自编造。'
    ];
    const count = Math.max(3, Math.min(6, usableAssets.length || 4));
    const shots = Array.from({length:count},(_,i)=>({
      title:shotNames[i],
      direction:shotDirections[i],
      asset:usableAssets[i]?.name || (i===0?'待选择开场素材':'待 SN 视觉分析后分配素材')
    }));
    if (summary) summary.textContent = '创作风格：'+style+' · 画幅：'+ratio+' · 已接收 '+selectedAssets.length+' 个素材。'+(brief?' 已读取你的创作要求。':' 请补充创作要求以进一步细化方案。');
    if (shotList) {
      shotList.replaceChildren();
      shots.forEach((shot,index)=>{
        const card=document.createElement('article');
        card.className='sn-director-shot';
        const number=document.createElement('span');
        number.textContent=String(index+1).padStart(2,'0');
        const content=document.createElement('div');
        const title=document.createElement('strong');
        title.textContent=shot.title;
        const detail=document.createElement('p');
        detail.textContent=shot.asset+' · '+shot.direction;
        content.append(title,detail);
        card.append(number,content);
        shotList.append(card);
      });
    }
    if (resultPanel) {
      resultPanel.hidden=false;
      resultPanel.scrollIntoView({behavior:'smooth',block:'start'});
    }
    const createVideoButton = document.getElementById('sn-director-create-video');
    if (createVideoButton) createVideoButton.hidden = selectedAssets.length === 0;
  });

  document.getElementById('sn-director-create-video')?.addEventListener('click', async event => {
    const button = event.currentTarget;
    if (!selectedAssets.length) {
      showToast('请先添加照片或视频素材，再生成视频。', 'warning');
      return;
    }
    if (!mediaManager || !composition) {
      showToast('视频制作引擎尚未准备好，请刷新页面后重试。', 'error', 7000);
      return;
    }
    button.disabled = true;
    button.textContent = '正在搭建镜头并准备成片…';
    try {
      // Match the director's selected canvas ratio before importing media.
      const ratio = document.getElementById('sn-director-ratio')?.value || '9:16';
      const dimensions = ratio === '16:9' ? [1280, 720] : ratio === '1:1' ? [900, 900] : [720, 1280];
      composition.setDimensions(dimensions[0], dimensions[1]);
      canvasPreview?.resize?.();
      if (exportWidthEl) exportWidthEl.value = String(dimensions[0]);
      if (exportHeightEl) exportHeightEl.value = String(dimensions[1]);
      if (exportFpsEl) exportFpsEl.value = '24';
      if (exportQualityEl) exportQualityEl.value = 'medium';

      const brief = promptInput?.value || '';
      const targetSeconds = [30, 45, 60].includes(Number(document.querySelector('#sn-director-duration')?.value))
        ? Number(document.querySelector('#sn-director-duration').value) : 30;
      const industry = inferMerchantIndustry(brief);
      let shotPlan = getMerchantShotPlan(industry, Math.min(30, selectedAssets.length));
      let selectedFiles = selectedAssets.slice(0, 30);
      let directorResult = { configured: false };
      let visualAnalysis = [];
      try {
        button.textContent = '正在逐张识别门头、环境、商品和细节…';
        const analysis = await analyzeMerchantMedia(selectedFiles, { industry });
        if (Array.isArray(analysis) && analysis.length === selectedFiles.length) {
          visualAnalysis = analysis;
          showToast('素材视觉识别完成：已获得 ' + visualAnalysis.length + ' 条素材理解结果。', 'success', 4500);
        }
      } catch (visionError) {
        console.warn('[SN视觉] 云端素材识别暂不可用，保留原素材并继续本地导演：', visionError);
        showToast('素材视觉识别暂不可用：' + (visionError?.message || '接口暂时不可用') + '。不会丢弃素材，将继续制作。', 'warning', 6500);
      }
      const directorImages = selectedFiles.filter(isStillImageFile);
      if (directorImages.length > 0 && directorImages.length === selectedFiles.length) {
        try {
          button.textContent = '正在读取素材并请求云端 AI 导演…';
          directorResult = await requestMerchantDirectorPlan({
            files: directorImages,
            brief,
            industry,
            duration: targetSeconds,
            ratio,
            referenceNotes: document.querySelector('#xzw-reference-notes')?.value || '',
            visualAnalysis
          });
        } catch (directorError) {
          console.warn('[SN导演] 云端导演暂不可用，继续使用本地导演模板：', directorError);
          showToast('云端导演暂不可用：' + (directorError?.message || '接口暂时不可用') + '。本次使用本地导演方案继续制作。', 'warning', 8000);
        }
      }
      const directorApplied = applyMerchantDirectorPlan({
        result: directorResult,
        fallbackShotPlan: shotPlan,
        assetCount: selectedFiles.length,
        visualAnalysis,
        targetSeconds
      });
      if (directorApplied.qualityReport?.warnings?.length) {
        console.info('[SN导演质检]', directorApplied.qualityReport);
        showToast('导演方案质检提示：' + directorApplied.qualityReport.warnings.slice(0, 2).join('；') + '。继续使用安全制作流程。', 'info', 6500);
      }
      shotPlan = directorApplied.shotPlan;
      if (directorApplied.orderedAssignments?.length === selectedFiles.length) {
        selectedFiles = directorApplied.orderedAssignments.map(item => selectedFiles[item.fileIndex]);
        shotPlan = directorApplied.orderedAssignments.map(item => shotPlan[item.shotIndex]);
      }
      if (directorApplied.applied) {
        showToast('云端导演已完成故事编排：' + shotPlan.length + ' 个镜头将按导演顺序进入时间线。', 'success', 6500);
      }
      const imageEnhancementOptIn = document.getElementById('sn-image-enhance-optin')?.checked === true;
      if (imageEnhancementOptIn) {
        const heroImageIndex = selectedFiles.findIndex(file => String(file?.type || '').startsWith('image/'));
        if (heroImageIndex >= 0) {
          try {
            button.textContent = '正在检查主视觉图片增强能力…';
            const enhancement = await enhanceMerchantHeroImage(selectedFiles[heroImageIndex], { enabled: true });
            if (enhancement.status === 'enhanced') {
              selectedFiles[heroImageIndex] = enhancement.file;
              showToast('首张主视觉照片已完成 2 倍画质增强，并将进入成片。', 'success', 5500);
            } else {
              showToast(enhancement.reason || '图片增强供应商尚未启用，本次保留原图，不会产生图片增强调用。', 'info', 6500);
            }
          } catch (enhancementError) {
            console.warn('[SN画质增强] 主视觉图片增强失败，保留原图继续制作：', enhancementError);
            showToast('图片增强暂不可用，已保留原图继续制作：' + (enhancementError?.message || '服务暂时不可用'), 'warning', 6500);
          }
        }
      }
      // SN automatically generates up to three real AI motion clips for
      // the director's highest-value, story-distinct still-image shots.
      // Generation is serial to avoid exhausting Tencent video-generation capacity.
      try {
        button.textContent = '正在检查 AI 动态镜头服务…';
        const capabilities = await getImageToVideoCapabilities();
        if (!capabilities.available) {
          const readinessReason = capabilities.reason ? '原因：' + capabilities.reason + '。' : '';
          showToast('真实 AI 动态镜头服务暂不可用。' + readinessReason + '本次保留原照片并使用本地运镜，不会把静态运镜标记成 AI 视频。', 'warning', 9000);
        } else {
          const orderedAssignments = selectedFiles.map((file, index) => ({ fileIndex: index, shotIndex: index }));
          const dynamicShots = selectImageToVideoShots({
            files: selectedFiles,
            orderedAssignments,
            shotPlan,
            // Atlas supports the larger five-hero-shot merchant plan; keep the
            // existing Tencent cap while its real-time resource capacity varies.
            maxShots: Math.min(capabilities.provider === 'atlas_cloud' ? 5 : 3, selectedFiles.length)
          });
          let generatedCount = 0;
          let failedCount = 0;
          let visualAuditUnavailable = false;
          let qualityRejectedCount = 0;
          for (let index = 0; index < dynamicShots.length; index += 1) {
            const candidate = dynamicShots[index];
            button.textContent = '正在生成真实动态镜头 ' + (index + 1) + '/' + dynamicShots.length + '…';
            const controller = new AbortController();
            // Remote video jobs may queue under load. Each selected shot gets its
            // own bounded wait; a failed shot never blocks the remaining edit.
            const timeout = setTimeout(() => controller.abort(), 16 * 60 * 1000);
            try {
              const basePrompt = buildImageToVideoPrompt({ shot: candidate.shot, industry });
              let acceptedVideoFile = await generateImageToVideoClip({
                image: candidate.file,
                prompt: basePrompt,
                orientation: ratio === '16:9' ? 'landscape' : 'portrait',
                model: selectVideoModelForShot(candidate.shot, capabilities.models),
                enabled: true,
                capabilities,
                signal: controller.signal
              });
              if (acceptedVideoFile && String(acceptedVideoFile.type).startsWith('video/')) {
                // Visual QC compares the generated clip with the exact source photo.
                // At most one paid correction attempt is allowed for each shot.
                try {
                  button.textContent = '正在检查镜头真实度 ' + (index + 1) + '/' + dynamicShots.length + '…';
                  const firstAudit = await auditGeneratedVideoClip(candidate.file, acceptedVideoFile, candidate.shot, { signal: controller.signal });
                  if (!firstAudit.configured) visualAuditUnavailable = true;
                  if (firstAudit.configured && firstAudit.quality && !firstAudit.quality.pass) {
                    const correction = [
                      firstAudit.quality.retry_prompt,
                      ...(firstAudit.quality.issues || [])
                    ].filter(Boolean).join('；').slice(0, 160);
                    if (correction) {
                      acceptedVideoFile = null;
                      button.textContent = '质检发现问题，正在自动修正一次…';
                      const retryPrompt = buildImageToVideoPrompt({
                        shot: { ...candidate.shot, qualityCorrection: correction },
                        industry
                      });
                      const retryVideoFile = await generateImageToVideoClip({
                        image: candidate.file,
                        prompt: retryPrompt,
                        orientation: ratio === '16:9' ? 'landscape' : 'portrait',
                        model: selectVideoModelForShot(candidate.shot, capabilities.models),
                        enabled: true,
                        capabilities,
                        signal: controller.signal
                      });
                      if (retryVideoFile && String(retryVideoFile.type).startsWith('video/')) {
                        const retryAudit = await auditGeneratedVideoClip(candidate.file, retryVideoFile, candidate.shot, { signal: controller.signal });
                        if (!retryAudit.configured) visualAuditUnavailable = true;
                        if (retryAudit.quality?.pass === true) {
                          acceptedVideoFile = retryVideoFile;
                        } else {
                          // If neither version passes, keep the merchant's original still
                          // rather than silently accepting a visibly defective generated clip.
                          acceptedVideoFile = null;
                          qualityRejectedCount += 1;
                          console.warn('[SN质检] 镜头自动修正一次后仍未通过，保留原照片。', retryAudit.quality);
                        }
                      } else {
                        qualityRejectedCount += 1;
                        acceptedVideoFile = null;
                      }
                    } else {
                      qualityRejectedCount += 1;
                      acceptedVideoFile = null;
                    }
                  }
                } catch (qualityError) {
                  // A missing/unavailable visual judge must not be misreported as a pass.
                  // Keep the generated clip, mark the audit as unavailable in diagnostics.
                  visualAuditUnavailable = true;
                  console.warn('[SN质检] 视觉审核服务暂不可用，保留已生成镜头但标记为未验证：', qualityError);
                }
              }
              if (acceptedVideoFile && String(acceptedVideoFile.type).startsWith('video/')) {
                // The generated MP4 replaces the exact source still before
                // MediaManager imports the timeline, so it is rendered/exported.
                selectedFiles[candidate.fileIndex] = acceptedVideoFile;
                generatedCount += 1;
              } else {
                failedCount += 1;
              }
            } catch (shotError) {
              failedCount += 1;
              console.warn('[SN导演] 第 ' + (candidate.shotIndex + 1) + ' 个 AI 动态镜头失败，保留原照片：', shotError);
            } finally {
              clearTimeout(timeout);
            }
          }
          if (visualAuditUnavailable) showToast('视觉质检服务暂不可用：已生成镜头标记为“未验证”，不会冒充质检通过。', 'warning', 8000);
          if (qualityRejectedCount > 0) showToast(qualityRejectedCount + ' 个动态镜头未通过视觉质检，已保留商家原始照片。', 'warning', 8000);
          if (generatedCount > 0) {
            showToast('已生成 ' + generatedCount + ' 个真实 AI 动态镜头，并已替换对应照片进入时间线。' +
              (failedCount ? '另有 ' + failedCount + ' 个镜头未生成，已保留原照片。' : ''), 'success', 8500);
          } else if (dynamicShots.length) {
            showToast('本次真实 AI 动态镜头未生成成功，已保留全部原照片；不会把本地运镜冒充成 AI 视频。', 'warning', 8500);
          } else {
            showToast('没有找到适合生成动态视频的静态照片，继续使用原始素材。', 'info', 6500);
          }
        }
      } catch (imageMotionError) {
        console.warn('[SN导演] AI动态镜头服务检查失败，保留原照片：', imageMotionError);
        showToast('AI 动态镜头服务暂不可用：' + (imageMotionError?.message || '服务暂时不可用') + '。已保留原照片继续制作。', 'warning', 8500);
      }
      // An empty composition reports a nominal five-second duration. Use the
      // actual last clip end instead, so the first shot starts at zero.
      let cursor = composition.clips.reduce((end, clip) =>
        Math.max(end, Number(clip.startTime || 0) + Number(clip.duration || 0)), 0);
      const sequenceStart = cursor;
      // Never overlap a new ad with clips already present in an existing edit.
      // Source-bounded dissolves are enabled only for a fresh director timeline.
      const allowDirectorDissolves = composition.clips.length === 0;
      let imported = 0;
      let lastVisualClip = null;
      let lastCaptionClip = null;
      let lastShotIndex = -1;
      const narrationLines = [];
      const textTrack = composition.tracks.find(track => track.type === 'text');
      for (let index = 0; index < selectedFiles.length; index += 1) {
        const file = selectedFiles[index];
        button.textContent = '正在制作镜头 ' + (index + 1) + '/' + selectedFiles.length + '…';
        const shot = shotPlan[index] || shotPlan[shotPlan.length - 1] || {};
        const previousShot = lastShotIndex >= 0 ? (shotPlan[lastShotIndex] || {}) : {};
        const previousFile = lastShotIndex >= 0 ? selectedFiles[lastShotIndex] : null;
        const mediaTypeOf = item => String(item?.type || '').startsWith('video/') ? 'video' : 'image';
        const incomingTransition = allowDirectorDissolves && lastVisualClip ? getShotTransitionDuration({
          hasNextShot: true,
          currentShot: previousShot,
          nextShot: shot,
          currentMediaType: mediaTypeOf(previousFile),
          nextMediaType: mediaTypeOf(file),
          currentIsHotelSpatial: /酒店|客房|房间|大厅/.test(String(previousShot.role || '')),
          nextIsHotelSpatial: /酒店|客房|房间|大厅/.test(String(shot.role || ''))
        }) : 0;
        const clipStartTime = Math.max(sequenceStart, cursor - incomingTransition);
        const visualTrackIndex = imported % 2;
        let clip = null;
        try {
          // Alternate between the two visual tracks. This creates a real
          // overlap window for opacity dissolves without extending video
          // source duration or creating black/frozen tails.
          clip = await mediaManager.importFile(file, {
            startTime: clipStartTime,
            trackIndex: visualTrackIndex
          });
        } catch (importError) {
          console.warn('[SN导演] 单个素材导入失败，继续处理其他素材：', file?.name, importError);
          continue;
        }
        if (!clip) continue;
        clip.startTime = clipStartTime;
        imported += 1;
        if (lastVisualClip && incomingTransition > 0) {
          const previousEnd = lastVisualClip.startTime + lastVisualClip.duration;
          const previousFadeStart = Math.max(lastVisualClip.startTime, previousEnd - incomingTransition);
          const previousOpacity = [...(lastVisualClip.keyframes?.opacity || [])]
            .filter(point => point.time < previousFadeStart);
          previousOpacity.push(
            { time: previousFadeStart, value: 1, easing: 'easeInOut' },
            { time: previousEnd, value: 0, easing: 'easeInOut' }
          );
          lastVisualClip.keyframes = { ...(lastVisualClip.keyframes || {}), opacity: previousOpacity };
        }
        lastVisualClip = clip;
        lastShotIndex = index;
        if (shot.narration || shot.caption) narrationLines.push(String(shot.narration || shot.caption).trim());
        // Keep a phone-safe 35-second maximum at 24fps (840 frames).
        const originalDuration = Math.max(0.5, Number(clip.duration) || 3.5);
        const requestedDuration = Number(shot.duration_seconds || shot.seconds);
        const shotDuration = clip.type === 'image' && Number.isFinite(requestedDuration) && requestedDuration > 0
          ? Math.min(12, Math.max(1.5, requestedDuration))
          : Math.min(originalDuration, Number.isFinite(requestedDuration) && requestedDuration > 0
            ? Math.min(12, Math.max(1.5, requestedDuration)) : 3.5);
        clip.duration = shotDuration;
        clip.trimEnd = Math.max(Number(clip.trimStart) || 0, (Number(clip.trimStart) || 0) + shotDuration);
        const fadeIn = Math.min(incomingTransition, shotDuration * 0.4);
        const opacityFrames = [
          { time: clip.startTime, value: fadeIn > 0 ? 0 : 1, easing: 'easeInOut' },
          ...(fadeIn > 0 ? [{ time: clip.startTime + fadeIn, value: 1, easing: 'easeInOut' }] : [])
        ];
        clip.keyframes = { ...(clip.keyframes || {}), opacity: opacityFrames };
        if (clip.type === 'image') {
          // Director photos are full-frame hero shots, not small overlay stickers.
          clip.x = 0;
          clip.y = 0;
          clip.width = composition.width;
          clip.height = composition.height;
          clip.fit = 'cover';
          clip.keyframes = {
            ...getPhotoMotionKeyframes(
              index, composition.width, composition.height, clip.startTime, shotDuration,
              shot.role || '', shot.motion || '', shot.focus || null, shot.shot_size || 'medium'
            ),
            opacity: opacityFrames
          };
        } else if (clip.type === 'video') {
          const scale = Math.min(composition.width / Math.max(1, clip.width), composition.height / Math.max(1, clip.height));
          clip.width = Math.round(clip.width * scale);
          clip.height = Math.round(clip.height * scale);
          clip.x = Math.round((composition.width - clip.width) / 2);
          clip.y = Math.round((composition.height - clip.height) / 2);
          clip.fit = 'cover';
        }
        if (textTrack && shot.caption) {
          lastCaptionClip = composition.addClip({
            trackId: textTrack.id, type: 'text', name: '导演字幕 ' + (index + 1),
            text: shot.caption, startTime: clip.startTime, duration: shotDuration,
            x: Math.round(composition.width * 0.07), y: Math.round(composition.height * 0.82),
            width: Math.round(composition.width * 0.86), height: Math.round(composition.height * 0.12),
            fontSize: Math.max(28, Math.round(composition.width * 0.052)),
            fontFamily: 'sans-serif', fontWeight: 'bold', color: '#ffffff',
            bgColor: 'transparent', textAlign: 'center'
          });
        }
        cursor = clip.startTime + shotDuration;
      }
      if (!imported) throw new Error('没有素材成功进入时间线。请尝试使用 JPG、PNG 或 MP4 素材。');
      // Prefer the remote Mandarin AI voice. In the native Android app,
      // fall back to the phone's Chinese system TTS without any API call.
      let narrationAdded = false;
      if (!narrationLines.length) {
        throw new Error('导演没有生成可用的中文旁白文案，请重新生成镜头方案。');
      }
      try {
        button.textContent = '正在生成中文导演旁白…';
        const narration = ('今天带你看看。' + narrationLines.slice(0, imported).join('。') + '。欢迎了解更多。').slice(0, 560);
        const voiceResult = await synthesizeMerchantNarration({
          text: narration,
          remoteConfigured: isRemoteTtsConfigured(),
          remoteHealth: checkRemoteTtsHealth,
          remoteVoices: getRemoteTtsVoiceCatalog,
          remoteSynthesize: async ({ text, voice, signal }) =>
            synthesizeMerchantVoice({ text, voice, signal }),
          androidAvailable: isAndroidSystemTtsAvailable(),
          androidStatus: getAndroidSystemTtsStatus,
          androidSynthesize: synthesizeWithAndroidSystemTts
        });
        const audioBlob = voiceResult.audio;
        const audioType = audioBlob.type.toLowerCase().includes('wav') ? 'audio/wav' : 'audio/mpeg';
        const audioExtension = audioType === 'audio/wav' ? 'wav' : 'mp3';
        const voiceFile = new File([audioBlob], 'SN-普通话导演旁白.' + audioExtension, { type: audioType });
        const voiceClip = await mediaManager.importFile(voiceFile, { startTime: sequenceStart, trackIndex: 5 });
        if (!voiceClip || voiceClip.type !== 'audio') throw new Error('旁白音频未能加入时间线');
        voiceClip.volume = 0.95;
        voiceClip.loop = false;
        narrationAdded = true;
        if (voiceResult.mode === 'android_system') {
          showToast('已使用手机系统中文语音生成旁白' + (voiceResult.offline ? '（离线可用）' : '（可能需要网络）') + '。这不是云端 AI 音色。', 'info', 6500);
        } else {
          showToast('云端中文 AI 配音已加入时间线。', 'success', 4500);
        }
        // Hold the final real photo for the remainder of a longer spoken CTA.
        const visualEnd = cursor;
        const voiceEnd = sequenceStart + voiceClip.duration;
        if (voiceEnd > visualEnd && lastVisualClip) {
          const extra = voiceEnd - visualEnd;
          lastVisualClip.duration += extra;
          lastVisualClip.trimEnd = (Number(lastVisualClip.trimStart) || 0) + lastVisualClip.duration;
          if (lastVisualClip.type === 'image') {
            const shot = shotPlan[lastShotIndex] || {};
            lastVisualClip.keyframes = getPhotoMotionKeyframes(
              lastShotIndex, composition.width, composition.height, lastVisualClip.startTime,
              lastVisualClip.duration, shot.role || '', shot.motion || '', shot.focus || null, shot.shot_size || 'medium'
            );
          }
          if (lastCaptionClip) lastCaptionClip.duration += extra;
          cursor = voiceEnd;
        }
      } catch (voiceError) {
        console.warn('[SN导演] 中文旁白生成失败，停止自动成片：', voiceError);
        showToast('中文旁白生成失败，已停止成片：' + (voiceError?.message || '请检查手机语音服务或云端配音服务'), 'error', 8500);
        throw new Error('中文人声旁白未能成功生成或加入时间线，已停止自动成片，避免交付无旁白视频：' + (voiceError?.message || '未知配音错误'));
      }

      // Prefer a configured, license-verified remote original-music provider;
      // otherwise retain the existing local original-score generator.
      let directorMusicAdded = false;
      try {
        const actualDuration = Math.max(5, Math.min(180, cursor - sequenceStart));
        const storyBeats = shotPlan.slice(0, imported).map((shot, index) => ({
          role: shot.role || '', story_beat: shot.story_beat || '',
          start: sequenceStart + index * 3.5, duration: Math.min(3.5, actualDuration)
        }));
        let musicFile = null;
        try {
          button.textContent = '正在检查原创配乐接口…';
          musicFile = await generateMerchantMusic({
            industry, durationSeconds: actualDuration,
            mood: '商业宣传片配乐，按开场吸引、卖点展示、细节证明和结尾行动引导安排情绪',
          });
          if (musicFile) showToast('已取得带明确商用授权信息的原创配乐。', 'success', 4500);
        } catch (remoteMusicError) {
          console.warn('[SN配乐] 远程原创配乐不可用，回退本地原创配乐：', remoteMusicError);
        }
        if (!musicFile) {
          musicFile = await createDefaultMusicFile({
            industry, storyBeats, durationSeconds: actualDuration
          });
        }
        if (musicFile) {
          const musicClip = await mediaManager.importFile(musicFile, { startTime: sequenceStart });
          if (musicClip) {
            musicClip.volume = 0.18;
            directorMusicAdded = true;
          }
        }
      } catch (musicError) {
        console.warn('[SN导演] 本地原创配乐生成失败：', musicError);
      }
      // Never report a merchant video as successfully exported when neither
      // narration nor music actually made it onto the timeline. The previous
      // behavior could silently produce a video-only MP4 with no audio stream.
      const hasDirectorAudioTrack = composition.clips.some(clip => {
        if (clip.type !== 'audio' || !(clip.file || clip.src)) return false;
        const track = composition.getTrack(clip.trackId);
        return !(track && (track.muted || !track.visible)) && (clip.volume ?? 1) > 0;
      });
      if (!narrationAdded || !directorMusicAdded || !hasDirectorAudioTrack) {
        throw new Error('中文人声和背景音乐必须都成功加入时间线，才允许生成商家成片。当前状态：人声 ' +
          (narrationAdded ? '已加入' : '缺失') + '，音乐 ' + (directorMusicAdded ? '已加入' : '缺失') +
          '。已停止导出，避免生成缺少声音的成片。');
      }
      onCompositionChanged();
      // Keep the user inside SN Director while the editor renders in the
      // background. Hiding this workspace here exposed the legacy timeline
      // and made the automatic workflow look as if it had abandoned SN.
      workspace.hidden = false;
      document.body.classList.add('sn-director-open');
      showToast('导演镜头已编排：' + imported + ' 个素材，' + (narrationAdded ? '已加入中文人声、' : '') + '正在 SN 导演工作区渲染 MP4 成片。', 'success', 5500);
      await handleExport();
    } catch (error) {
      console.error('SN director video creation failed:', error);
      showToast('生成视频失败：' + (error?.message || '素材导入失败'), 'error', 9000);
    } finally {
      button.disabled = false;
      button.textContent = '▶ 使用这些素材生成视频';
    }
  });

  document.addEventListener('click', event => {
    const caseButton = event.target.closest('[data-home-case]');
    if (!caseButton) return;
    const caseBrief = {
      hotel: '为酒店或民宿制作一条有空间沉浸感的宣传片。先建立空间印象，再展示客房细节、窗景和公共区域，最后以真实品牌信息收尾。不要编造设施、价格、评价或优惠。',
      food: '为餐饮门店制作一条有食欲、有节奏的宣传片。先用最有吸引力的菜品画面开场，再展示制作细节、用餐环境和真实特色，最后引导到店或咨询。不要编造价格、折扣或食材信息。',
      beauty: '为美业服务制作一条高级、真实的体验宣传片。展示环境、服务细节和实际项目，强调真实体验，不编造资质、效果承诺或优惠。',
      retail: '为商品制作一条突出质感和使用场景的宣传片。展示外观、细节、实际功能和真实消费场景，不编造价格、库存、折扣或产品功效。'
    };
    openSNWorkspace(true);
    if (promptInput) promptInput.value = caseBrief[caseButton.dataset.homeCase] || '';
    const styleSelect = document.getElementById('sn-director-style');
    if (styleSelect && caseButton.dataset.style) {
      const styleMap = {'高级质感':'高级商业广告','真实探店':'真实探店','活泼种草':'活泼种草','促销转化':'高级商业广告'};
      styleSelect.value = styleMap[caseButton.dataset.style] || '电影质感';
    }
  });

  // Link intake MVP: recognize supported share-link domains and prepare a
  // transparent creative-analysis brief. This does not fetch or download videos.
  const referenceSubmit = document.getElementById('xh-reference-submit');
  if (referenceSubmit) {
    referenceSubmit.addEventListener('click', () => {
      const urlInput = document.getElementById('xh-reference-url');
      const notesInput = document.getElementById('xh-reference-notes');
      const rawUrl = (urlInput?.value || '').trim();
      if (!rawUrl) {
        showToast('请先粘贴抖音或小红书的视频分享链接。', 'warning');
        urlInput?.focus();
        return;
      }
      let parsed;
      try {
        parsed = new URL(rawUrl);
      } catch (_) {
        showToast('链接格式不正确，请粘贴完整分享链接。', 'warning');
        urlInput?.focus();
        return;
      }
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        showToast('目前只支持 http 或 https 分享链接。', 'warning');
        return;
      }
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const isDouyin = ['douyin.com', 'iesdouyin.com', 'v.douyin.com'].some(domain => host === domain || host.endsWith('.' + domain));
      const isXhs = ['xiaohongshu.com', 'xhslink.com', 'xhslink.cn'].some(domain => host === domain || host.endsWith('.' + domain));
      if (!isDouyin && !isXhs) {
        showToast('暂时只识别抖音和小红书分享链接，请检查链接来源。', 'warning');
        return;
      }
      const platform = isDouyin ? '抖音' : '小红书';
      const notes = (notesInput?.value || '').trim();
      const brief = [
        '请参考以下' + platform + '视频链接，帮我设计一条原创的商家宣传视频方案。',
        '参考链接：' + rawUrl,
        notes ? '用户补充的标题、文案或观察：' + notes : '目前没有提供视频标题或文案。请先提示我补充视频截图、字幕/文案，或上传本人有权使用的视频素材，再进行具体拆解。',
        '',
        '请按以下维度拆解：1. 前3秒开头钩子；2. 内容结构与镜头顺序；3. 字幕与文案节奏；4. 情绪/氛围与转场方式；5. 商家卖点呈现；6. 结尾行动引导。',
        '然后将其转化为适合我自己店铺的原创脚本和镜头清单。只借鉴创作结构与风格，不复制原视频画面、音乐、文字表达或他人肖像；不得编造店铺价格、服务、资质、效果和优惠。',
        '',
        '重要：当前系统尚未自动读取该链接的视频内容。请基于我实际补充的素材分析，不要假装已经观看了链接。'
      ].join('\n');
      const modal = document.getElementById('xiaozhi-workflow');
      const copy = document.getElementById('xzw-copy');
      if (!modal || !copy) {
        showToast('制作工作台暂时不可用，请稍后再试。', 'warning');
        return;
      }
      modal.classList.add('open');
      copy.value = brief;
      copy.dispatchEvent(new Event('input', { bubbles: true }));
      // Hand the validated share URL to the local reference-video study room.
      // This only preserves context and offers a safe link-out; it does not scrape the platform.
      const referenceStudio = document.getElementById('xzw-reference-studio');
      referenceStudio?.dispatchEvent(new CustomEvent('xiaozhi:reference-link', {
        bubbles: false,
        detail: { url: rawUrl, platform, notes }
      }));
      document.getElementById('xzw-make-script')?.click();
      if (referenceStudio) {
        referenceStudio.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        document.getElementById('xzw-shop')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      showToast('已关联' + platform + '分享链接。可打开原视频观察，或上传有权使用的参考视频提取关键画面；当前不会自动抓取原视频。', 'success', 8000);
    });
  }

  // Search filters the bundled starter cases locally; it does not pretend to
  // search Douyin, Xiaohongshu, or a live external trend feed.
  const caseSearch = document.getElementById('xh-case-search');
  if (caseSearch) {
    caseSearch.addEventListener('input', () => {
      const query = caseSearch.value.trim().toLowerCase();
      const cards = [...document.querySelectorAll('#xh-case-grid [data-home-case]')];
      let visible = 0;
      cards.forEach(card => {
        const matches = !query || card.textContent.toLowerCase().includes(query) ||
          String(card.dataset.industry || '').toLowerCase().includes(query);
        card.hidden = !matches;
        if (matches) visible += 1;
      });
      const empty = document.getElementById('xh-case-empty');
      if (empty) empty.style.display = visible ? 'none' : 'block';
    });
  }
}

// --- Initialization ---
async function initApp() {
  document.body.classList.add('home-mode');
  bindHomeDashboard();
  store = createDefaultStore();
  composition = new Composition(1920, 1080);

  // 1. Media Manager
  mediaManager = new MediaManager(composition, () => onCompositionChanged(), onMediaUrlRegistered, store);

  // 2. Clipboard Manager
  clipboardManager = new ClipboardManager(
    composition,
    () => canvasPreview ? canvasPreview.currentTime : 0,
    () => onCompositionChanged(),
    onMediaUrlRegistered
  );

  // 3. Context Menu
  contextMenu = new ContextMenu({
    composition: composition,
    getPlayheadTime: () => canvasPreview ? canvasPreview.currentTime : 0,
    onCompositionChanged: () => onCompositionChanged(),
    clipboardManager: clipboardManager,
    onMediaUrlRegistered: onMediaUrlRegistered
  });

  // 4. Canvas Preview Renderer
  canvasPreview = new CanvasPreview({
    canvas: previewCanvasEl,
    composition: composition,
    onSelectClip: (clipId) => onCompositionChanged(),
    onChangeClipTransform: (clip) => {
      propertiesPanel.render();
    },
    onCommitClipTransform: () => onCompositionChanged(),
    onContextMenu: (x, y, clipId) => {
      contextMenu.show(x, y, clipId);
    }
  });

  // 5. Multi-Track Timeline
  multiTimeline = new MultiTimeline({
    container: timelineContainerEl,
    composition: composition,
    store: store,
    onSeek: (targetTime) => {
      seekTo(targetTime);
    },
    onSelectClip: (clipId) => onCompositionChanged(),
    onChangeClipTime: (clip) => {
      propertiesPanel.render();
      canvasPreview.render();
    },
    onCommitClipTime: () => onCompositionChanged(),
    onContextMenu: (x, y, clipId, clickTime) => {
      contextMenu.show(x, y, clipId, clickTime);
    }
  });

  // 6. Properties Panel
  propertiesPanel = new PropertiesPanel(
    propertiesContainerEl,
    composition,
    () => onCompositionChanged(),
    onMediaUrlRegistered,
    store
  );

  // 7. Toolbar
  toolbar = new Toolbar({
    onTogglePlay: togglePlay,
    onPause: pause,
    onStop: stop,
    onReversePlayback: () => setPlaybackRate(-1),
    onForwardPlayback: () => setPlaybackRate(1),
    onUndo: () => { if (composition.undo()) onCompositionChanged(); },
    onRedo: () => { if (composition.redo()) onCompositionChanged(); },
    onSplit: () => {
      const clip = composition.getSelectedClip();
      if (clip && contextMenu) contextMenu.splitClipAtTime(clip, canvasPreview.currentTime);
    },
    onDelete: () => clipboardManager.deleteSelected(),
    onExport: handleExport,
    onCopy: () => clipboardManager.copy(),
    onPaste: () => clipboardManager.paste(),
    onDuplicate: () => clipboardManager.duplicate(),
    onSetInPoint: setInPoint,
    onSetOutPoint: setOutPoint,
    onSeek: (t) => seekTo(t),
    onNudgeSeek: (delta) => seekTo((canvasPreview?.currentTime || 0) + delta),
    getDuration: () => composition.duration
  });

  bindControls();
  bindDropHandlers();
  window.addEventListener('beforeunload', event => {
    if (!shouldWarnBeforeProjectExit({
      dirty: localAutosaveDirty,
      timerActive: Boolean(localAutosaveTimer),
      inProgress: localAutosaveInProgress,
      pendingCount: localAutosavePendingCount
    })) return;
    // The browser may terminate async IndexedDB writes during navigation.
    // Ask the user to stay so the visible save status can finish first.
    event.preventDefault();
    event.returnValue = '';
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && localRestoreComplete) {
      if (localAutosaveTimer) clearTimeout(localAutosaveTimer);
      localAutosaveTimer = null;
      saveCurrentProjectLocally();
    }
  });
  // Load the large FFmpeg WASM engine only when the user exports, preserving phone memory during editing.
  onCompositionChanged();
  updateHeaderProjectName();
  initSubtitleStudio({ composition, onCompositionChanged });

  await restoreLastLocalProject();
  applyDeviceExportDefaults();
  localRestoreComplete = true;
  onCompositionChanged();
}

function applyDeviceExportDefaults() {
  const isMobile = (typeof navigator !== 'undefined' && Number(navigator.maxTouchPoints || 0) > 1) ||
    (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 900px)').matches);
  if (!isMobile) return;

  const sourceWidth = Math.max(2, Number(composition.width) || 720);
  const sourceHeight = Math.max(2, Number(composition.height) || 1280);
  const scale = Math.min(1, 1280 / Math.max(sourceWidth, sourceHeight));
  const evenDimension = value => Math.max(2, Math.floor(value / 2) * 2);

  if (exportWidthEl) exportWidthEl.value = String(evenDimension(sourceWidth * scale));
  if (exportHeightEl) exportHeightEl.value = String(evenDimension(sourceHeight * scale));
  if (exportFpsEl) exportFpsEl.value = '24';
  if (exportQualityEl) exportQualityEl.value = 'medium';
}

function onMediaUrlRegistered(clipId, objectUrl) {
  if (objectUrl) mediaUrlRegistry.set(clipId, objectUrl);
  else mediaUrlRegistry.delete(clipId);
}

// Release all temporary media URLs before replacing or rolling back a composition.
function releaseMediaUrls() {
  // Prevent a slow file read from inserting old-project media after a project switch.
  mediaManager?.cancelPendingImports?.();
  for (const url of mediaUrlRegistry.values()) {
    try { revokeProxy(url); } catch (_) {}
    try { URL.revokeObjectURL(url); } catch (_) {}
  }
  mediaUrlRegistry.clear();
}

function onCompositionChanged() {
  if (
    canvasPreview.canvas.width === 0 ||
    canvasPreview.canvas.height === 0 ||
    canvasPreview.lastCompWidth !== composition.width ||
    canvasPreview.lastCompHeight !== composition.height
  ) {
    canvasPreview.resize();
    canvasPreview.lastCompWidth = composition.width;
    canvasPreview.lastCompHeight = composition.height;
  }

  canvasPreview.markNeedsRender();
  multiTimeline.render();
  propertiesPanel.render();
  updatePreviewResolutionBadge();
  updateTimeDisplay();
  updateUndoRedoButtons();
  toolbar?.setPlaying(isPlaying);
  scheduleLocalAutosave();
}

function updateHeaderProjectName(name = '新建视频项目') {
  activeProjectName = name;
  if (headerFilenameEl) headerFilenameEl.textContent = name;
}

function updatePreviewResolutionBadge() {
  if (previewBadgeEl) {
    previewBadgeEl.textContent = `${composition.width}×${composition.height}`;
  }
  if (previewRatioSelectEl) {
    const ratio = getAspectRatioPreset(composition.width, composition.height);
    previewRatioSelectEl.value = ratio;
  }
}

function getAspectRatioPreset(width, height) {
  const r = width / height;
  if (Math.abs(r - 16 / 9) < 0.02) return '16:9';
  if (Math.abs(r - 9 / 16) < 0.02) return '9:16';
  if (Math.abs(r - 1) < 0.02) return '1:1';
  if (Math.abs(r - 4 / 5) < 0.02) return '4:5';
  if (Math.abs(r - 4 / 3) < 0.02) return '4:3';
  if (Math.abs(r - 21 / 9) < 0.02) return '21:9';
  return 'custom';
}

function getPresetDimensions(presetKey, currentWidth, currentHeight) {
  const presets = {
    '16:9': 16 / 9,
    '9:16': 9 / 16,
    '1:1': 1,
    '4:5': 4 / 5,
    '4:3': 4 / 3,
    '21:9': 21 / 9,
  };
  const ratio = presets[presetKey];
  if (!ratio) return { width: currentWidth, height: currentHeight };
  const area = currentWidth * currentHeight;
  const height = Math.round(Math.sqrt(area / ratio));
  const width = Math.round(height * ratio);
  return { width, height };
}

function seekTo(targetTime, playing = false) {
  const t = clamp(targetTime, 0, composition.duration);
  canvasPreview.setCurrentTime(t);
  multiTimeline.setCurrentTime(t);
  updateTimeDisplay();
  syncActiveMedia(t, playing);
}

function resizePreviewOnce() {
  if (!canvasPreview) return;
  if (
    canvasPreview.lastCompWidth !== composition.width ||
    canvasPreview.lastCompHeight !== composition.height
  ) {
    canvasPreview.resize();
    canvasPreview.lastCompWidth = composition.width;
    canvasPreview.lastCompHeight = composition.height;
  }
}

function updateTimeDisplay() {
  const current = canvasPreview.currentTime;
  const total = composition.duration;

  if (ctrlTimeEl) ctrlTimeEl.textContent = formatTime(current);
  if (previewTimeEl) previewTimeEl.textContent = `${formatTime(current)} / ${formatTime(total)}`;
}

function updateUndoRedoButtons() {
  if (btnUndo) btnUndo.disabled = !composition.canUndo();
  if (btnRedo) btnRedo.disabled = !composition.canRedo();
  toolbar?.set撤销重做?.(composition.canUndo(), composition.canRedo());
}

function syncActiveMedia(time, playing) {
  for (const clip of composition.clips) {
    if (!clip.element || (clip.type !== 'video' && clip.type !== 'audio')) continue;

    const element = clip.element;
    const track = composition.getTrack(clip.trackId);
    const state = getClipPlaybackState(
      clip,
      time,
      Number.isFinite(element.duration) && element.duration > 0 ? element.duration : Infinity
    );

    // Use Web Audio for the editor's 0..150% gain range; fall back to native 0..100%.
    if (liveAudioMixer.connect(element)) {
      element.volume = 1;
      liveAudioMixer.setGain(element, state.volume);
    } else {
      element.volume = getMediaElementVolume(state.volume);
    }
    element.muted = !isTrackAudioEnabled(track);
    // Native looping is safe only when the selected source range is the
    // complete media file. Trimmed loops are wrapped against sourceTime above.
    const mediaDuration = Number.isFinite(element.duration) ? element.duration : 0;
    const trimStart = Math.max(0, Number(clip.trimStart) || 0);
    const trimEnd = Number.isFinite(Number(clip.trimEnd)) ? Number(clip.trimEnd) : mediaDuration;
    element.loop = state.loop && trimStart <= 0.001 && trimEnd >= mediaDuration - 0.05 && mediaDuration > 0;

    if (!state.active || state.sourceEnded) {
      if (!element.paused) element.pause();
      if (state.sourceEnded && !state.loop) {
        const safeEnd = Number.isFinite(element.duration) && element.duration > 0
          ? Math.min(element.duration, Math.max(0, Number(clip.trimEnd) || element.duration))
          : state.sourceTime;
        if (Math.abs(element.currentTime - safeEnd) > 0.05) element.currentTime = safeEnd;
      }
      continue;
    }

    const threshold = playing
      ? (clip.type === 'audio' ? 0.12 : 0.3)
      : 0.04;
    if (Number.isFinite(state.sourceTime) && Math.abs(element.currentTime - state.sourceTime) > threshold) {
      try { element.currentTime = state.sourceTime; } catch { /* metadata may still be loading */ }
    }

    if (playing) {
      element.playbackRate = Math.abs(playbackRate);
      if (element.paused) element.play().catch(() => {});
    } else if (!element.paused) {
      element.pause();
    }
  }
}

function togglePlay() {
  if (isPlaying) {
    pause();
  } else {
    play();
  }
}

function setPlaybackRate(rate) {
  playbackRate = rate;
  if (!isPlaying) {
    play();
  }
}

function play() {
  if (isPlaying) return;
  // Resume inside the play gesture so mobile browsers can unlock audio output.
  liveAudioMixer.resume().catch(() => {});
  isPlaying = true;
  if (canvasPreview) canvasPreview.setIsPlaying(true);
  lastPlayTimestamp = performance.now();

  syncActiveMedia(canvasPreview.currentTime, true);

  const playIcon = document.getElementById('ctrl-play-icon');
  if (playIcon) {
    playIcon.innerHTML = '<rect x="6" y="4" width="4" height="16" fill="currentColor"/><rect x="14" y="4" width="4" height="16" fill="currentColor"/>';
  }
  toolbar?.setPlaying(true);

  const loop = (now) => {
    if (!isPlaying) return;
    const dt = ((now - lastPlayTimestamp) / 1000) * playbackRate;
    lastPlayTimestamp = now;

    let nextTime = canvasPreview.currentTime + dt;
    const totalDur = composition.duration;

    // Loop between in/out points if they are set
    if (outPoint > inPoint) {
      if (nextTime > outPoint) nextTime = inPoint;
      if (nextTime < inPoint && dt < 0) nextTime = outPoint;
    }

    if (nextTime >= totalDur) {
      nextTime = totalDur;
      pause();
    } else if (nextTime < 0) {
      nextTime = 0;
      pause();
    }

    canvasPreview.setCurrentTime(nextTime);
    multiTimeline.setCurrentTime(nextTime);
    updateTimeDisplay();
    syncActiveMedia(nextTime, true);

    playAnimFrameId = requestAnimationFrame(loop);
  };

  playAnimFrameId = requestAnimationFrame(loop);
}

function pause() {
  if (!isPlaying) return;
  isPlaying = false;
  playbackRate = 1;
  if (canvasPreview) canvasPreview.setIsPlaying(false);
  if (playAnimFrameId) cancelAnimationFrame(playAnimFrameId);

  syncActiveMedia(canvasPreview.currentTime, false);

  const playIcon = document.getElementById('ctrl-play-icon');
  if (playIcon) {
    playIcon.innerHTML = '<polygon points="5 3 19 12 5 21 5 3"/>';
  }
  toolbar?.setPlaying(false);
}

function stop() {
  pause();
  seekTo(inPoint || 0);
}

function setInPoint() {
  inPoint = canvasPreview.currentTime;
  showToast(`已设置入点： ${formatTime(inPoint)}`, 'info');
}

function setOutPoint() {
  outPoint = canvasPreview.currentTime;
  showToast(`已设置出点： ${formatTime(outPoint)}`, 'info');
}

// --- Event Controls Binding ---
function bindControls() {
  if (ctrlPlayBtn) ctrlPlayBtn.addEventListener('click', togglePlay);
  if (ctrlStopBtn) ctrlStopBtn.addEventListener('click', stop);

  document.getElementById('add-video-btn')?.addEventListener('click', () => mediaManager.addVideo());
  document.getElementById('add-image-btn')?.addEventListener('click', () => mediaManager.addImage());
  document.getElementById('add-text-btn')?.addEventListener('click', () => {
    const textVal = prompt('Enter text for overlay:', 'Title Overlay');
    if (textVal) mediaManager.addText(textVal);
  });
  document.getElementById('add-audio-btn')?.addEventListener('click', () => mediaManager.addAudio());

  const btnNewProject = document.getElementById('btn-new-project');
  const btnSaveProject = document.getElementById('btn-save-project');
  const btnLoadProject = document.getElementById('btn-load-project');
  const projectLibrary = document.getElementById('project-library');
  document.getElementById('btn-project-library')?.addEventListener('click', () => {
    projectLibrary?.removeAttribute('hidden');
    renderProjectLibrary();
  });
  document.getElementById('project-library-close')?.addEventListener('click', () => projectLibrary?.setAttribute('hidden', ''));
  projectLibrary?.addEventListener('click', event => {
    if (event.target === projectLibrary) projectLibrary.setAttribute('hidden', '');
  });
  document.getElementById('project-save-copy')?.addEventListener('click', saveAsNewLocalProject);
  document.getElementById('project-export-bundle')?.addEventListener('click', exportCurrentProjectBundle);
  const projectBundleInput = document.getElementById('project-bundle-input');
  document.getElementById('project-import-bundle')?.addEventListener('click', () => projectBundleInput?.click());
  projectBundleInput?.addEventListener('change', () => {
    const file = projectBundleInput.files?.[0];
    if (file) importProjectBundleFile(file);
    projectBundleInput.value = '';
  });
  const loadProjectInput = document.getElementById('load-project-input');

  if (btnNewProject) btnNewProject.addEventListener('click', () => window.newProject?.());
  if (btnSaveProject) btnSaveProject.addEventListener('click', () => window.saveProject?.());
  if (btnLoadProject && loadProjectInput) {
    btnLoadProject.addEventListener('click', () => loadProjectInput.click());
    loadProjectInput.addEventListener('change', () => {
      if (loadProjectInput.files && loadProjectInput.files[0]) {
        window.loadProject?.(loadProjectInput.files[0]);
      }
      loadProjectInput.value = '';
    });
  }

  if (btnCopy) btnCopy.addEventListener('click', () => clipboardManager.copy());
  if (btnPaste) btnPaste.addEventListener('click', () => clipboardManager.paste());
  if (btnDuplicate) btnDuplicate.addEventListener('click', () => clipboardManager.duplicate());
  if (btnDelete) btnDelete.addEventListener('click', () => clipboardManager.deleteSelected());

  if (btnUndo) btnUndo.addEventListener('click', () => { if (composition.undo()) onCompositionChanged(); });
  if (btnRedo) btnRedo.addEventListener('click', () => { if (composition.redo()) onCompositionChanged(); });

  if (zoomInBtn) zoomInBtn.addEventListener('click', () => {
    multiTimeline.setZoom(multiTimeline.zoomLevel + 0.5);
    if (zoomLevelEl) zoomLevelEl.textContent = `${Math.round(multiTimeline.zoomLevel * 100)}%`;
  });
  if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => {
    multiTimeline.setZoom(multiTimeline.zoomLevel - 0.5);
    if (zoomLevelEl) zoomLevelEl.textContent = `${Math.round(multiTimeline.zoomLevel * 100)}%`;
  });


  if (previewRatioSelectEl) {
    previewRatioSelectEl.addEventListener('change', () => {
      const preset = previewRatioSelectEl.value;
      if (preset === 'custom') return;
      const dims = getPresetDimensions(preset, composition.width, composition.height);
      composition.setDimensions(dims.width, dims.height);
      // Keep the actual MP4 output in the selected canvas ratio. Otherwise a
      // portrait preview can silently export with the previous landscape size.
      if (exportWidthEl) exportWidthEl.value = String(dims.width);
      if (exportHeightEl) exportHeightEl.value = String(dims.height);
      onCompositionChanged();
    });
  }

  initSidebarResizer();
}

function initSidebarResizer() {
  const resizer = document.getElementById('sidebar-resizer');
  const sidebar = document.querySelector('.editor-sidebar');
  if (!resizer || !sidebar) return;

  let isResizing = false;
  let startX = 0;
  let startWidth = 0;

  resizer.addEventListener('pointerdown', (e) => {
    isResizing = true;
    startX = e.clientX;
    startWidth = sidebar.getBoundingClientRect().width;
    resizer.setPointerCapture(e.pointerId);
    resizer.classList.add('resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  });

  resizer.addEventListener('pointermove', (e) => {
    if (!isResizing) return;
    const delta = e.clientX - startX;
    const newWidth = Math.max(220, Math.min(window.innerWidth * 0.4, startWidth - delta));
    sidebar.style.width = `${newWidth}px`;
    document.documentElement.style.setProperty('--sidebar-w', `${newWidth}px`);
  });

  const endResize = (e) => {
    if (!isResizing) return;
    isResizing = false;
    try { resizer.releasePointerCapture(e?.pointerId); } catch (_) {}
    resizer.classList.remove('resizing');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  };

  resizer.addEventListener('pointerup', endResize);
  resizer.addEventListener('pointercancel', endResize);
}

function bindDropHandlers() {
  const handleFiles = async (files, e) => {
    if (!files || files.length === 0) return;

    const rect = timelineContainerEl.getBoundingClientRect();
    const dropX = e.clientX - rect.left + timelineContainerEl.scrollLeft;
    const pps = multiTimeline.pxPerSec * multiTimeline.zoomLevel;
    const dropTime = Math.max(0, dropX / pps);
    const dropY = e.clientY - rect.top + timelineContainerEl.scrollTop;
    const trackIndex = Math.floor(dropY / 34);

    for (const file of files) {
      await mediaManager.importFile(file, { startTime: dropTime, trackIndex });
    }

    onCompositionChanged();
  };

  multiTimeline.onDropFiles(handleFiles);
  canvasPreview.onDropFiles(handleFiles);
}

// --- Export Handling ---
async function handleExport() {
  const isAudioDiagnostic = audioDiagnosticRequested;
  audioDiagnosticRequested = false;
  if (composition.clips.length === 0) {
    showToast('请至少添加一个素材后再导出', 'warning');
    return;
  }

  if (isExporting) {
    showToast('视频正在导出，请稍候', 'info');
    return;
  }

  isExporting = true;
  if (btnExport) btnExport.disabled = true;
  if (btnExportAudioDiagnostic) btnExportAudioDiagnostic.disabled = true;

  exportAbortController = new AbortController();
  const signal = exportAbortController.signal;

  pause();
  showProgress(isAudioDiagnostic ? '正在导出音频诊断 WAV' : '正在导出商家视频', isAudioDiagnostic ? '这次只导出混音后的原始 WAV，不经过 AAC 编码和 MP4 封装。' : '正在逐帧渲染画面并混合配音和背景音乐，请保持页面打开。', 0);

  if (progressCancelBtn) {
    progressCancelBtn.textContent = '取消导出';
    progressCancelBtn.disabled = false;
    progressCancelBtn.onclick = () => {
      if (!exportAbortController || exportAbortController.signal.aborted) return;
      // Keep the progress dialog visible until the exporter has actually
      // stopped and released its resources; do not report cancellation early.
      progressCancelBtn.disabled = true;
      progressCancelBtn.textContent = '正在停止…';
      if (progressSubtitle) progressSubtitle.textContent = '正在停止渲染并释放手机内存，请稍候。';
      exportAbortController.abort();
    };
  }

  try {
    const width = parseInt(exportWidthEl?.value, 10) || composition.width;
    const height = parseInt(exportHeightEl?.value, 10) || composition.height;
    const fps = parseInt(exportFpsEl?.value, 10) || 30;
    const quality = exportQualityEl?.value || 'high';

    const { blob, ext } = await exportComposition(composition, canvasPreview, (progressPct, stage) => {
      if (signal.aborted) return;
      if (stage) progressSubtitle.textContent = stage;
      updateProgress(progressPct);
    }, signal, { width, height, fps, quality, ...(isAudioDiagnostic ? { audioOnlyDiagnostic: true } : {}) });

    if (signal.aborted) {
      hideProgress();
      return;
    }

    hideProgress();

    if (!blob || blob.size === 0) {
      showToast('导出失败：生成的视频文件为空', 'error', 6000);
      return;
    }

    const safeProjectName = String(activeProjectName || '商家视频').trim().replace(/[\/:*?"<>|\\]/g, '_').replace(/[\u0000-\u001f]/g, '_').replace(/\s+/g, '_').slice(0, 48) || '商家视频';
    const timestamp = new Date().toLocaleString('zh-CN', { hour12: false }).replace(/[/: ]/g, '-');
    const filename = isAudioDiagnostic ? `${safeProjectName}_音频诊断_${timestamp}.wav` : `${safeProjectName}_宣传视频_${timestamp}.${ext || 'mp4'}`;
    let savedToGallery = false;
    if (!isAudioDiagnostic && isAndroidMediaSaverAvailable()) {
      try {
        showProgress('正在保存到手机', '正在把 MP4 写入手机 DCIM/SN智能体 文件夹，请不要关闭 SN。', 0);
        if (progressCancelBtn) {
          progressCancelBtn.disabled = true;
          progressCancelBtn.textContent = '正在保存…';
        }
        const saved = await saveBlobToAndroidMediaStore(blob, filename, percent => {
          updateProgress(percent);
          if (progressSubtitle) progressSubtitle.textContent = '正在保存视频文件：' + percent + '%';
        });
        hideProgress();
        if (!saved?.uri || Number(saved.bytes) !== blob.size) {
          throw new Error('手机相册未确认完整保存（文件大小或媒体地址不匹配）');
        }
        const downloadFallback = document.getElementById('export-download-fallback');
        if (downloadFallback) {
          downloadFallback.hidden = true;
          downloadFallback.removeAttribute('href');
          downloadFallback.removeAttribute('download');
          downloadFallback.onclick = null;
        }
        savedToGallery = true;
        showToast('视频已保存到手机相册：SN智能体相册 · ' + filename, 'success', 10000);
        console.info('[SN导出] Android MediaStore save complete:', saved?.uri, saved?.bytes);
      } catch (saveError) {
        hideProgress();
        console.warn('[SN导出] Android相册保存失败，启用下载兜底：', saveError);
        showToast('手机相册保存未完成，已准备下载备用入口。请点页面上的“下载视频”保存。', 'warning', 9000);
      }
    }

    if (!savedToGallery) {
      const downloadUrl = downloadBlob(blob, filename);
      const downloadFallback = document.getElementById('export-download-fallback');
      if (downloadFallback) {
        downloadFallback.href = downloadUrl;
        downloadFallback.download = filename;
        downloadFallback.hidden = false;
        downloadFallback.textContent = isAudioDiagnostic ? '如果没有自动保存，点这里下载 WAV 音频' : '手机相册保存未完成？点这里下载视频';
        downloadFallback.onclick = () => {
          // Refresh the object URL but allow this same tap to trigger the
          // browser's native download action; do not cancel the anchor click.
          const retryUrl = downloadBlob(blob, filename);
          downloadFallback.href = retryUrl;
          downloadFallback.download = filename;
          if (exportDownloadFallbackTimer) clearTimeout(exportDownloadFallbackTimer);
          exportDownloadFallbackTimer = setTimeout(() => {
            downloadFallback.hidden = true;
            downloadFallback.removeAttribute('href');
            downloadFallback.removeAttribute('download');
            downloadFallback.onclick = null;
          }, 5 * 60 * 1000);
        };
        if (exportDownloadFallbackTimer) clearTimeout(exportDownloadFallbackTimer);
        exportDownloadFallbackTimer = setTimeout(() => {
          downloadFallback.hidden = true;
          downloadFallback.removeAttribute('href');
          downloadFallback.removeAttribute('download');
          downloadFallback.onclick = null;
        }, 5 * 60 * 1000);
      }
      if (!( !isAudioDiagnostic && isAndroidMediaSaverAvailable())) {
        showToast(`导出完成！正在下载 ${filename}`, 'success', 5000);
      }
    }
  } catch (err) {
    hideProgress();
    console.error('Export error:', err);
    if (err?.name === 'AbortError' || signal?.aborted) {
      showToast('已取消导出', 'info');
      return;
    }
    const msg = getExportErrorMessage(err);
    showToast(`导出失败：${msg}`, 'error', 9000);
  } finally {
    exportAbortController = null;
    isExporting = false;
    hideProgress();
    if (btnExport) btnExport.disabled = false;
    if (btnExportAudioDiagnostic) btnExportAudioDiagnostic.disabled = false;
    if (progressCancelBtn) {
      progressCancelBtn.disabled = true;
      progressCancelBtn.textContent = '取消导出';
    }
  }
}

function showProgress(title, subtitle, initialPct = 0) {
  if (progressTitle) progressTitle.textContent = title;
  if (progressSubtitle) progressSubtitle.textContent = subtitle;
  updateProgress(initialPct);
  if (progressOverlay) progressOverlay.classList.add('visible');
}

function updateProgress(pct) {
  if (progressBar) progressBar.style.width = `${pct}%`;
  if (progressPercent) progressPercent.textContent = `${pct}%`;
}

function hideProgress() {
  if (progressOverlay) progressOverlay.classList.remove('visible');
}

async function loadFFmpegInBackground() {
  if (headerStatusEl) headerStatusEl.textContent = '正在加载导出引擎…';
  try {
    await loadFFmpeg();
    if (headerStatusEl) headerStatusEl.textContent = '导出引擎已就绪';
  } catch (e) {
    console.warn('FFmpeg load failed:', e);
    if (headerStatusEl) headerStatusEl.textContent = '当前使用画布引擎';
    showToast('MP4 编码器暂时不可用。正式导出时会再次尝试加载；如果仍失败，请检查网络后重试。', 'warning', 6000);
  }
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

// --- New Project / Cleanup ---

async function buildLocalProjectSnapshot(sourceComposition = composition, projectId = activeProjectId, projectName = activeProjectName) {
  // Capture the timeline and its clip references before awaiting IndexedDB.
  // This prevents a later edit or project switch from changing this save.
  const project = stripTemporaryMediaUrls(sourceComposition.toJSON());
  project.name = projectName;
  const sourceClips = sourceComposition.clips.map(clip => ({ ...clip }));
  const previousRecord = await loadLocalProject(projectId).catch(() => null);
  const previousMedia = new Map((previousRecord?.media || []).map(item => [item.clipId, item]));
  const media = [];
  for (const clip of sourceClips) {
    if (!['video', 'image', 'audio'].includes(clip.type)) continue;
    let blob = clip.file instanceof Blob ? clip.file : null;
    let previous = null;
    if (!blob && typeof clip.src === 'string' && clip.src.startsWith('blob:')) {
      try {
        const response = await fetch(clip.src);
        if (response.ok) blob = await response.blob();
      } catch (_) {}
    }
    if (!blob) {
      previous = previousMedia.get(clip.id);
      if (previous?.blob instanceof Blob) blob = previous.blob;
    }
    if (blob) media.push({
      clipId: clip.id,
      name: clip.file?.name || previous?.name || clip.name || '素材文件',
      type: blob.type || clip.file?.type || previous?.type || 'application/octet-stream',
      blob
    });
  }
  assertProjectMediaComplete(project, media);
  return { project, media };
}

function setLocalSaveStatus(message, state = 'normal') {
  if (!localSaveStatusEl) return;
  localSaveStatusEl.textContent = message;
  localSaveStatusEl.dataset.state = state;
}

function saveCurrentProjectLocally() {
  // Cancel the debounce immediately, not when the queued write eventually runs.
  if (localAutosaveTimer) clearTimeout(localAutosaveTimer);
  localAutosaveTimer = null;
  const targetComposition = composition;
  const targetProjectId = activeProjectId;
  const targetProjectName = activeProjectName;

  localAutosavePendingCount += 1;
  return enqueueLocalSave(async () => {
    if (localAutosaveTimer) clearTimeout(localAutosaveTimer);
    localAutosaveTimer = null;
    localAutosaveDirty = false;
    localAutosaveInProgress = true;
    if (targetProjectId === activeProjectId) setLocalSaveStatus('正在保存到本机…');

    try {
      const snapshot = await buildLocalProjectSnapshot(
        targetComposition,
        targetProjectId,
        targetProjectName
      );
      const result = await saveLocalProject(snapshot.project, snapshot.media, targetProjectId);
      if (targetProjectId === activeProjectId) {
        const time = new Date(result.savedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
        setLocalSaveStatus('本机已保存 ' + time, 'saved');
        localAutosaveErrorShown = false;
      }
      return true;
    } catch (error) {
      console.warn('[小智本机自动保存]', error);
      if (targetProjectId === activeProjectId) {
        setLocalSaveStatus('本机保存失败', 'error');
        if (!localAutosaveErrorShown) {
          const diagnostic = await getLocalStorageFailureMessage(error);
          showToast('本机自动保存失败：' + diagnostic + '。请及时下载项目配置，并保留原素材。', 'warning', 11000);
          localAutosaveErrorShown = true;
        }
      }
      return false;
    } finally {
      localAutosaveInProgress = false;
      localAutosavePendingCount = Math.max(0, localAutosavePendingCount - 1);
      if (localAutosaveDirty && localRestoreComplete) scheduleLocalAutosave();
    }
  });
}

async function flushCurrentProjectLocally() {
  let saved = await saveCurrentProjectLocally();
  // Edits made while an IndexedDB write is in progress mark the save dirty.
  // Drain those edits before replacing the active composition/project ID.
  while (saved && (localAutosaveDirty || localAutosaveTimer || localAutosaveInProgress)) {
    if (localAutosaveTimer) clearTimeout(localAutosaveTimer);
    localAutosaveTimer = null;
    saved = await saveCurrentProjectLocally();
  }
  return saved;
}

function scheduleLocalAutosave() {
  if (!localRestoreComplete || isRestoringLocalProject) return;
  localAutosaveDirty = true;
  if (localAutosaveTimer) clearTimeout(localAutosaveTimer);
  setLocalSaveStatus('有未保存的更改…');
  localAutosaveTimer = setTimeout(() => {
    localAutosaveTimer = null;
    saveCurrentProjectLocally();
  }, 1400);
}

function waitForRestoredMedia(element, readyCheck, readyEvent) {
  if (readyCheck()) return Promise.resolve(true);
  return new Promise(resolve => {
    let done = false;
    const finish = value => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      element.removeEventListener(readyEvent, onReady);
      element.removeEventListener('error', onError);
      resolve(value);
    };
    const onReady = () => finish(true);
    const onError = () => finish(false);
    const timer = setTimeout(() => finish(false), 15000);
    element.addEventListener(readyEvent, onReady, { once: true });
    element.addEventListener('error', onError, { once: true });
    if (readyCheck()) finish(true);
  });
}

async function applyLocalProjectRecord(record, notify = true) {
  if (!record?.project || !Array.isArray(record.project.clips)) throw new Error('项目记录不完整，无法恢复');
  const safeProject = sanitizeProjectDocument(record.project);
  isRestoringLocalProject = true;
  releaseMediaUrls();
  try {
    // Project records restore original media from their IndexedDB Blob entries;
    // never load a persisted external URL as a fallback.
    await composition.fromJSON(safeProject, async () => null);
    let restored = 0;
    let missing = 0;
    const restorePlan = buildProjectMediaRestorePlan(composition.clips, record.media || []);
    const mediaByClip = restorePlan.mediaByClip;
    for (const clip of composition.clips) {
      if (!['video', 'image', 'audio'].includes(clip.type)) continue;
      const item = mediaByClip.get(clip.id);
      if (restorePlan.missingClipIds.includes(clip.id)) {
        missing++;
        continue;
      }
      const objectUrl = URL.createObjectURL(item.blob);
      try {
        let element;
        if (clip.type === 'video') {
          element = document.createElement('video');
          element.preload = 'metadata';
          element.src = objectUrl;
          if (!await waitForRestoredMedia(element, () => element.readyState >= 1, 'loadedmetadata')) throw new Error('视频元数据读取超时');
        } else if (clip.type === 'image') {
          element = new Image();
          element.src = objectUrl;
          if (!await waitForRestoredMedia(element, () => element.complete && element.naturalWidth > 0, 'load')) throw new Error('图片读取超时');
        } else {
          element = new Audio();
          element.preload = 'metadata';
          element.src = objectUrl;
          if (!await waitForRestoredMedia(element, () => element.readyState >= 1, 'loadedmetadata')) throw new Error('音频元数据读取超时');
        }
        clip.src = objectUrl;
        clip.file = typeof File !== 'undefined'
          ? new File([item.blob], item.name || clip.name || '素材文件', { type: item.type || item.blob.type })
          : item.blob;
        clip.element = element;
        onMediaUrlRegistered(clip.id, objectUrl);
        restored++;
      } catch (error) {
        URL.revokeObjectURL(objectUrl);
        clip.src = null;
        clip.file = null;
        clip.element = null;
        missing++;
        console.warn('[小智恢复素材]', clip.name, error);
      }
    }
    activeProjectId = record.id || 'last-open-project';
    updateHeaderProjectName(record.name || record.project.name || '已恢复项目');
    onCompositionChanged();
    setLocalSaveStatus('已恢复：' + activeProjectName, 'saved');
    if (notify) {
      const savedAt = new Date(record.savedAt || Date.now()).toLocaleString('zh-CN');
      showToast('项目已打开（' + savedAt + '）。素材恢复 ' + restored + ' 个' + (missing ? '，另有 ' + missing + ' 个素材未能读取' : '') + '。', missing ? 'warning' : 'success', 8000);
    }
    return { restored, missing };
  } finally {
    isRestoringLocalProject = false;
  }
}

async function restoreLastLocalProject() {
  setLocalSaveStatus('正在检查本机项目…');
  try {
    const record = await loadLastActiveLocalProject();
    if (!record?.project) {
      setLocalSaveStatus('本机自动保存已开启');
      return;
    }
    await applyLocalProjectRecord(record, true);
  } catch (error) {
    console.warn('[小智读取本机项目]', error);
    setLocalSaveStatus('本机项目读取失败', 'error');
    showToast('无法读取上次本机项目：' + (error?.message || '浏览器存储不可用') + '。你仍可手动打开项目文件。', 'warning', 8000);
  }
}

async function renderProjectLibrary() {
  const listEl = document.getElementById('project-library-list');
  if (!listEl) return;
  listEl.replaceChildren();
  try {
    const projects = await listLocalProjects();
    if (!projects.length) {
      const empty = document.createElement('p');
      empty.className = 'project-library-empty';
      empty.textContent = '还没有另存的商家项目。点击上方“保存为新项目”即可建立第一个项目。';
      listEl.append(empty);
      return;
    }
    for (const item of projects) {
      const row = document.createElement('div');
      row.className = 'project-library-row';
      const info = document.createElement('div');
      info.className = 'project-library-info';
      const name = document.createElement('strong');
      name.textContent = item.name;
      const meta = document.createElement('span');
      meta.textContent = new Date(item.savedAt).toLocaleString('zh-CN') + ' · ' + item.clipCount + ' 个片段 · ' + item.mediaCount + ' 个素材';
      info.append(name, meta);
      const actions = document.createElement('div');
      actions.className = 'project-library-actions';
      const open = document.createElement('button');
      open.type = 'button'; open.textContent = '打开';
      open.addEventListener('click', async () => {
        try {
          const currentSaved = await flushCurrentProjectLocally();
          if (!currentSaved && composition.clips.length > 0) {
            throw new Error('当前项目没有成功保存，为避免丢失素材，已取消切换');
          }
          const record = await loadLocalProject(item.id);
          await applyLocalProjectRecord(record, true);
          document.getElementById('project-library')?.setAttribute('hidden', '');
          renderProjectLibrary();
        } catch (error) {
          showToast('打开项目失败：' + (error?.message || '未知错误'), 'error', 7000);
        }
      });
      const remove = document.createElement('button');
      remove.type = 'button'; remove.textContent = '删除'; remove.className = 'danger';
      remove.addEventListener('click', async () => {
        if (!window.confirm('确定删除“' + item.name + '”及其本机素材备份吗？此操作不可撤销。')) return;
        try {
          await deleteLocalProject(item.id);
          if (activeProjectId === item.id) {
            activeProjectId = 'last-open-project';
            await saveCurrentProjectLocally();
          }
          renderProjectLibrary();
          showToast('项目已从本机项目库删除', 'success');
        } catch (error) {
          showToast('删除失败：' + (error?.message || '未知错误'), 'error');
        }
      });
      actions.append(open, remove);
      row.append(info, actions);
      listEl.append(row);
    }
  } catch (error) {
    const failed = document.createElement('p');
    failed.className = 'project-library-empty';
    failed.textContent = '无法读取本机项目库：' + (error?.message || '浏览器存储不可用');
    listEl.append(failed);
  }
}

async function exportCurrentProjectBundle() {
  try {
    const snapshot = await buildLocalProjectSnapshot();
    snapshot.project.name = activeProjectName;
    const bundle = await createProjectBundle(snapshot.project, snapshot.media);
    const unsafeNameChars = ['/', ':', '*', '?', '"', '<', '>', '|', String.fromCharCode(92)];
    const safeName = Array.from(activeProjectName).map(char => unsafeNameChars.includes(char) ? '_' : char).join('').slice(0, 48) || '小智视频项目';
    downloadBlob(bundle, safeName + '.xzproj');
    showToast('完整项目包已导出，包含时间线和 ' + snapshot.media.length + ' 个原始素材', 'success', 8000);
  } catch (error) {
    showToast('项目包导出失败：' + (error?.message || '未知错误'), 'error', 9000);
  }
}

async function importProjectBundleFile(file) {
  try {
    const result = await readProjectBundle(file);
    result.project = sanitizeProjectDocument(result.project);
    const projectName = result.project.name || file.name.replace(/\.(xzproj|zip)$/i, '') || '导入的商家项目';
    result.project.name = projectName;
    const currentSaved = await flushCurrentProjectLocally();
    if (!currentSaved && composition.clips.length > 0) {
      throw new Error('当前项目没有成功保存，为避免丢失素材，已取消导入');
    }
    const id = createLocalProjectId();
    const savedAt = Date.now();
    await saveLocalProject(result.project, result.media, id);
    await applyLocalProjectRecord({ id, name: projectName, savedAt, project: result.project, media: result.media }, false);
    document.getElementById('project-library')?.setAttribute('hidden', '');
    showToast('项目包导入成功：' + projectName + '，恢复素材 ' + result.media.length + ' 个', 'success', 9000);
  } catch (error) {
    showToast('项目包导入失败：' + (error?.message || '文件格式不正确'), 'error', 9000);
  }
}

async function saveAsNewLocalProject() {
  const suggested = activeProjectName && activeProjectName !== '新建视频项目' ? activeProjectName + ' - 副本' : '新商家项目';
  const name = window.prompt('给这个商家项目起个名字：', suggested);
  if (!name || !name.trim()) return;
  const savedCurrent = await flushCurrentProjectLocally();
  if (!savedCurrent && composition.clips.length > 0) {
    showToast('当前项目没有成功保存，暂时不能另存为副本，以免丢失素材。', 'warning', 8000);
    return;
  }
  const previousId = activeProjectId;
  const previousName = activeProjectName;
  activeProjectId = createLocalProjectId();
  updateHeaderProjectName(name.trim());
  const saved = await saveCurrentProjectLocally();
  if (saved) {
    showToast('已另存为“' + activeProjectName + '”，项目和素材已保存到本机', 'success', 7000);
    renderProjectLibrary();
  } else {
    activeProjectId = previousId;
    updateHeaderProjectName(previousName);
    showToast('副本保存失败，已保留原项目。', 'warning', 8000);
  }
}

window.newProject = async function newProject() {
  const currentSaved = await flushCurrentProjectLocally();
  if (!currentSaved && composition.clips.length > 0) {
    showToast('当前项目没有成功保存，已取消新建，避免丢失素材。请先导出完整项目包或检查浏览器存储空间。', 'warning', 9000);
    return false;
  }
  if (localAutosaveTimer) clearTimeout(localAutosaveTimer);
  localAutosaveTimer = null;
  activeProjectId = createLocalProjectId();
  releaseMediaUrls();
  composition.clear();
  inPoint = 0;
  outPoint = 0;
  updateHeaderProjectName('新建视频项目');
  onCompositionChanged();
  showToast('已新建项目；新项目会自动保存在本机', 'info');
  return true;
};

window.saveProject = async function saveProject() {
  const data = stripTemporaryMediaUrls(composition.toJSON());
  data.name = activeProjectName;
  const localSaved = await saveCurrentProjectLocally();
  const mediaCount = composition.clips.filter(clip => clip.file || clip.src?.startsWith('blob:')).length;
  data.mediaIncluded = false;
  data.mediaNotice = '此 JSON 文件只保存时间线和编辑参数，不包含原始媒体。当前浏览器会另行自动保存素材；如需换设备，请保留原始照片、视频和音频。';
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  downloadBlob(blob, `小智视频项目_${Date.now()}.json`);
  showToast(localSaved
    ? '已保存到本机浏览器，并下载项目配置 JSON。JSON 不含原始素材；本机自动备份包含已导入素材。'
    : mediaCount > 0
      ? '项目配置 JSON 已下载，但本机素材备份失败。请保留原始照片、视频和音频。'
      : '项目配置 JSON 已下载。', localSaved ? 'success' : 'warning', 9000);
};

window.loadProject = async function loadProject(file) {
  try {
    if (!file || !Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_PROJECT_DOCUMENT_BYTES) {
      throw new Error('项目配置文件无效或超过5MB，请使用完整项目包导入素材');
    }
    const text = await file.text();
    const parsed = JSON.parse(text);
    const data = sanitizeProjectDocument(parsed);
    if (!window.confirm('打开项目会替换当前时间线。确定继续吗？')) return;
    const currentSaved = await flushCurrentProjectLocally();
    if (!currentSaved && composition.clips.length > 0) {
      showToast('当前项目没有成功保存，已取消打开新项目，避免丢失素材。', 'warning', 9000);
      return;
    }
    activeProjectId = createLocalProjectId();
    releaseMediaUrls();
    // JSON projects contain timeline metadata only. Source media is not
    // embedded, so external URLs are deliberately not fetched on import.
    const missingMediaCount = data.clips.filter(clip =>
      ['video', 'image', 'audio'].includes(clip.type)
    ).length;
    await composition.fromJSON(data, async () => null);
    onCompositionChanged();
    updateHeaderProjectName(data.name || file.name.replace(/\.json$/i, ''));
    showToast(missingMediaCount > 0
      ? '项目时间线已恢复，但 JSON 不包含 ' + missingMediaCount + ' 个原始素材，请重新上传。'
      : '项目已打开；本机自动保存会记录本次项目。', missingMediaCount > 0 ? 'warning' : 'success', 9000);
  } catch (err) {
    showToast('项目打开失败：' + err.message, 'error', 6000);
    console.error(err);
  }
};

// Start app
document.addEventListener('DOMContentLoaded', () => { initApp().catch(error => { console.error('小智工作台初始化失败', error); const location = String(error?.stack || '').split('\n').slice(1, 3).join(' ').trim(); showToast('工作台初始化失败：' + (error?.message || '未知错误') + (location ? ' · ' + location : ''), 'error', 12000); }); });
