# SN full Xiaozhi engine migration

This branch restores the complete browser video-production application from
[a674341702-sudo/xiaozhi-video-studio](https://github.com/a674341702-sudo/xiaozhi-video-studio)
into the SN repository rather than rebuilding its capabilities.

Imported together: the complete `src/` editor and merchant-production modules,
`scripts/` regression suite, `public/` runtime assets, Vite and npm build
configuration, FFmpeg WASM setup, local project storage, multi-track timeline,
audio mixing, TTS client, subtitles, photo motion, director/storyboard bridge,
reference-video tools, image-to-video client, and the existing backend services
and tests from the source repository.

The 32 MB FFmpeg WASM binary is generated from the npm dependency during the
existing `prebuild` step; it is intentionally not duplicated as a Git blob.
The SN-only CloudBase AI/TTS backend directories and SN documentation/tests
are retained alongside the imported production engine.

The simplified SN-only static page is replaced by the full SN-branded editor
entry point. The homepage and merchant director flow from the full engine are
preserved. GitHub Pages base path is changed to `/sn-agent/`.

No claim of successful runtime integration is made until the GitHub Actions
regression suite and production build pass. Image-to-video inference still
requires a configured GPU provider; importing its client does not create free
GPU capacity or make that remote model service available automatically.
