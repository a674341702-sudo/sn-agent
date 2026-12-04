# HappyHorse 1.1 I2V adapter (CloudBase Node.js 20)

This module is an isolated server-side adapter for the SN CloudBase HTTP function. It does not run a generation request when imported and does not expose the API key to the browser.

## Environment variables

- `DASHSCOPE_API_KEY`: server-side Model Studio API key.
- `DASHSCOPE_VIDEO_ENDPOINT`: exact Beijing workspace endpoint ending in `/api/v1/services/aigc/video-generation/video-synthesis`. Use the workspace-specific URL shown in the Model Studio console. Never put the key in GitHub Pages or client code.

## Functions

- `createHappyHorseTask({ imageUrl, prompt, resolution='480P', duration=5 })`: submits one first-frame I2V task and returns `task_id`.
- `getHappyHorseTask({ taskId })`: queries the task. On `SUCCEEDED`, returns the temporary `video_url`.

The documented task query URL is derived from the configured workspace endpoint origin: `GET {origin}/api/v1/tasks/{task_id}`.

## Safety and quota

- Importing this module and running its tests never call Model Studio.
- A real generation call happens only when an HTTP route explicitly invokes `createHappyHorseTask`.
- Defaults are 480P and 5 seconds. Do not call the route repeatedly: each create request may consume video quota.
- The input image must already have a public HTTPS URL accessible to Model Studio. This module does not upload files or create public URLs.
- Model Studio result URLs are temporary (24 hours); download/store the MP4 promptly after success.
- No polling loop is run inside the CloudBase function; the client polls the status route separately.
- API errors are sanitized and the API key is never returned.

## Tests

Run `node --test` from this directory. Tests use mocked fetch and do not consume any API quota.

## Integration status

This is an adapter module, not a deployed endpoint by itself. The CloudBase `index.js` route wiring and image storage/upload path must be integrated and verified separately before pointing SN at it.
