#!/usr/bin/env bash
set -euo pipefail

export XIAOZHI_TTS_ENGINE="${XIAOZHI_TTS_ENGINE:-edge}"
exec uvicorn app:app --host 0.0.0.0 --port 7860 --workers 1
