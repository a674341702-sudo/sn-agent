import json
import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
from fastapi.responses import Response

import app as service


class FakeUpstreamResponse:
    def __init__(self, *, status_code=200, payload=None, content=b"", content_type="application/json"):
        self.status_code = status_code
        self._payload = payload
        self.content = content
        self.headers = {"content-type": content_type}
        self.text = json.dumps(payload or {})

    def json(self):
        return self._payload


class FakeAsyncClient:
    response = None

    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def get(self, *args, **kwargs):
        return self.response


class VideoJobApiTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(service.app)

    def test_video_generate_rejects_non_image_and_short_prompt_before_provider_call(self):
        with patch.object(service, "proxy_upload", new=AsyncMock()) as proxy:
            bad_type = self.client.post("/v1/video/generate", files={"image": ("audio.mp3", b"audio", "audio/mpeg")},
                                        data={"prompt": "镜头推进，突出门店", "orientation": "portrait"})
            short_prompt = self.client.post("/v1/video/generate", files={"image": ("front.jpg", b"image", "image/jpeg")},
                                            data={"prompt": "太短", "orientation": "portrait"})
        self.assertEqual(bad_type.status_code, 415)
        self.assertEqual(short_prompt.status_code, 400)
        proxy.assert_not_awaited()

    def test_video_generate_normalizes_async_job_response(self):
        async_response = Response(content=json.dumps({"data": {"task_id": "task-123", "state": "PENDING"}}).encode(),
                                   media_type="application/json")
        with patch.object(service, "proxy_upload", new=AsyncMock(return_value=async_response)) as proxy:
            response = self.client.post("/v1/video/generate",
                files={"image": ("front.jpg", b"valid-image-placeholder", "image/jpeg")},
                data={"prompt": "镜头缓慢推进，保持门店主体稳定", "orientation": "portrait"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"success": True, "job_id": "task-123", "status": "pending"})
        proxy.assert_awaited_once()

    def test_video_status_normalizes_provider_state(self):
        FakeAsyncClient.response = FakeUpstreamResponse(payload={"data": {"task_status": "SUCCEEDED"}})
        with patch("provider_gateway.slot_config", return_value=("https://video.example", "secret", "model", "/generate")), \
             patch.object(service, "consume_provider_call"), \
             patch.object(service.httpx, "AsyncClient", FakeAsyncClient):
            response = self.client.get("/v1/video/jobs/task-123")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "succeeded")
        self.assertEqual(response.json()["job_id"], "task-123")

    def test_video_result_rejects_mislabeled_or_invalid_mp4(self):
        FakeAsyncClient.response = FakeUpstreamResponse(payload={}, content=b"not-an-mp4" * 200, content_type="video/mp4")
        with patch("provider_gateway.slot_config", return_value=("https://video.example", "secret", "model", "/generate")), \
             patch.object(service, "consume_provider_call"), \
             patch.object(service.httpx, "AsyncClient", FakeAsyncClient):
            response = self.client.get("/v1/video/jobs/task-123/result")
        self.assertEqual(response.status_code, 502)
        self.assertIn("MP4", response.json()["detail"])

    def test_video_result_returns_valid_mp4_container(self):
        mp4 = b"\\x00\\x00\\x00\\x18ftypisom" + b"\\x00" * 1200
        FakeAsyncClient.response = FakeUpstreamResponse(payload={}, content=mp4, content_type="video/mp4")
        with patch("provider_gateway.slot_config", return_value=("https://video.example", "secret", "model", "/generate")), \
             patch.object(service, "consume_provider_call"), \
             patch.object(service.httpx, "AsyncClient", FakeAsyncClient):
            response = self.client.get("/v1/video/jobs/task-123/result")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "video/mp4")
        self.assertEqual(response.content[4:8], b"ftyp")


if __name__ == "__main__":
    unittest.main()
