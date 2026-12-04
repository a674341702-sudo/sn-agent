import asyncio
import io
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
import soundfile as sf

import app


class FakeCommunicate:
    def __init__(self, text, voice):
        self.text = text
        self.voice = voice

    async def stream(self):
        yield {"type": "audio", "data": b"x" * 2048}


class FakeEdgeTTS:
    Communicate = FakeCommunicate


class EdgeTtsTests(unittest.TestCase):
    def test_six_verified_chinese_voice_profiles_are_present(self):
        self.assertEqual(len(app.EDGE_VOICES), 6)
        expected = {
            "xiaozhi_zh_f_warm": "zh-CN-XiaoxiaoNeural",
            "xiaozhi_zh_f_clear": "zh-CN-XiaoyiNeural",
            "xiaozhi_zh_f_soft": "zh-CN-XiaobeiNeural",
            "xiaozhi_zh_m_steady": "zh-CN-YunyangNeural",
            "xiaozhi_zh_m_bright": "zh-CN-YunxiNeural",
            "xiaozhi_zh_m_deep": "zh-CN-YunjianNeural",
        }
        self.assertEqual({key: value["voice"] for key, value in app.EDGE_VOICES.items()}, expected)

    def test_rate_limit_allows_ten_shot_voiceover_and_still_blocks_abuse(self):
        request = SimpleNamespace(headers={}, client=SimpleNamespace(host="sn-test-client"))
        app._requests.clear()
        with patch.object(app, "RATE_LIMIT_PER_MINUTE", 15):
            for _ in range(10):
                app._check_rate_limit(request)
            with self.assertRaises(Exception) as raised:
                for _ in range(6):
                    app._check_rate_limit(request)
        self.assertEqual(getattr(raised.exception, "status_code", None), 429)
        app._requests.clear()

    def test_audio_conversion_returns_valid_non_silent_wav(self):
        buffer = io.BytesIO()
        sf.write(buffer, np.sin(np.linspace(0, 100, 24000)).astype("float32"), 24000, format="WAV")
        wav = buffer.getvalue()
        with patch.object(app, "edge_tts", FakeEdgeTTS), patch.object(
            app.subprocess, "run",
            return_value=SimpleNamespace(returncode=0, stdout=wav, stderr=b"")
        ):
            result = asyncio.run(app._synthesize_edge_wav("你好，小智视频", "xiaozhi_zh_f_warm"))
        self.assertTrue(result.startswith(b"RIFF"))
        audio, rate = sf.read(io.BytesIO(result), dtype="float32")
        self.assertEqual(rate, 24000)
        self.assertGreater(float(np.max(np.abs(audio))), 0.01)
        # A WAV written to a non-seekable pipe can contain a 0xFFFFFFFF
        # placeholder size and appear to last many hours. Require a real
        # duration close to the one-second fixture.
        self.assertGreaterEqual(len(audio), 24000)
        self.assertLess(len(audio) / rate, 2.0)


if __name__ == "__main__":
    unittest.main()
