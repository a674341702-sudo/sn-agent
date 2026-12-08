/**
 * Avoid duplicating large Android photo files as Base64 data URLs.
 * Data URLs add roughly 33% overhead and can spike WebView memory usage.
 */
export const MAX_MOBILE_DATA_URL_FILE_SIZE = 12 * 1024 * 1024;

export function shouldReadMobileImageAsDataUrl(file) {
  const size = Number(file?.size);
  return Number.isFinite(size) && size >= 0 && size <= MAX_MOBILE_DATA_URL_FILE_SIZE;
}
