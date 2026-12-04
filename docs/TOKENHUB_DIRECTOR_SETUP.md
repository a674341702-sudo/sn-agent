# Tencent TokenHub — SN AI Director Setup

This is the first real-provider integration target for SN. It reuses the existing
server-side `director_llm` slot and OpenAI-compatible chat adapter. No browser
or Android bundle should ever contain the TokenHub API key.

## Mainland endpoint

- Region: Guangzhou (mainland China)
- Base URL: `https://tokenhub.tencentmaas.com`
- Chat endpoint: `/v1/chat/completions`
- Authentication: `Authorization: Bearer <API_KEY>`
- Suggested text model: `deepseek-v4.1-flash-1017`

The model ID is a documented current TokenHub model ID, not a guarantee that it
is included in a particular account's free package. Before enabling calls, open
TokenHub's model plaza and confirm that the selected model has an active free
experience quota for this account. If the console lists a different free text
model, use that exact model ID instead.

## Console preparation

1. Sign in to Tencent Cloud and open TokenHub.
2. Select the Guangzhou / mainland site.
3. Claim the new-user free experience package and select a text model that is
   explicitly included in the package.
4. Create an API Key. Restrict its accessible model scope to the selected model
   where the console permits it. Set a quota cap if available.
5. Do not send the key in chat, commit it to GitHub, or put it in
   `public/xiaozhi-config.js` or an Android build.

## Server environment variables

Set these only in the backend hosting platform's secret/environment settings:

```dotenv
SN_DIRECTOR_PROVIDER=tencent-tokenhub
SN_DIRECTOR_BASE_URL=https://tokenhub.tencentmaas.com
SN_DIRECTOR_API_KEY=<secret stored in hosting environment>
SN_DIRECTOR_MODEL=deepseek-v4.1-flash-1017
SN_DIRECTOR_API_PATH=/v1/chat/completions
```

Keep remote calls disabled while preparing credentials:

```dotenv
SN_PROVIDER_CALLS_ENABLED=false
SN_PROVIDER_DAILY_CALL_LIMIT=0
```

After confirming the account's free quota, model scope, and server deployment,
an administrator may enable only a small controlled test window by setting
`SN_PROVIDER_CALLS_ENABLED=true` and a low positive
`SN_PROVIDER_DAILY_CALL_LIMIT`. This is an explicit action because a free
package can expire or run out; the gateway cannot guarantee that an upstream
call will remain free.

## Acceptance checklist

- `GET /v1/providers` reports director configured/enabled without exposing a key.
- `GET /v1/capabilities` reports director enabled only when calls are enabled.
- One test request to `POST /v1/director/generate` returns a valid script and
  storyboard with valid source asset indices.
- Verify one real SN project uses the returned plan.
- Verify the TokenHub console usage remains within the free package.
- Only then mark this provider verified in the integration matrix.

## Official documentation

- Quick start: https://cloud.tencent.com/document/product/1823/130058
- API usage: https://cloud.tencent.com/document/product/1823/130078
- Language model guide: https://cloud.tencent.com/document/product/1823/130079
