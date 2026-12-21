# SN Tencent Cloud AI Gateway

This CloudBase HTTP function is the server-side gateway for SN's merchant video workflow. Tencent credentials stay in CloudBase environment variables and are never shipped in the APK or browser bundle.

## Tencent services

| SN capability | Tencent service | Route |
|---|---|---|
| AI director and storyboard | TokenHub OpenAI-compatible vision model (Hy4-Flash) | `POST /sn-agent-ai` or `POST /v1/director/generate` |
| Image enhancement | Tencent Cloud TIIA `EnhanceImage` | `GET /v1/providers`, `POST /v1/images/upscale` |
| Dynamic hero shot | Tencent Cloud Hunyuan Video VCLM or Atlas Cloud multi-model video API | `GET /v1/capabilities`, `POST /v1/video/generate`, `GET /v1/video/jobs/{job_id}`, `GET /v1/video/jobs/{job_id}/result` |
| Chinese narration | Tencent Cloud TTS `TextToVoice` | `GET /v1/voices`, `POST /v1/tts` |

The image enhancement adapter calls Tencent Cloud TIIA `EnhanceImage` with TC3-HMAC-SHA256 signing and returns the enhanced image's Base64 data URL. The Hunyuan adapter submits an asynchronous Tencent VCLM image-to-video job and returns the short-lived signed Tencent COS MP4 URL. If Tencent VCLM temporarily reports resource exhaustion, SN keeps the local-motion fallback and does not call an unapproved TokenHub video model. The Android APK downloads the MP4 directly through Capacitor's native HTTP layer, avoiding WebView CORS and keeping CloudBase's 6 MB HTTP response limit clear. Source images are compressed in the APK before Base64 encoding so CloudBase request events remain below 6 MB. Mandarin narration uses Tencent Cloud `TextToVoice`, splits long copy into safe segments, and returns audio data URLs for the app to join.

## Environment variables

Set these only in CloudBase function configuration:

| Variable | Purpose |
|---|---|
| `CLOUDBASE_ENV_ID` | CloudBase environment used to validate user sessions |
| `SN_DIRECTOR_API_KEY` | TokenHub API key; used by the Hy4-Flash director |
| `SN_TENCENT_SECRET_ID` | Tencent Cloud API SecretId used by TIIA, VCLM and TextToVoice |
| `SN_TENCENT_SECRET_KEY` | Tencent Cloud API SecretKey used by TIIA, VCLM and TextToVoice |
| `SN_TENCENT_REGION` | Tencent VCLM region; defaults to `ap-guangzhou` |
| `SN_TENCENT_TIIA_REGION` | TIIA image enhancement region; defaults to `ap-shanghai` |
| `SN_TENCENT_TTS_REGION` | Tencent TextToVoice region; defaults to `ap-shanghai` |
| `SN_TENCENT_TIIA_ENABLED` | Set to `true` only after TIIA EnhanceImage is activated in Tencent Cloud; defaults to disabled |
| `SN_DIRECTOR_BASE_URL` | Defaults to `https://tokenhub.tencentmaas.com/v1` |
| `SN_DIRECTOR_MODEL` | Defaults to `hy4-flash` |
| `SN_DIRECTOR_PROVIDER` | Display label for the configured Tencent model |
| `CORS_ORIGINS` | Exact allowed SN web and Android origins |

The deploy workflow maps `TCB_SECRET_ID` and `TCB_SECRET_KEY` into the CloudBase runtime for Tencent TIIA API signing, and separately injects the TokenHub data-plane key as `SN_DIRECTOR_API_KEY`. TIIA remains disabled until `SN_TENCENT_TIIA_ENABLED=true` is explicitly set after the Tencent service is activated. No credential is included in frontend configuration.

## Authentication and safety

- Mutating media requests require a valid CloudBase user access token.
- Browser origins are checked against an exact allowlist.
- Provider readiness routes expose only safe capability metadata, never secret values.
- Request rate limits are applied before media tasks are submitted.
- Image enhancement and video generation only run when the corresponding UI feature is explicitly enabled.
- Tencent COS result URLs are validated before the server downloads them.
- All providers in this gateway are Tencent Cloud: TokenHub for Hy4-Flash and Hunyuan fallback, Tencent VCLM for primary Hunyuan Video, Tencent Cloud TTS for narration, plus TIIA for image clarity enhancement. No external provider fallback is configured.

## Local contract tests

Run:

```bash
node scripts/test-tencent-media-gateway.mjs
node --check backend/cloudbase-ai/index.js
node --check backend/cloudbase-ai/tencent-media.js
```

These tests use mocked upstream responses and do not submit live model jobs.

## Optional Atlas Cloud video engine

SN can keep Tencent Hunyuan as its current engine or select Atlas Cloud as an additional multi-model engine. Atlas credentials stay in CloudBase runtime secrets and are never shipped to the APK.

| Environment variable | Purpose |
|---|---|
| `SN_ATLAS_API_KEY` | Atlas Cloud API key |
| `SN_ATLAS_VIDEO_MODEL` | Default allowlisted Atlas video model ID |
| `SN_ATLAS_VIDEO_MODELS` | Comma-separated allowlist of model IDs SN may select per shot |
| `SN_VIDEO_PROVIDER` | `atlas_cloud` or `tencent_hunyuan`; deployment defaults to Atlas when its key and default model are present |
| `SN_VIDEO_JOB_TOKEN_SECRET` | Optional dedicated signing secret for user-bound video job tokens; existing Tencent SecretKey remains the compatibility fallback |

The Atlas adapter uses the documented upload → asynchronous prediction → result URL flow. The client can choose only a model included in the server-side allowlist; arbitrary model IDs are rejected. The API key is never accepted from the browser. Atlas generation is not called during build tests. The same CloudBase function also exposes the authenticated `/v1/video/vision` route for reference-video understanding and generated-clip visual QA. You may set `SN_VISION_MODEL` as an Actions secret. If omitted, the adapter safely reuses `SN_DIRECTOR_MODEL` only when it is a known image-capable TokenHub model (`hy4`, `hy4-flash`, `glm-5.4`, `glm-5.3-flash`, or `glm-5.3-flashx`). `SN_VISION_API_KEY` and `SN_VISION_BASE_URL` may be set separately, or the adapter reuses the existing director key/base URL. `SN_VISION_API_PATH` defaults to `/chat/completions`. When Atlas is selected, SN may generate up to five real AI hero shots per merchant video; the existing Tencent Hunyuan path remains capped at three because its live resource capacity has previously varied. The visual-QC retry is limited to one extra generation per rejected shot.

For a first Atlas test, add the Atlas secrets to the GitHub repository Actions secrets, set a default model ID and a short explicit allowlist, then run the CloudBase deployment workflow. Do not enable production generation until a real merchant photo has passed upload, generation, polling, MP4 download, and visual-QC acceptance.

## Visual quality gate

The APK samples four frames from each generated clip and compares them with the original merchant photo using the configured server-side vision model. If a configured visual judge rejects a clip, SN allows one correction generation only; if the retry still fails, it keeps the original merchant photo rather than importing a defective AI clip. If the visual judge is unavailable, the clip is marked unverified in diagnostics and no automatic pass is claimed. The endpoint uses the existing `/v1/video/vision` route with task `generated_clip_quality`; remote vision calls remain subject to the provider gateway's explicit enablement and daily call limit. The Python vision service must have `SN_VISION_BASE_URL`, `SN_VISION_API_KEY`, `SN_VISION_MODEL`, `SN_VISION_PROVIDER`, `SN_PROVIDER_CALLS_ENABLED=true`, and a positive `SN_PROVIDER_DAILY_CALL_LIMIT` configured server-side. These values are never embedded in the APK.

Reference-ad analysis uses multimodal keyframe understanding through the authenticated CloudBase vision route. If a dedicated PySceneDetect endpoint is available, SN uses its cut timing; otherwise the APK performs a lightweight local frame-histogram cut estimate and labels it as approximate. SN converts the observations into an abstract director recipe (opening hook, pacing, shot sizes, camera movement, caption rhythm) and passes it to the merchant director; source frames, source audio, logos, and branding are not copied into the merchant video.
