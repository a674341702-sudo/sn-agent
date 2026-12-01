const assert = require("node:assert/strict");
const Module = require("node:module");
const originalLoad = Module._load;
class FakeClient { constructor() {} }
Module._load = function(request, parent, isMain) {
  if (request === "tencentcloud-sdk-nodejs-tts") return { tts: { v20190823: { Client: FakeClient } } };
  return originalLoad.call(this, request, parent, isMain);
};

process.env.CORS_ORIGIN = "https://a674341702-sudo.github.io";
process.env.TTS_PUBLIC_PREVIEW = "true";
process.env.COSYVOICE_API_URL = "https://cosyvoice.example";
process.env.COSYVOICE_SPEAKER_ID = "中文女";
process.env.COSYVOICE_SAMPLE_RATE = "22050";
delete process.env.TENCENTCLOUD_SECRET_ID;
delete process.env.TENCENTCLOUD_SECRET_KEY;

let requestedUrl = "";
let requestedOptions = null;
const pcm = Buffer.alloc(4410);
global.fetch = async (url, options) => {
  requestedUrl = url;
  requestedOptions = options;
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength)
  };
};

const { main } = require("../backend/cloudbase-tts/index.js");
(async () => {
  const result = await main({
    httpMethod: "POST",
    headers: { origin: process.env.CORS_ORIGIN },
    body: JSON.stringify({ text: "欢迎光临这家酒店。", voiceType: 101027 })
  });
  assert.equal(result.statusCode, 200, "CosyVoice should work without Tencent credentials");
  assert.equal(requestedUrl, "https://cosyvoice.example/inference_sft");
  assert.equal(requestedOptions.method, "POST");
  assert.match(requestedOptions.headers["Content-Type"], /application\\/x-www-form-urlencoded/);
  const form = new URLSearchParams(requestedOptions.body);
  assert.equal(form.get("tts_text"), "欢迎光临这家酒店。");
  assert.equal(form.get("spk_id"), "中文女");
  const data = JSON.parse(result.body);
  assert.equal(data.mimeType, "audio/wav");
  const wav = Buffer.from(data.audioBase64, "base64");
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  assert.equal(wav.readUInt32LE(24), 22050);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.readUInt32LE(40), pcm.length);
  console.log("PASS: CosyVoice SFT proxy, speaker mapping, raw PCM to WAV packaging and no Tencent credentials required.");
})().catch(error => { console.error(error); process.exitCode = 1; });
