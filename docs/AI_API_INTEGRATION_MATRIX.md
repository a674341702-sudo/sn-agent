# SN AI API Integration Matrix

Last audited: 2026-12-04

This document records the code-level integration boundary. A route or passing contract test does **not** mean a real upstream provider is configured, enabled, reachable, free, or commercially licensed.

## Unified service endpoints

| SN endpoint | Provider slot / implementation | Frontend integration | Verification |
|---|---|---|---|
| `GET /health` | Local TTS engine or configured TTS metadata | Remote TTS readiness | Contract / workflow checks; phone runtime still required |
| `GET /v1/providers` | Provider registry; credentials are never returned | Director and capability preflight | CI |
| `GET /v1/capabilities` | Executable capability report | Image-to-video capability preflight | CI |
| `POST /v1/director/generate` | `director_llm` | Merchant director bridge; normalizes storyboard and asset indices | Director contract tests |
| `POST /v1/media/vision` | `vision_analysis` | Merchant image/video asset understanding | Media analysis contract tests |
| `POST /v1/video/vision` | `vision_analysis` | Reference-video keyframe understanding | Backend route / provider contract |
| `POST /v1/video/analyze` | Local PySceneDetect cut detector; no external provider | Reference-video cut/rhythm analysis route | Reference-video cut tests |
| `GET /v1/voices` | TTS engine/provider voice catalogue | Voice catalogue lookup | TTS contract checks |
| `POST /v1/tts` | `tts` or configured local TTS engine | Merchant narration; Android system TTS fallback is separately labeled | TTS and narration tests |
| `POST /v1/music/generate` | `music` | Optional music generation; requires valid audio and explicit commercial-use/license headers | Music contract tests |
| `POST /v1/video/generate` | `image_to_video` | Explicit opt-in image-to-video hero shot; local motion remains fallback | Video job / MP4 contract tests |
| `GET /v1/video/jobs/{job_id}` | `image_to_video` status | Async job polling | Video job tests |
| `GET /v1/video/jobs/{job_id}/result` | `image_to_video` result | Validated MP4 download | MP4 signature / size tests |
| `POST /v1/images/generate` | `image_generation` | Optional visual inspiration panel; output is never inserted into merchant source assets or final video automatically | Image response validation tests |
| `POST /v1/images/upscale` | `upscale` | Optional first-hero-image enhancement; opt-in only | Image response validation tests |
| `POST /v1/audio/transcriptions` | `asr` | Creator audio upload → Chinese transcription → append to creator brief | ASR adapter and backend contract tests |

## Provider configuration (server-side only)

Each provider slot uses the corresponding environment variables. Never put API keys in browser code, APK assets, public repository files, or client configuration.

| Slot | Environment variable prefix |
|---|---|
| Director LLM | `SN_DIRECTOR_PROVIDER`, `SN_DIRECTOR_BASE_URL`, `SN_DIRECTOR_API_KEY`, `SN_DIRECTOR_MODEL`, optional `SN_DIRECTOR_API_PATH` |
| Vision | `SN_VISION_PROVIDER`, `SN_VISION_BASE_URL`, `SN_VISION_API_KEY`, `SN_VISION_MODEL`, optional `SN_VISION_API_PATH` |
| TTS | `SN_TTS_PROVIDER`, `SN_TTS_BASE_URL`, `SN_TTS_API_KEY`, `SN_TTS_MODEL`, optional `SN_TTS_API_PATH`, optional `SN_TTS_VOICE_MAP` |
| ASR | `SN_ASR_PROVIDER`, `SN_ASR_BASE_URL`, `SN_ASR_API_KEY`, `SN_ASR_MODEL`, optional `SN_ASR_API_PATH` |
| Music | `SN_MUSIC_PROVIDER`, `SN_MUSIC_BASE_URL`, `SN_MUSIC_API_KEY`, `SN_MUSIC_MODEL`, optional `SN_MUSIC_API_PATH` |
| Image generation | `SN_IMAGE_PROVIDER`, `SN_IMAGE_BASE_URL`, `SN_IMAGE_API_KEY`, `SN_IMAGE_MODEL`, optional `SN_IMAGE_API_PATH` |
| Image-to-video | `SN_VIDEO_PROVIDER`, `SN_VIDEO_BASE_URL`, `SN_VIDEO_API_KEY`, `SN_VIDEO_MODEL`, optional `SN_VIDEO_API_PATH` |
| Upscale | `SN_UPSCALE_PROVIDER`, `SN_UPSCALE_BASE_URL`, `SN_UPSCALE_API_KEY`, `SN_UPSCALE_MODEL`, optional `SN_UPSCALE_API_PATH` |

Remote calls remain fail-closed. To enable them, an administrator must deliberately set `SN_PROVIDER_CALLS_ENABLED=true` and a positive `SN_PROVIDER_DAILY_CALL_LIMIT`. Video job polling/result retrieval has a separate `SN_PROVIDER_STATUS_DAILY_CALL_LIMIT`. Do not enable these until provider pricing, mainland network reachability, quota, data handling, and commercial rights have been checked.

## Separate storage integration

CloudBase media storage is not an AI provider slot. It uses the existing CloudBase client configuration, anonymous/session authorization, private `sn-media` bucket policy, and signed access flow. The browser/device upload still requires a real-device acceptance test.

## Acceptance sequence before adding API credentials

1. Run SN Core CI, frontend build verification, and Merchant Production API Tests.
2. Configure one provider slot at a time on the server only; leave all other slots disabled.
3. Verify provider registry and capabilities report the slot accurately without exposing secrets.
4. Make one controlled smoke test, verify response format, error handling, quota accounting, and actual output quality.
5. Verify the generated output enters the intended SN workflow. AI inspiration images must remain separate from real merchant media.
6. Test on an Android phone using real merchant media, Chinese narration, music, preview, and MP4 export.
7. Only then record the provider as verified. Contract tests alone are not a real-provider acceptance.
