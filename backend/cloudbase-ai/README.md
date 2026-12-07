# SN Tencent Cloud AI Gateway

This CloudBase HTTP function is the server-side gateway for SN's merchant video workflow. Tencent credentials stay in CloudBase environment variables and are never shipped in the APK or browser bundle.

## Tencent services

| SN capability | Tencent service | Route |
|---|---|---|
| AI director and storyboard | TokenHub OpenAI-compatible vision model (Hy4-Flash) | `POST /sn-agent-ai` or `POST /v1/director/generate` |
| Image enhancement | TokenHub WAND-Enhance+ image super-resolution | `GET /v1/providers`, `POST /v1/images/upscale` |
| Dynamic hero shot | TokenHub Hunyuan Video `hy-video-v1.5` | `GET /v1/capabilities`, `POST /v1/video/generate`, `GET /v1/video/jobs/{job_id}`, `GET /v1/video/jobs/{job_id}/result` |
| Chinese narration | TokenHub Tenlai TTS `tenlai-tts-v1.0` | `GET /v1/voices`, `POST /v1/tts` |

The image enhancement adapter submits an asynchronous TokenHub task, polls its task status, downloads the resulting Tencent COS image, and returns a data URL to the app. The Hunyuan adapter submits an asynchronous TokenHub image-to-video task, polls until `succeeded`, and returns the short-lived signed Tencent COS MP4 URL. The APK downloads the MP4 directly so the CloudBase HTTP response stays below Tencent's 6 MB response limit. Large source images are resized/compressed in the client before Base64 encoding so requests stay below the 6 MB event limit. The Tenlai adapter splits long Mandarin narration into safe segments, generates each segment with a verified Tencent voice ID, downloads the resulting audio, and returns audio data URLs for the app to join without losing spoken content.

## Environment variables

Set these only in CloudBase function configuration:

| Variable | Purpose |
|---|---|
| `CLOUDBASE_ENV_ID` | CloudBase environment used to validate user sessions |
| `SN_DIRECTOR_API_KEY` | TokenHub API key; shared by director, WAND image enhancement, Hunyuan video and Tenlai TTS |
| `SN_DIRECTOR_BASE_URL` | Defaults to `https://tokenhub.tencentmaas.com/v1` |
| `SN_DIRECTOR_MODEL` | Defaults to `hy4-flash` |
| `SN_DIRECTOR_PROVIDER` | Display label for the configured Tencent model |
| `CORS_ORIGINS` | Exact allowed SN web and Android origins |
| `SN_IMAGE_UPSCALE_ENABLED` | Set by deployment after checking `GET /v1/models`; WAND-Enhance+ is disabled when `image-super-resolution` is not in the API Key allowlist |

The deploy workflow uses `TCB_SECRET_ID` and `TCB_SECRET_KEY` only to deploy the CloudBase function. The TokenHub data-plane API key is injected separately as `SN_DIRECTOR_API_KEY`. No credential is included in frontend configuration.

## Authentication and safety

- Mutating media requests require a valid CloudBase user access token.
- Browser origins are checked against an exact allowlist.
- Provider readiness routes expose only safe capability metadata, never secret values.
- Request rate limits are applied before media tasks are submitted.
- Image enhancement and video generation only run when the corresponding UI feature is explicitly enabled.
- Tencent COS result URLs are validated before the server downloads them.
- All AI providers in this gateway are Tencent Cloud TokenHub; no external provider fallback is configured.

## Local contract tests

Run:

```bash
node scripts/test-tencent-media-gateway.mjs
node --check backend/cloudbase-ai/index.js
node --check backend/cloudbase-ai/tencent-media.js
```

These tests use mocked upstream responses and do not submit live model jobs.
