# CloudBase AI Director Adapter

This function accepts 5–10 compressed image data URLs from the SN frontend, forwards them to an OpenAI-compatible vision-language model, and returns a Chinese narration script plus one unique shot per image.

## Environment variables

Set these only in the CloudBase function environment, never in GitHub Pages or browser code:

| Variable | Required | Description |
|---|---|---|
| `SN_AI_TOKEN` | Yes | Random secret used by the SN frontend to authenticate to this function |\n| `SN_DIRECTOR_API_KEY` | Optional preferred | Shared provider registry key for the director model; takes precedence over legacy `SN_AI_API_KEY` |\n| `SN_DIRECTOR_BASE_URL` | Optional preferred | Shared provider registry OpenAI-compatible base URL |\n| `SN_DIRECTOR_MODEL` | Optional preferred | Shared provider registry model ID |\n| `SN_DIRECTOR_PROVIDER` | Optional preferred | Shared provider registry display label |
| `SN_AI_BASE_URL` | Yes for self-hosted model | OpenAI-compatible base URL, e.g. `https://your-model-host.example/v1` |
| `SN_AI_API_KEY` | Yes for protected model endpoint | API key for the model server |
| `SN_AI_MODEL` | Yes | Model ID exposed by the serving endpoint |
| `SN_AI_PROVIDER` | Optional | Friendly provider label in the UI |
| `CORS_ORIGIN` | Recommended | Exact allowed SN Pages origin |

The code accepts the shared SN provider registry variables `SN_DIRECTOR_*` first, then retains legacy `SN_AI_*` and `TOKENHUB_*` variables as compatibility fallbacks. The browser-to-function token `SN_AI_TOKEN` remains a separate credential and is never used as a model API key. The default TokenHub URL is not a free/self-hosted guarantee.

## Recommended vision model setup

Qwen3-VL is the selected open-source vision-language model. The official project recommends vLLM >= 0.11.0 for serving and exposes an OpenAI-style API.

Start with a smaller Instruct checkpoint compatible with the available GPU, for example:

```bash
pip install -U "vllm>=0.11.0" qwen-vl-utils==0.0.14
vllm serve Qwen/Qwen3-VL-4B-Instruct --host 0.0.0.0 --port 8000
```

Then configure CloudBase:

```text
SN_AI_BASE_URL=https://your-secure-model-host.example/v1
SN_AI_MODEL=Qwen/Qwen3-VL-4B-Instruct
SN_AI_API_KEY=<server-side-model-api-key>
SN_AI_PROVIDER=Qwen3-VL
SN_AI_TOKEN=<a-separate-long-random-SN-function-token>
CORS_ORIGIN=https://a674341702-sudo.github.io
```

The model server must accept multimodal OpenAI Chat Completions content with `text` and `image_url` items. Verify this exact request format against the chosen vLLM version before connecting the production frontend.

## Alibaba Cloud Bailian (managed vision model)

The AI function is OpenAI-compatible and can call Bailian without self-hosting a GPU model. For a mainland-China account, confirm the model and free-quota eligibility in the **Beijing region** before enabling calls. The currently documented compatible endpoint is:

```text
SN_AI_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
SN_AI_MODEL=qwen3-vl-plus
SN_AI_PROVIDER=阿里云百炼 Qwen-VL
```

Bailian's OpenAI-compatible vision API accepts the image content format already sent by this function. Workspace-specific regional endpoints may also be used; see the official [OpenAI Vision compatibility guide](https://www.alibabacloud.com/help/zh/model-studio/qwen-vl-compatible-with-openai).

**Free quota is conditional, not a promise of permanently free service.** Eligibility, region, supported model, balance and expiry are account-specific; the current official quota documentation describes a limited 90-day trial and says normal pay-as-you-go billing may begin after the quota is exhausted. Turn on the provider's "stop when free quota is exhausted" /安心模式 control before testing. Do not enable paid deployment or provision GPU instances for this route.

## Deploy the CloudBase AI function with GitHub Actions

The workflow `.github/workflows/deploy-ai-cloudbase.yml` deploys `sn-agent-cloudbase-ai` as an HTTP function at `/sn-agent-ai`, sets a 60-second function timeout, and configures model credentials only in CloudBase environment variables.

Add these GitHub Actions repository secrets before running **Actions → Deploy SN AI Director to Tencent CloudBase → Run workflow**:

| Secret | Value |
|---|---|
| `TCB_ENV_ID` | Existing Tencent CloudBase environment ID |
| `TCB_SECRET_ID` | Tencent CloudBase deployment credential ID |
| `TCB_SECRET_KEY` | Tencent CloudBase deployment credential key |
| `SN_AI_TOKEN` | A separate random secret, at least 32 characters; this is the browser-to-function bearer token |
| `SN_DIRECTOR_API_KEY` | Preferred shared provider registry key; never put it in the web page |\n| `SN_DIRECTOR_BASE_URL` | Preferred shared provider endpoint |\n| `SN_DIRECTOR_MODEL` | Preferred shared provider model ID |\n| `SN_DIRECTOR_PROVIDER` | Preferred provider label |\n| `SN_AI_API_KEY` | Legacy-compatible Bailian API Key; `SN_DIRECTOR_API_KEY` takes precedence |
| `SN_AI_BASE_URL` | Legacy-compatible endpoint fallback; defaults to the Beijing compatible endpoint above |
| `SN_AI_MODEL` | Legacy-compatible model fallback; defaults to `qwen3-vl-plus` |
| `SN_AI_PROVIDER` | Optional display label |

After deployment, obtain the HTTP function's HTTPS URL from CloudBase and enter that URL plus the `SN_AI_TOKEN` into the page's advanced AI settings. The browser token and model API key are different secrets. Never use the model API key as the browser token.

The deployment workflow requires a model API key and a separate SN token. It does not create paid resources or generate a model key. A successful deployment only means the function is online; verify the model call and image understanding with a real 5–10-photo test before calling the AI director operational.

## Request/response contract

Request fields: `shop`, `industry`, `selling`, `audience`, `action`, `requirements`, `duration` (30/45/60), and `media[]` where each media item has `name` and a JPEG/PNG/WebP `dataUrl`.

Response fields:
- `success`, `provider`, `model`
- `script`: Chinese narration text
- `shots[]`: `title`, `visual`, `caption`, `seconds`, `assetIndex`

The backend normalizer forces the first uploaded photo to be the opening shot, maps every uploaded image exactly once, and allocates an exact total duration. Per-shot narration is normalized and combined into the master script before it is returned.

## Security

- Do not commit API keys or SN tokens.
- Put model API credentials only in CloudBase environment variables.
- Use HTTPS, an exact CORS allowlist, request limits and rate limiting at the public gateway.
- Keep the SN function token separate from the model API key.
- Review provider and model license terms before commercial use.
