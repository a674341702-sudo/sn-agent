# SN Tencent Cloud AI Gateway

This CloudBase HTTP function is the server-side gateway for SN's merchant video workflow. Tencent credentials stay in CloudBase environment variables and are never shipped in the APK or browser bundle.

## Tencent services

| SN capability | Tencent service | Route |
|---|---|---|
| AI director and storyboard | TokenHub OpenAI-compatible vision model (Hy4-Flash) | `POST /sn-agent-ai` or `POST /v1/director/generate` |
| Image enhancement | Tencent Cloud TIIA `EnhanceImage` | `GET /v1/providers`, `POST /v1/images/upscale` |
| Dynamic hero shot | Tencent Cloud Hunyuan Video VCLM API `SubmitImageToVideoGeneralJob` | `GET /v1/capabilities`, `POST /v1/video/generate`, `GET /v1/video/jobs/{job_id}`, `GET /v1/video/jobs/{job_id}/result` |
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
