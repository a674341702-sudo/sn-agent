# SN Tencent Cloud AI Gateway

This CloudBase HTTP function is the server-side gateway for SN's merchant video workflow. Tencent credentials stay in CloudBase environment variables and are never shipped in the APK or browser bundle.

## Tencent services

| SN capability | Tencent service | Route |
|---|---|---|
| AI director and storyboard | TokenHub OpenAI-compatible vision model (Hy4-Flash) | `POST /sn-agent-ai` or `POST /v1/director/generate` |
| Image enhancement | TokenHub WAND-Enhance+ image super-resolution | `GET /v1/providers`, `POST /v1/images/upscale` |
| Dynamic hero shot | Tencent Hunyuan Video image-to-video | `GET /v1/capabilities`, `POST /v1/video/generate`, `GET /v1/video/jobs/{job_id}`, `GET /v1/video/jobs/{job_id}/result` |

The image enhancement adapter submits an asynchronous TokenHub task, polls its task status, downloads the resulting Tencent COS image, and returns a data URL to the app. The Hunyuan adapter signs Tencent Cloud API 3.0 requests server-side using TC3-HMAC-SHA256, submits an image-to-video job, polls its status, and returns the generated MP4 data URL.

## Environment variables

Set these only in CloudBase function configuration:

| Variable | Purpose |
|---|---|
| `CLOUDBASE_ENV_ID` | CloudBase environment used to validate user sessions |
| `SN_DIRECTOR_API_KEY` | TokenHub API key; preferred key for director and WAND image enhancement |
| `SN_DIRECTOR_BASE_URL` | Defaults to `https://tokenhub.tencentmaas.com/v1` |
| `SN_DIRECTOR_MODEL` | Defaults to `hy4-flash` |
| `SN_DIRECTOR_PROVIDER` | Display label for the configured Tencent model |
| `TENCENTCLOUD_SECRET_ID` | Tencent Cloud API SecretId for Hunyuan Video |
| `TENCENTCLOUD_SECRET_KEY` | Tencent Cloud API SecretKey for Hunyuan Video |
| `TENCENTCLOUD_REGION` | Hunyuan API region; defaults to `ap-shanghai` |
| `CORS_ORIGINS` | Exact allowed SN web and Android origins |

The deploy workflow maps the existing GitHub Actions secrets `TCB_SECRET_ID` and `TCB_SECRET_KEY` into the CloudBase function environment for Tencent API signing. No credential is included in frontend configuration.

## Authentication and safety

- Mutating media requests require a valid CloudBase user access token.
- Browser origins are checked against an exact allowlist.
- Provider readiness routes expose only safe capability metadata, never secret values.
- Request rate limits are applied before paid/hosted media tasks are submitted.
- Image enhancement and video generation only run when the corresponding UI feature is explicitly enabled.
- Tencent COS result URLs are validated before the server downloads them.
- Video generation uses the Tencent Hunyuan Video API; no external provider fallback is configured.

## Local contract tests

Run:

```bash
node scripts/test-tencent-media-gateway.mjs
node --check backend/cloudbase-ai/index.js
node --check backend/cloudbase-ai/tencent-media.js
```

These tests use mocked upstream responses and do not submit paid jobs.
