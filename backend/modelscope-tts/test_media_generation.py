import base64
import json
import unittest
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException
from fastapi.responses import Response
from fastapi.testclient import TestClient

import app as service


class FakeMusicUpstream:
    def __init__(self, content, content_type="audio/mpeg", license_value="provider-license", commercial="true"):
        self.status_code = 200
        self.content = content
        self.text = ""
        self.headers = {
            "content-type": content_type,
            "x-music-license": license_value,
            "x-music-commercial-use": commercial,
        }

    def json(self):
        raise ValueError("not JSON")


class FakeMusicClient:
    response = None
    request_body = None

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def post(self, url, json=None, headers=None):
        type(self).request_body = json
        return type(self).response


class MediaGenerationTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(service.app)

    def test_music_generation_requires_explicit_commercial_license(self):
        from provider_gateway import proxy_music_audio
        FakeMusicClient.response = FakeMusicUpstream(b"ID3" + bytes(3000), license_value="", commercial="false")
        with patch("provider_gateway.slot_config", return_value=("https://music.example", "secret", "music-model", "/generate")), \
             patch("provider_gateway.consume_provider_call"), \
             patch("provider_gateway.httpx.AsyncClient", FakeMusicClient):
            with self.assertRaises(HTTPException) as ctx:
                import asyncio
                asyncio.run(proxy_music_audio({"duration_seconds": 20, "mood": "温暖"}))
        self.assertEqual(ctx.exception.status_code, 403)
        self.assertTrue(FakeMusicClient.request_body["commercial_use_required"])

    def test_music_generation_rejects_invalid_mp3_bytes(self):
        from provider_gateway import proxy_music_audio
        FakeMusicClient.response = FakeMusicUpstream(b"not-a-real-audio" + bytes(3000))
        with patch("provider_gateway.slot_config", return_value=("https://music.example", "secret", "music-model", "/generate")), \
             patch("provider_gateway.consume_provider_call"), \
             patch("provider_gateway.httpx.AsyncClient", FakeMusicClient):
            with self.assertRaises(HTTPException) as ctx:
                import asyncio
                asyncio.run(proxy_music_audio({"duration_seconds": 20}))
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertIn("MP3", ctx.exception.detail)

    def test_music_generation_rejects_duration_out_of_range_before_provider_call(self):
        from provider_gateway import proxy_music_audio
        FakeMusicClient.request_body = None
        with patch("provider_gateway.slot_config", return_value=("https://music.example", "secret", "music-model", "/generate")), \
             patch("provider_gateway.consume_provider_call"), \
             patch("provider_gateway.httpx.AsyncClient", FakeMusicClient):
            with self.assertRaises(HTTPException) as ctx:
                import asyncio
                asyncio.run(proxy_music_audio({"duration_seconds": 180}))
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIsNone(FakeMusicClient.request_body)

    def test_upscale_rejects_non_image_and_invalid_scale(self):
        with patch.object(service, "proxy_upload", new=AsyncMock()) as proxy:
            wrong_type = self.client.post("/v1/images/upscale",
                files={"file": ("song.mp3", b"audio", "audio/mpeg")}, data={"scale": "2"})
            wrong_scale = self.client.post("/v1/images/upscale",
                files={"file": ("photo.jpg", b"\xff\xd8\xff" + bytes(200), "image/jpeg")}, data={"scale": "8"})
        self.assertEqual(wrong_type.status_code, 415)
        self.assertEqual(wrong_scale.status_code, 400)
        proxy.assert_not_awaited()

    def test_upscale_requires_valid_image_result(self):
        source = b"\xff\xd8\xff" + bytes(200)
        with patch.object(service, "proxy_upload", new=AsyncMock(return_value=Response(
            content=b"not-an-image" + bytes(200), media_type="image/png"
        ))):
            response = self.client.post("/v1/images/upscale",
                files={"file": ("photo.jpg", source, "image/jpeg")}, data={"scale": "2"})
        self.assertEqual(response.status_code, 502)

    def test_upscale_returns_valid_image_result(self):
        source = b"\xff\xd8\xff" + bytes(200)
        output = b"\x89PNG\r\n\x1a\n" + bytes(200)
        with patch.object(service, "proxy_upload", new=AsyncMock(return_value=Response(
            content=output, media_type="image/png"
        ))):
            response = self.client.post("/v1/images/upscale",
                files={"file": ("photo.jpg", source, "image/jpeg")}, data={"scale": "4"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "image/png")

    def test_image_generation_rejects_missing_prompt_and_bad_provider_payload(self):
        with patch.object(service, "proxy_json", new=AsyncMock()) as proxy:
            missing = self.client.post("/v1/images/generate", json={"n": 1})
        self.assertEqual(missing.status_code, 400)
        proxy.assert_not_awaited()
        with patch.object(service, "proxy_json", new=AsyncMock(return_value=Response(
            content=json.dumps({"data": [{"url": "http://unsafe.example/image.png"}]}).encode(),
            media_type="application/json"
        ))):
            bad_result = self.client.post("/v1/images/generate", json={"prompt": "为门店生成一张宣传图"})
        self.assertEqual(bad_result.status_code, 502)

    def test_asr_rejects_non_audio_before_provider_call(self):
        with patch.object(service, "proxy_upload", new=AsyncMock()) as proxy:
            response = self.client.post("/v1/audio/transcriptions",
                files={"file": ("notes.txt", b"not audio", "text/plain")})
        self.assertEqual(response.status_code, 415)
        proxy.assert_not_awaited()

    def test_asr_requires_valid_json_transcript(self):
        with patch.object(service, "proxy_upload", new=AsyncMock(return_value=Response(
            content=b"not json", media_type="text/plain"
        ))) as proxy:
            response = self.client.post("/v1/audio/transcriptions",
                files={"file": ("voice.wav", b"RIFF" + bytes(200), "audio/wav")})
        self.assertEqual(response.status_code, 502)
        proxy.assert_awaited_once()

    def test_asr_normalizes_transcript_text(self):
        with patch.object(service, "proxy_upload", new=AsyncMock(return_value=Response(
            content=json.dumps({"text": "  你好，SN ！  "}).encode(), media_type="application/json"
        ))):
            response = self.client.post("/v1/audio/transcriptions",
                files={"file": ("voice.wav", b"RIFF" + bytes(200), "audio/wav")})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["text"], "你好，SN ！")
        self.assertTrue(response.json()["success"])

    def test_image_generation_accepts_valid_base64_png_result(self):
        png = b"\x89PNG\r\n\x1a\n" + bytes(200)
        payload = {"data": [{"b64_json": base64.b64encode(png).decode("ascii")}]}
        with patch.object(service, "proxy_json", new=AsyncMock(return_value=Response(
            content=json.dumps(payload).encode(), media_type="application/json"
        ))):
            response = self.client.post("/v1/images/generate", json={"prompt": "为咖啡店生成宣传图片", "n": 1})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["data"][0]["b64_json"], payload["data"][0]["b64_json"])


if __name__ == "__main__":
    unittest.main()
