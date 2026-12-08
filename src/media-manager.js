/**
 * Media Manager Module
 * Handles loading & adding Video, Image, Text, and Audio elements into the multi-track composition.
 */
import { validateFile, showToast } from './utils.js';
import { generateProxy } from './proxy.js';
import { getPreciseMediaDuration, isUsableMediaDuration } from './media-duration.js';
import { takeSelectedFiles } from './media-file-selection.js';
import { createImportGeneration } from './media-import-generation.js';
import { validateImageDimensions, MAX_IMAGE_PIXELS, MAX_MOBILE_DECODE_PIXELS } from './image-dimensions.js';
import { isMobileMediaDevice } from './utils.js';
import { cleanupFailedMediaElement } from './media-element-cleanup.js';
import { prepareMobileImageForDataUrl } from './mobile-image-read-policy.js';

// Mobile browsers can occasionally leave media metadata loading unresolved.
// Bound the wait so the workflow can show a useful error instead of hanging forever.
function readImageFileAsDataUrl(file, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    if (typeof FileReader !== 'function') {
      reject(new Error('当前手机浏览器不支持备用照片读取方式'));
      return;
    }
    const reader = new FileReader();
    let settled = false;
    const timer = setTimeout(() => {
      const timeoutError = new Error('备用照片读取超时');
      try {
        if (reader.readyState === 1) reader.abort();
      } catch (_) { /* timeout cleanup remains best-effort */ }
      finish(timeoutError);
    }, timeoutMs);
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reader.onload = null;
      reader.onerror = null;
      reader.onabort = null;
      if (error) reject(error);
      else resolve(value);
    };
    reader.onload = () => {
      const value = typeof reader.result === 'string' ? reader.result : '';
      if (!value.startsWith('data:image/')) {
        finish(new Error('照片备用读取结果无效'));
        return;
      }
      finish(null, value);
    };
    reader.onerror = () => finish(reader.error || new Error('照片文件读取失败'));
    reader.onabort = () => finish(new Error('照片文件读取已取消'));
    try { reader.readAsDataURL(file); } catch (error) { finish(error); }
  });
}

function waitForMediaReady(element, readyCheck, readyEvent, timeoutMs = 15000) {
  if (readyCheck()) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    let timer;
    const finish = (ready) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      element.removeEventListener(readyEvent, onReady);
      element.removeEventListener('error', onError);
      resolve(ready);
    };
    const onReady = () => finish(true);
    const onError = () => finish(false);
    element.addEventListener(readyEvent, onReady, { once: true });
    element.addEventListener('error', onError, { once: true });
    timer = setTimeout(() => finish(false), timeoutMs);
    if (readyCheck()) finish(true);
  });
}

export class MediaManager {
  constructor(composition, onCompositionChanged, onMediaUrlRegistered, store) {
    this.comp = composition;
    this.onCompositionChanged = onCompositionChanged;
    this.onMediaUrlRegistered = onMediaUrlRegistered;
    this.store = store;
    this.importGeneration = createImportGeneration();

    this._bindFileInputs();
  }

  cancelPendingImports() {
    this.importGeneration.cancel();
  }

  _bindFileInputs() {
    this.videoInput = this._createHiddenInput('video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov');
    this.imageInput = this._createHiddenInput('image/png,image/jpeg,image/webp,image/gif,image/avif,.png,.jpg,.jpeg,.webp,.gif,.avif');
    this.audioInput = this._createHiddenInput('audio/mp3,audio/wav,audio/aac,audio/ogg,audio/m4a,.mp3,.wav,.aac,.ogg,.m4a');

    this.videoInput.addEventListener('change', (e) => this._onVideoSelected(e));
    this.imageInput.addEventListener('change', (e) => this._onImageSelected(e));
    this.audioInput.addEventListener('change', (e) => this._onAudioSelected(e));
  }

  _createHiddenInput(accept) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    document.body.appendChild(input);
    return input;
  }

  addVideo() {
    this.videoInput.click();
  }

  addImage() {
    this.imageInput.click();
  }

  addAudio() {
    this.audioInput.click();
  }

  addText(textStr = '新建文字') {
    const textTrack = this.comp.tracks.find(t => t.type === 'text');
    if (!textTrack) {
      showToast('没有可用的文字轨道', 'error');
      return;
    }

    const clip = this.comp.addClip({
      trackId: textTrack.id,
      type: 'text',
      name: textStr.length > 15 ? textStr.substring(0, 15) + '...' : textStr,
      text: textStr,
      startTime: 0,
      duration: 5,
      x: Math.round(this.comp.width * 0.25),
      y: Math.round(this.comp.height * 0.4),
      width: Math.round(this.comp.width * 0.5),
      height: 120,
      fontSize: 64,
      fontFamily: 'Inter',
      fontWeight: 'normal',
      customFontUrl: null,
      color: '#ffffff',
      bgColor: 'transparent',
      textAlign: 'center'
    });

    showToast(`已添加文字： "${textStr}"`, 'success');
    if (this.onCompositionChanged) this.onCompositionChanged();
    return clip;
  }

  async importFile(file, { startTime = 0, trackIndex = null, generation = this.importGeneration.capture() } = {}) {
    const type = this._detectType(file);
    if (!type) {
      showToast(`不支持的文件类型： ${file.name}`, 'error');
      return;
    }

    if (type === 'video') return this._importVideo(file, { startTime, trackIndex, generation });
    if (type === 'image') return this._importImage(file, { startTime, trackIndex, generation });
    if (type === 'audio') return this._importAudio(file, { startTime, trackIndex, generation });
  }

  _detectType(file) {
    const valVideo = validateFile(file, 'video');
    if (valVideo.valid) return 'video';
    const valImage = validateFile(file, 'image');
    if (valImage.valid) return 'image';
    const valAudio = validateFile(file, 'audio');
    if (valAudio.valid) return 'audio';
    return null;
  }

  async _importVideo(file, { startTime, trackIndex, generation = this.importGeneration.capture() }) {
    const val = validateFile(file, 'video');
    if (!val.valid) {
      showToast(val.error, 'error');
      return;
    }

    let videoTrack = this.comp.tracks.find(t => t.type === 'video');
    if (trackIndex !== null) {
      const requested = this.comp.tracks[trackIndex];
      if (requested && (requested.type === 'video' || requested.type === 'image')) {
        videoTrack = requested;
      }
    }
    if (!videoTrack) {
      showToast('没有可用的视频轨道', 'error');
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    // Load an actual decodable frame, not metadata only. Canvas drawImage() is
    // blank/throws on many mobile browsers until readyState reaches HAVE_CURRENT_DATA.
    video.preload = 'auto';
    video.playsInline = true;
    video.muted = true;
    video.src = objectUrl;
    video.load();
    const videoReady = await waitForMediaReady(video, () => video.readyState >= 2, 'loadeddata', 30000);
    if (!this.importGeneration.isCurrent(generation)) {
      cleanupFailedMediaElement(video, objectUrl, 'video');
      return null;
    }
    if (!videoReady) {
      cleanupFailedMediaElement(video, objectUrl, 'video');
      showToast('手机读取视频失败或等待超时，请换成 MP4 文件或压缩后重试。', 'error');
      return null;
    }

    if (!isUsableMediaDuration(video.duration)) {
      cleanupFailedMediaElement(video, objectUrl, 'video');
      showToast('无法读取这段视频的真实时长。请换成可正常播放的 MP4 文件后重试。', 'error');
      return null;
    }
    const dur = getPreciseMediaDuration(video.duration);
    const vW = video.videoWidth || 1920;
    const vH = video.videoHeight || 1080;
    const maxDecodePixels = isMobileMediaDevice() ? MAX_MOBILE_DECODE_PIXELS : MAX_IMAGE_PIXELS;
    const videoDimensions = validateImageDimensions(vW, vH, maxDecodePixels);
    if (!videoDimensions.valid) {
      cleanupFailedMediaElement(video, objectUrl, 'video');
      showToast('视频分辨率过高（' + vW + ' × ' + vH + '）。当前版本单个视频最多支持约 ' + Math.round(maxDecodePixels / 1_000_000) + ' 百万像素，请先转换为较低分辨率后重新上传。', 'error');
      return null;
    }

    let targetW = this.comp.width;
    let targetH = Math.round(targetW * (vH / vW));
    if (targetH > this.comp.height) {
      targetH = this.comp.height;
      targetW = Math.round(targetH * (vW / vH));
    }
    const posX = Math.round((this.comp.width - targetW) / 2);
    const posY = Math.round((this.comp.height - targetH) / 2);

    const clip = this.comp.addClip({
      trackId: videoTrack.id,
      type: 'video',
      name: file.name,
      file: file,
      src: objectUrl,
      element: video,
      startTime,
      duration: dur,
      x: posX,
      y: posY,
      width: targetW,
      height: targetH,
      opacity: 1
    });

    if (this.onMediaUrlRegistered) this.onMediaUrlRegistered(clip.id, objectUrl);

    // Repaint the canvas when mobile decoders deliver or seek to a new frame.
    const repaint = () => {
      if (this.onCompositionChanged) this.onCompositionChanged();
    };
    video.addEventListener('loadeddata', repaint);
    video.addEventListener('seeked', repaint);
    video.addEventListener('error', () => {
      showToast('视频解码失败，请尝试转换为 H.264 编码的 MP4 后重新上传。', 'error');
    });

    // Generate proxy asynchronously for smooth editing
    const proxyEnabled = this.store ? this.store.get('proxyEnabled') !== false : true;
    if (proxyEnabled && file.size > 50 * 1024 * 1024) {
      generateProxy(file, objectUrl, 540, (pct) => {
        // Proxy progress could be shown in UI
        console.log(`Proxy generation: ${pct}%`);
      }).then((proxyUrl) => {
        clip.proxySrc = proxyUrl;
        clip.proxyState = 'ready';
        if (this.onCompositionChanged) this.onCompositionChanged();
      }).catch((e) => {
        console.warn('Proxy failed:', e);
        clip.proxyState = 'failed';
      });
    }

    showToast(`已添加视频： ${file.name}`, 'success');
    if (this.onCompositionChanged) this.onCompositionChanged();
    return clip;
  }

  async _importImage(file, { startTime, trackIndex, generation = this.importGeneration.capture() }) {
    const val = validateFile(file, 'image');
    if (!val.valid) {
      showToast(val.error, 'error');
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    const mobileDevice = isMobileMediaDevice();
    let imageSource = objectUrl;
    let imageReady = false;

    // Android Photo Picker files can be readable as File data while WebView's
    // blob: URL decoder stalls. On phones, try FileReader first; on desktop keep
    // the lower-memory object URL path first. Each attempt is bounded and the
    // other representation remains available as a fallback.
    if (mobileDevice && this.importGeneration.isCurrent(generation)) {
      try {
        const fallbackImage = await prepareMobileImageForDataUrl(file);
        if (!fallbackImage) throw new Error('大图压缩备用读取不可用，改用原始照片读取');
        const dataUrl = await readImageFileAsDataUrl(fallbackImage, 15000);
        const dataReady = waitForMediaReady(
          img,
          () => img.complete && img.naturalWidth > 0,
          'load',
          20000
        );
        img.src = dataUrl;
        imageReady = await dataReady;
        if (imageReady) {
          imageSource = dataUrl;
          URL.revokeObjectURL(objectUrl);
        }
      } catch (mobileReadError) {
        console.warn('[SN素材] Android Photo Picker data URL 读取失败，切换 blob URL：', file?.name, mobileReadError);
      }
    }

    if (!imageReady && this.importGeneration.isCurrent(generation)) {
      const objectReady = waitForMediaReady(
        img,
        () => img.complete && img.naturalWidth > 0,
        'load',
        mobileDevice ? 30000 : 20000
      );
      img.src = objectUrl;
      imageReady = await objectReady;
      if (imageReady) imageSource = objectUrl;
    }
    if (!this.importGeneration.isCurrent(generation)) {
      cleanupFailedMediaElement(img, objectUrl, 'image');
      return null;
    }
    if (!imageReady) {
      cleanupFailedMediaElement(img, objectUrl, 'image');
      const message = '照片读取失败：' + file.name + '。系统已尝试备用读取仍未成功，请检查照片是否损坏或改用 JPG。';
      showToast(message, 'error');
      throw new Error(message);
    }

    // Very large source images can consume hundreds of megabytes when decoded.
    // Reject extreme dimensions before the image enters the composition/export pipeline.
    const maxDecodePixels = isMobileMediaDevice() ? MAX_MOBILE_DECODE_PIXELS : MAX_IMAGE_PIXELS;
    const dimensions = validateImageDimensions(img.naturalWidth, img.naturalHeight, maxDecodePixels);
    if (!dimensions.valid) {
      cleanupFailedMediaElement(img, objectUrl, 'image');
      showToast('图片分辨率过高（' + img.naturalWidth + ' × ' + img.naturalHeight + '）。手机端单张图片最多支持约 ' + Math.round(maxDecodePixels / 1_000_000) + ' 百万像素，请先在相册中缩小尺寸后重新上传。', 'error');
      return null;
    }

    let imgTrack = this.comp.tracks.find(t => t.type === 'image');
    if (trackIndex !== null) {
      const requested = this.comp.tracks[trackIndex];
      if (requested && (requested.type === 'image' || requested.type === 'video')) {
        imgTrack = requested;
      }
    }
    if (!imgTrack) imgTrack = this.comp.tracks.find(t => t.type === 'video');

    const iW = img.naturalWidth || 800;
    const iH = img.naturalHeight || 600;

    let targetW = Math.min(iW, Math.round(this.comp.width * 0.6));
    let targetH = Math.round(targetW * (iH / iW));
    const posX = Math.round((this.comp.width - targetW) / 2);
    const posY = Math.round((this.comp.height - targetH) / 2);

    const clip = this.comp.addClip({
      trackId: imgTrack ? imgTrack.id : 'v1',
      type: 'image',
      name: file.name,
      file: file,
      src: imageSource,
      element: img,
      startTime,
      duration: 5,
      x: posX,
      y: posY,
      width: targetW,
      height: targetH,
      opacity: 1
    });

    if (imageSource === objectUrl && this.onMediaUrlRegistered) this.onMediaUrlRegistered(clip.id, objectUrl);
    showToast(`已添加图片： ${file.name}`, 'success');
    if (this.onCompositionChanged) this.onCompositionChanged();
    return clip;
  }

  async _importAudio(file, { startTime, trackIndex, generation = this.importGeneration.capture() }) {
    const val = validateFile(file, 'audio');
    if (!val.valid) {
      showToast(val.error, 'error');
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const audio = new Audio(objectUrl);
    audio.preload = 'metadata';
    const audioReady = await waitForMediaReady(audio, () => audio.readyState >= 1, 'loadedmetadata');
    if (!this.importGeneration.isCurrent(generation)) {
      cleanupFailedMediaElement(audio, objectUrl, 'audio');
      return null;
    }
    if (!audioReady) {
      cleanupFailedMediaElement(audio, objectUrl, 'audio');
      showToast('手机读取音频失败或等待超时，请换成 MP3 或 WAV 文件后重试。', 'error');
      return null;
    }

    if (!isUsableMediaDuration(audio.duration)) {
      cleanupFailedMediaElement(audio, objectUrl, 'audio');
      showToast('无法读取这段音频的真实时长。请换成可正常播放的 MP3 或 WAV 文件后重试。', 'error');
      return null;
    }
    const dur = getPreciseMediaDuration(audio.duration);

    let audioTrack = this.comp.tracks.find(t => t.type === 'audio');
    if (trackIndex !== null) {
      const requested = this.comp.tracks[trackIndex];
      if (requested && requested.type === 'audio') {
        audioTrack = requested;
      }
    }
    if (!audioTrack) {
      audioTrack = this.comp.addAudioTrack();
    }

    const clip = this.comp.addClip({
      trackId: audioTrack.id,
      type: 'audio',
      name: file.name,
      file: file,
      src: objectUrl,
      element: audio,
      startTime,
      duration: dur,
      volume: 1
    });

    if (this.onMediaUrlRegistered) this.onMediaUrlRegistered(clip.id, objectUrl);
    showToast(`已添加音频： ${file.name}`, 'success');
    if (this.onCompositionChanged) this.onCompositionChanged();
    return clip;
  }

  async _onVideoSelected(e) {
    const files = takeSelectedFiles(e.target);
    const generation = this.importGeneration.capture();
    for (const file of files) {
      if (!this.importGeneration.isCurrent(generation)) break;
      await this._importVideo(file, { startTime: 0, generation });
    }
  }

  async _onImageSelected(e) {
    const files = takeSelectedFiles(e.target);
    const generation = this.importGeneration.capture();
    for (const file of files) {
      if (!this.importGeneration.isCurrent(generation)) break;
      await this._importImage(file, { startTime: 0, generation });
    }
  }

  async _onAudioSelected(e) {
    const files = takeSelectedFiles(e.target);
    const generation = this.importGeneration.capture();
    for (const file of files) {
      if (!this.importGeneration.isCurrent(generation)) break;
      await this._importAudio(file, { startTime: 0, generation });
    }
  }
}
