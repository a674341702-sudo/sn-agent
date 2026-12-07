import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
process.env.CORS_ORIGIN = "https://example.github.io";
const { main } = require("../backend/cloudbase-ai/index.js");

let testIp = 10;
const event = (body, extra = {}) => {
  const { headers: extraHeaders = {}, ...rest } = extra;
  return {
    httpMethod: "POST",
    headers: {
      origin: "https://example.github.io",
      authorization: "Bearer cloudbase-test-access-token",
      "x-forwarded-for": "192.0.2." + testIp++,
      ...extraHeaders
    },
    body: JSON.stringify(body),
    ...rest
  };
};

(async () => {
  process.env.CLOUDBASE_ENV_ID = "test-cloudbase-env";
  process.env.TOKENHUB_API_KEY = "test-api-key";
  process.env.SN_AI_API_KEY = "self-hosted-test-key";
  process.env.SN_AI_BASE_URL = "https://qwen3vl.example/v1";
  process.env.SN_AI_MODEL = "Qwen3-VL-8B-Instruct";
  process.env.CORS_ORIGIN = "https://example.github.io";

  let response = await main({ httpMethod: "OPTIONS" });
  assert.equal(response.statusCode, 204, "CORS preflight without browser origin should pass");
  response = await main({ httpMethod: "OPTIONS", headers: { origin: "https://example.github.io" } });
  assert.equal(response.statusCode, 204, "the configured SN origin should pass CORS preflight");
  assert.equal(response.headers["Access-Control-Allow-Origin"], "https://example.github.io");
  response = await main({ httpMethod: "OPTIONS", headers: { origin: "https://evil.example" } });
  assert.equal(response.statusCode, 403, "untrusted browser origins must be rejected");
  assert.equal(response.headers["Access-Control-Allow-Origin"], undefined, "untrusted origins must never receive CORS permission");

  response = await main({ httpMethod: "POST", headers: {}, body: JSON.stringify({ media: Array.from({ length: 5 }, () => ({ dataUrl: "data:image/jpeg;base64,AAAA" })) }) });
  assert.equal(response.statusCode, 401, "native requests without Origin must still require a verified CloudBase user session");

  response = await main(event({ media: [] }));
  assert.equal(response.statusCode, 400, "empty media must be rejected");

  response = await main(event({ media: [{ dataUrl: "https://example.com/image.jpg" }] }));
  assert.equal(response.statusCode, 400, "remote image URLs must be rejected");

  const previousFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 401, json: async () => ({ error: "invalid_token" }) });
  response = await main(event({ shop: "测试", media: Array.from({ length: 5 }, () => ({ dataUrl: "data:image/jpeg;base64,AAAA" })) }, { headers: { authorization: "Bearer wrong-token" } }));
  assert.equal(response.statusCode, 401, "valid media must require a verified CloudBase user session");
  global.fetch = previousFetch;

  const validBody = {
    shop: "测试门店", industry: "餐饮美食", duration: 30,
    media: Array.from({ length: 5 }, (_, index) => ({ name: "shop-" + index + ".jpg", dataUrl: "data:image/jpeg;base64,AAAA" }))
  };
  let requestedUrl = "", requestedBody = null;
  global.fetch = async (url, options) => {
    if (String(url).endsWith('/auth/v1/user/me')) {
      return { ok: true, status: 200, json: async () => ({ sub: 'cloudbase-test-user' }) };
    }
    requestedUrl = url;
    requestedBody = JSON.parse(options.body);
    return {
      ok: true, status: 200,
      json: async () => ({ choices: [{ message: { content: JSON.stringify({
        script: "欢迎到店体验".repeat(30),
        shots: [
          { title: "开场", visual: "门头", caption: "欢迎", narration: "欢迎来到我们的门店。", seconds: 10, assetIndex: 4 },
          { title: "环境", visual: "店内", caption: "环境", narration: "这里  环境 舒适。", seconds: 5, assetIndex: 4 },
          { title: "产品", visual: "菜品", caption: "招牌", narration: "招牌菜品值得一试。", seconds: 5, assetIndex: 99 },
          { title: "细节", visual: "细节", caption: "品质", narration: "每处细节都认真准备。", seconds: 5, assetIndex: 2 },
          { title: "结尾", visual: "门店", caption: "到店", narration: "欢迎到店体验。", seconds: 5, assetIndex: 1 }
        ]
      }) } }] })
    };
  };
  response = await main(event(validBody, { headers: { origin: "https://example.github.io", "x-forwarded-for": "198.51.100.80" } }));
  assert.equal(response.statusCode, 200, "valid model response should pass");
  const result = JSON.parse(response.body);
  assert.equal(result.success, true);
  assert.equal(response.headers["Access-Control-Allow-Origin"], "https://example.github.io", "successful AI responses must retain the allowed browser origin");
  assert.ok([...result.script].length <= 130, "30-second narration must be capped to a speakable length");
  assert.equal(result.script, result.shots.map(shot => shot.narration).join(""), "displayed script must exactly match the per-shot narration sent to TTS");
  assert.ok(result.shots.every(shot => shot.narration), "all AI-directed shots must carry narration segments");
  assert.equal(result.shots[1].narration, "这里 环境 舒适。", "per-shot narration whitespace must be normalized before TTS");
  assert.equal(requestedUrl, "https://qwen3vl.example/v1/chat/completions", "self-hosted OpenAI-compatible endpoint must be used");
  assert.equal(requestedBody.model, "Qwen3-VL-8B-Instruct", "self-hosted vision model selection must be configurable");
  assert.equal(requestedBody.enable_thinking, false, "Bailian-compatible calls should disable extra reasoning tokens using the supported parameter");
  assert.equal(result.provider, "Self-hosted OpenAI-compatible model");
  assert.match(requestedBody.messages[0].content[0].text, /shots数量必须为5个/ , "director prompt must plan exactly one shot per uploaded photo");
  assert.match(requestedBody.messages[0].content[0].text, /门头\/外观→大堂或公共环境→客房整体→床品\/卫浴\/设施细节→预订引导/, "hotel storyboard must reveal the hotel in a coherent storefront-to-room sequence");
  assert.match(requestedBody.messages[0].content[0].text, /门头→用餐环境→招牌菜→食材或制作细节→到店引导/, "restaurant storyboard must reveal the store before its signature dishes");
  assert.ok(requestedBody.messages[0].content[0].text.includes("本镜头单独朗读的中文旁白"), "each shot must include its own narration segment");
  assert.ok(requestedBody.messages[0].content[0].text.includes("所有镜头 narration 按顺序拼接后应与 script 内容一致"), "shot narrations must form the complete voiceover in scene order");
  assert.match(requestedBody.messages[0].content[0].text, /30秒约90至130个汉字/, "narration length must match a 30-second ad");
  assert.equal(result.shots.length, 5, "all five merchant photos must receive a shot");
  assert.equal(result.storyboard.length, 5, "director-compatible storyboard must be returned alongside legacy shots");
  assert.deepEqual(result.storyboard.map(shot => shot.asset_index).sort((a, b) => a - b), [0, 1, 2, 3, 4], "storyboard asset indexes must map every uploaded photo exactly once for the frontend timeline");
  assert.ok(result.storyboard.every(shot => Number.isFinite(shot.duration_seconds)), "storyboard durations must be ready for the local timeline");
  assert.equal(result.shots.reduce((sum, shot) => sum + shot.seconds, 0), 30, "shot durations must exactly match video duration");
  assert.equal(result.shots[0].assetIndex, 0, "the first uploaded storefront photo must be the opening shot");
  assert.deepEqual([...new Set(result.shots.map(shot => shot.assetIndex))].sort(), [0, 1, 2, 3, 4], "every uploaded photo must be used exactly once");
  assert.ok(result.shots.every(shot => Number.isInteger(shot.seconds) && shot.seconds >= 1), "all shot durations must be positive integers");
  assert.ok(result.shots.every(shot => Number.isInteger(shot.assetIndex)), "all shots must map to an uploaded asset");

  // TokenHub-compatible content blocks and fenced JSON must be normalized before parsing.
  global.fetch = async url => String(url).endsWith('/auth/v1/user/me')
    ? ({ ok: true, status: 200, json: async () => ({ sub: 'cloudbase-json-block-user' }) })
    : ({
      ok: true, status: 200,
      json: async () => ({ choices: [{ message: { content: [{
        type: "text",
        text: "导演方案如下：\\n```json\\n" + JSON.stringify({
          script: "欢迎到店体验。",
          shots: Array.from({ length: 5 }, (_, index) => ({
            title: "镜头" + index, visual: "真实素材", caption: "到店",
            narration: "欢迎到店体验。", seconds: 6, assetIndex: index
          }))
        }) + "\\n```"
      }] } }] })
    });
  response = await main(event(validBody));
  assert.equal(response.statusCode, 200, "text-block and fenced JSON model responses must be parsed successfully");

  // Responses using the Responses-style output/content envelope must also parse.
  global.fetch = async url => String(url).endsWith('/auth/v1/user/me')
    ? ({ ok: true, status: 200, json: async () => ({ sub: 'cloudbase-output-envelope-user' }) })
    : ({
      ok: true, status: 200,
      json: async () => ({ output: [{ type: "message", content: [{
        type: "output_text",
        text: JSON.stringify({
          script: "欢迎到店体验。",
          shots: Array.from({ length: 5 }, (_, index) => ({
            title: "镜头" + index, visual: "真实素材", caption: "到店",
            narration: "欢迎到店体验。", seconds: 6, assetIndex: index
          }))
        })
      }] }] })
    });
  response = await main(event(validBody));
  assert.equal(response.statusCode, 200, "Responses-style output content must be extracted and parsed");

  // Normalize alternate but common director schemas: storyboard + snake_case fields.
  global.fetch = async url => String(url).endsWith('/auth/v1/user/me')
    ? ({ ok: true, status: 200, json: async () => ({ sub: 'cloudbase-storyboard-alias-user' }) })
    : ({
      ok: true, status: 200,
      json: async () => ({ choices: [{ message: { content: JSON.stringify({
        storyboard: Array.from({ length: 5 }, (_, index) => ({
          title: "镜头" + index, description: "真实素材", subtitle: "到店",
          voiceover: "欢迎到店体验。", duration_seconds: 6, asset_index: index,
          shotSize: "medium", storyBeat: index === 0 ? "hook" : "detail"
        }))
      }) } }] })
    });
  response = await main(event(validBody));
  assert.equal(response.statusCode, 200, "storyboard and snake_case director fields must be normalized");
  const aliasResult = JSON.parse(response.body);
  assert.equal(aliasResult.script, aliasResult.shots.map(shot => shot.narration).join(""), "script may be assembled from complete per-shot voiceover when top-level script is omitted");
  assert.deepEqual(aliasResult.shots.map(shot => shot.assetIndex), [0, 1, 2, 3, 4], "asset_index aliases must map every uploaded photo");
  assert.equal(aliasResult.shots.reduce((sum, shot) => sum + shot.seconds, 0), 30, "duration_seconds aliases must preserve total duration");
  assert.equal(aliasResult.shots[1].visual, "真实素材", "description aliases must map to shot visuals");
  assert.equal(aliasResult.shots[1].caption, "到店", "subtitle aliases must map to captions");

  // Capacitor/native APK requests may omit an Origin header. They must
  // still authenticate with a real CloudBase user token before model inference.
  const nativeRequest = event(validBody, {
    headers: { authorization: "Bearer cloudbase-native-access-token", "x-forwarded-for": "198.51.100.81" }
  });
  delete nativeRequest.headers.origin;
  global.fetch = async (url) => String(url).endsWith('/auth/v1/user/me')
    ? ({ ok: true, status: 200, json: async () => ({ sub: 'cloudbase-native-user' }) })
    : ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({
      script: "欢迎到店体验。",
      shots: Array.from({ length: 5 }, (_, index) => ({
        title: "镜头" + index, visual: "真实素材", caption: "到店",
        narration: "欢迎到店体验。", seconds: 6, assetIndex: index
      }))
    }) } }] }) });
  response = await main(nativeRequest);
  assert.equal(response.statusCode, 200, "native APK requests without Origin must pass after CloudBase token verification");
  assert.equal(response.headers["Access-Control-Allow-Origin"], undefined, "native requests without Origin must not receive a fabricated browser CORS origin");

  global.fetch = async url => String(url).endsWith('/auth/v1/user/me')
    ? ({ ok: true, status: 200, json: async () => ({ sub: 'cloudbase-test-user-2' }) })
    : ({ ok: false, status: 429, json: async () => ({ error: { message: "rate limited" } }) });
  response = await main(event(validBody));
  assert.equal(response.statusCode, 429, "provider rate limits should be preserved");

  global.fetch = async url => String(url).endsWith('/auth/v1/user/me')
    ? ({ ok: true, status: 200, json: async () => ({ sub: 'cloudbase-test-user-3' }) })
    : ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "not json" } }] }) });
  response = await main(event(validBody));
  assert.equal(response.statusCode, 502, "invalid model JSON should fail clearly");

  console.log("PASS: AI backend preflight, origin checks, input validation, model response, exact shot timing, rate limit and invalid JSON.");
})().catch(error => { console.error(error); process.exit(1); });
