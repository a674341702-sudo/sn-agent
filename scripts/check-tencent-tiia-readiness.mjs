import zlib from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { upscaleImageWithTencentTiia } from '../backend/cloudbase-ai/tencent-media.js';

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type);
  const size = Buffer.alloc(4); size.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([size, name, data, crc]);
}
function sampleImage() {
  const width = 256, height = 256, stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    for (let x = 0; x < width; x++) {
      const offset = y * stride + 1 + x * 3;
      raw[offset] = 210 + (x % 30);
      raw[offset + 1] = 218 + (y % 25);
      raw[offset + 2] = 228;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const env = process.env;
const enabled = Boolean(env.TCB_SECRET_ID && env.TCB_SECRET_KEY);
let ready = false;
let reason = '腾讯云 TIIA API 凭证尚未配置';
if (enabled) {
  try {
    const image = sampleImage();
    const result = await upscaleImageWithTencentTiia({
      dataUrl: 'data:image/png;base64,' + image.toString('base64'),
      env: {
        ...env,
        TENCENTCLOUD_SECRET_ID: env.TCB_SECRET_ID,
        TENCENTCLOUD_SECRET_KEY: env.TCB_SECRET_KEY,
        TENCENTCLOUD_REGION: env.TENCENTCLOUD_REGION || 'ap-shanghai'
      }
    });
    ready = typeof result.dataUrl === 'string' && result.dataUrl.startsWith('data:image/');
    reason = ready ? '' : '腾讯云 TIIA 未返回增强图片';
  } catch (error) {
    reason = String(error?.message || error).slice(0, 220);
  }
}
const value = ready ? 'true' : 'false';
if (env.GITHUB_ENV) writeFileSync(env.GITHUB_ENV, 'SN_IMAGE_UPSCALE_ENABLED=' + value + '\n', { flag: 'a' });
console.log('Tencent TIIA image enhancement: ' + (ready ? 'READY' : 'DISABLED'));
if (reason) console.log('Image enhancement reason: ' + reason);
