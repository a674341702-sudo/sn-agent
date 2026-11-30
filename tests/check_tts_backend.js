const assert = require("node:assert/strict");
const Module = require("node:module");
const originalLoad = Module._load;
class FakeClient {
  constructor() {}
  async TextToVoice() {
    return { Response: { Audio: Buffer.from("fake-audio").toString("base64"), RequestId: "test-request" } };
  }
}
Module._load = function(request, parent, isMain) {
  if (request === "tencentcloud-sdk-nodejs-tts") return { tts: { v20190823: { Client: FakeClient } } };
  return originalLoad.call(this, request, parent, isMain);
};
process.env.CORS_ORIGIN = "https://a674341702-sudo.github.io";
process.env.TTS_API_TOKEN = "t".repeat(40);
process.env.TTS_PUBLIC_PREVIEW = "true";
process.env.TENCENTCLOUD_SECRET_ID = "test-id";
process.env.TENCENTCLOUD_SECRET_KEY = "test-key";
const { main } = require("../backend/cloudbase-tts/index.js");
const origin = process.env.CORS_ORIGIN;
const auth = { authorization: "Bearer " + process.env.TTS_API_TOKEN };
(async () => {
  let result = await main({ httpMethod: "OPTIONS", headers: { origin } });
  assert.equal(result.statusCode, 204);
  assert.equal(result.headers["Access-Control-Allow-Origin"], origin);

  result = await main({ httpMethod: "POST", headers: { origin: "https://evil.example" }, body: "{}" });
  assert.equal(result.statusCode, 403);
  assert.equal(result.headers["Access-Control-Allow-Origin"], undefined);

  result = await main({ httpMethod: "POST", headers: { origin }, body: JSON.stringify({ text: "你好", voiceType: 101027 }) });
  assert.equal(result.statusCode, 200);
  assert.ok(JSON.parse(result.body).audioBase64);

  result = await main({ httpMethod: "POST", headers: { ...auth, origin }, body: JSON.stringify({ text: "你好", voiceType: 999999 }) });
  assert.equal(result.statusCode, 400);

  result = await main({ httpMethod: "POST", headers: { ...auth, origin }, body: JSON.stringify({ text: "字".repeat(151), voiceType: 101027 }) });
  assert.equal(result.statusCode, 400);

  for (let i = 0; i < 12; i++) {
    result = await main({ httpMethod: "POST", headers: { ...auth, origin }, body: JSON.stringify({ text: "欢迎光临", voiceType: 101027 }) });
    if (i === 0) {
      assert.equal(result.statusCode, 200);
      assert.ok(JSON.parse(result.body).audioBase64);
    } else if (i < 11) assert.equal(result.statusCode, 200);
  }
  result = await main({ httpMethod: "POST", headers: { ...auth, origin }, body: JSON.stringify({ text: "超出频率", voiceType: 101027 }) });
  assert.equal(result.statusCode, 429);
  console.log("PASS: TTS origin, preview mode, voice allowlist, text limit, response audio and burst limit.");
})().catch(error => { console.error(error); process.exitCode = 1; });
