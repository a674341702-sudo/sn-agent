/**
 * Snapshot a file picker selection before resetting it.
 * Some mobile browsers expose a live FileList that becomes empty when the
 * input value is cleared, so callers must keep this array for the full import.
 */
export function takeSelectedFiles(input) {
  const files = Array.from(input?.files || []);
  if (input) input.value = '';
  return files;
}

/**
 * Android media pickers may return an empty or generic MIME type.
 * Accept recognized filename extensions as a safe fallback.
 */
export function isSupportedReferenceVideoFile(file) {
  const hasVideoMime = String(file?.type || '').toLowerCase().startsWith('video/');
  const hasVideoExtension = /\.(mp4|mov|webm)$/i.test(file?.name || '');
  return hasVideoMime || hasVideoExtension;
}

/**
 * Normalize Android Photo Picker files whose MIME type is empty or generic.
 * The extension is used only for the known formats already supported by SN.
 */
export function normalizePickedMediaFile(file) {
  if (!file || typeof file.name !== 'string') return file;
  const extension = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  const mimeByExtension = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    webp: 'image/webp', gif: 'image/gif', avif: 'image/avif',
    mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
    mp3: 'audio/mpeg', wav: 'audio/wav', aac: 'audio/aac',
    ogg: 'audio/ogg', m4a: 'audio/mp4'
  };
  const inferredMime = mimeByExtension[extension];
  const currentMime = String(file.type || '').toLowerCase();
  if (!inferredMime || (currentMime && currentMime !== 'application/octet-stream' && currentMime !== 'binary/octet-stream')) {
    return file;
  }
  if (typeof File !== 'function') return file;
  try {
    return new File([file], file.name, {
      type: inferredMime,
      lastModified: Number(file.lastModified) || 0
    });
  } catch {
    return file;
  }
}
