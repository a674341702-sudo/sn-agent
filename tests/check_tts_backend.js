const assert = require("node:assert/strict");
process.env.CORS_ORIGIN = "https://a674341702-sudo.github.io";
process.env.TTS_API_TOKEN = "t".repeat(40);
process.env.TTS_PUBLIC_PREVIEW = "true";
delete process.env.TTS_SECRET_ID;
delete process.env.TTS_SECRET_KEY;
delete process.env.TENCENTCLOUD_SECRET_ID;
delete process.env.TENCENTCLOUD_SECRET_KEY;
delete process.env.TENCENT_SECRET_ID;
delete process.env.TENCENT_SECRET_KEY;
const { main } = require("../backend/cloudbase-tts/index.js");
const origin = process.env.CORS_ORIGIN;

(async () => {
  let result = await main({ httpMethod: "OPTIONS", headers: { origin } });
  assert.equal(result.statusCode, 204);
  assert.equal(result.headers["Access-Control-Allow-Origin"], undefined, "CloudBase HTTP gateway supplies CORS headers; function must not duplicate them");

  result = await main({ httpMethod: "POST", headers: { origin: "https://evil.example" }, body: "{}" });
  assert.equal(result.statusCode, 403);
  assert.equal(result.headers["Access-Control-Allow-Origin"], undefined);

  result = await main({ httpMethod: "POST", headers: { origin }, body: "{" });
  assert.equal(result.statusCode, 400);

  result = await main({ httpMethod: "POST", headers: { origin }, body: JSON.stringify({ text: "" }) });
  assert.equal(result.statusCode, 400);

  result = await main({ httpMethod: "POST", headers: { origin }, body: JSON.stringify({ text: "字".repeat(146) }) });
  assert.equal(result.statusCode, 400);

  result = await main({ httpMethod: "POST", headers: { origin }, body: JSON.stringify({ text: "你好，欢迎光临。" }) });
  assert.equal(result.statusCode, 502);
  const error = JSON.parse(result.body);
  assert.equal(error.error, "tencent_tts_failed");
  assert.match(error.message, /SecretId/);

  console.log("PASS: Tencent TTS CORS, input validation and missing-credentials handling.");
})().catch(error => { console.error(error); process.exitCode = 1; });
