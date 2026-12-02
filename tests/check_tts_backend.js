const assert = require("node:assert/strict");
process.env.CORS_ORIGIN = "https://a674341702-sudo.github.io";
process.env.TTS_API_TOKEN = "t".repeat(40);
process.env.TTS_PUBLIC_PREVIEW = "true";
const { main } = require("../backend/cloudbase-tts/index.js");
const origin = process.env.CORS_ORIGIN;

(async () => {
  let result = await main({ httpMethod: "OPTIONS", headers: { origin } });
  assert.equal(result.statusCode, 204);
  assert.equal(result.headers["Access-Control-Allow-Origin"], origin);

  result = await main({ httpMethod: "POST", headers: { origin: "https://evil.example" }, body: "{}" });
  assert.equal(result.statusCode, 403);
  assert.equal(result.headers["Access-Control-Allow-Origin"], undefined);

  result = await main({ httpMethod: "POST", headers: { origin }, body: "{" });
  assert.equal(result.statusCode, 400);

  result = await main({ httpMethod: "POST", headers: { origin }, body: JSON.stringify({ text: "" }) });
  assert.equal(result.statusCode, 400);

  result = await main({ httpMethod: "POST", headers: { origin }, body: JSON.stringify({ text: "字".repeat(1201) }) });
  assert.equal(result.statusCode, 400);

  // The Edge TTS provider is an external online service and must not be mocked as the
  // retired Tencent SDK. Accept either a real audio response or a clearly reported
  // upstream failure so an external outage cannot block unrelated SN Director releases.
  result = await main({ httpMethod: "POST", headers: { origin }, body: JSON.stringify({ text: "你好，欢迎光临。" }) });
  if (result.statusCode === 200) {
    const body = JSON.parse(result.body);
    assert.ok(body.audioBase64);
    assert.equal(body.provider, "EdgeTTS");
  } else {
    assert.equal(result.statusCode, 502);
    assert.equal(JSON.parse(result.body).error, "edge_tts_failed");
  }

  console.log("PASS: TTS CORS, input validation and Edge TTS success/error response contract.");
})().catch(error => { console.error(error); process.exitCode = 1; });
