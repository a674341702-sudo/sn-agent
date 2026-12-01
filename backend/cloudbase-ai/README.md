# CloudBase AI Director Adapter

This function accepts 5–10 compressed image data URLs from the SN frontend, forwards them to an OpenAI-compatible vision-language model, and returns a Chinese narration script plus one unique shot per image.

## Environment variables

Set these only in the CloudBase function environment, never in GitHub Pages or browser code:

| Variable | Required | Description |
|---|---|---|
| `SN_AI_TOKEN` | Yes | Random secret used by the SN frontend to authenticate to this function |
| `SN_AI_BASE_URL` | Yes for self-hosted model | OpenAI-compatible base URL, e.g. `https://your-model-host.example/v1` |
| `SN_AI_API_KEY` | Yes for protected model endpoint | API key for the model server |
| `SN_AI_MODEL` | Yes | Model ID exposed by the serving endpoint |
| `SN_AI_PROVIDER` | Optional | Friendly provider label in the UI |
| `CORS_ORIGIN` | Recommended | Exact allowed SN Pages origin |

The code retains legacy `TOKENHUB_API_KEY`, `TOKENHUB_BASE_URL`, and `TOKENHUB_MODEL` environment variables as compatibility fallbacks. The default TokenHub URL is not a free/self-hosted guarantee.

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

## Request/response contract

Request fields: `shop`, `industry`, `selling`, `audience`, `action`, `requirements`, `duration` (30/45/60), and `media[]` where each media item has `name` and a JPEG/PNG/WebP `dataUrl`.

Response fields:
- `success`, `provider`, `model`
- `script`: Chinese narration text
- `shots[]`: `title`, `visual`, `caption`, `seconds`, `assetIndex`

The backend normalizer forces the first uploaded photo to be the opening shot, maps every uploaded image exactly once, and allocates an exact total duration.

## Security

- Do not commit API keys or SN tokens.
- Put model API credentials only in CloudBase environment variables.
- Use HTTPS, an exact CORS allowlist, request limits and rate limiting at the public gateway.
- Keep the SN function token separate from the model API key.
- Review provider and model license terms before commercial use.
