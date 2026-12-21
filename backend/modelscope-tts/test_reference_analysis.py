import os
import unittest
from fastapi.testclient import TestClient
import app as service


class FakeTime:
    def __init__(self, seconds):
        self.seconds = seconds

    def get_seconds(self):
        return self.seconds


class ReferenceAnalysisTests(unittest.TestCase):
    def setUp(self):
        self.original_detect = service.detect
        service.detect = lambda path, detector: [
            (FakeTime(0), FakeTime(2.5)),
            (FakeTime(2.5), FakeTime(6.0)),
        ]
        self.client = TestClient(service.app)

    def tearDown(self):
        service.detect = self.original_detect

    def test_returns_cut_rhythm_from_pyscenedetect(self):
        response = self.client.post(
            "/v1/video/analyze",
            files={"video": ("reference.mp4", b"x" * 2048, "video/mp4")},
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertTrue(data["success"])
        self.assertEqual(data["engine"], "PySceneDetect")
        self.assertEqual(data["shot_count"], 2)
        self.assertEqual(data["cuts"][0]["duration_seconds"], 2.5)
        self.assertEqual(data["cuts"][1]["start_seconds"], 2.5)
        self.assertEqual(data["average_shot_seconds"], 3.0)

    def test_rejects_unsupported_extension(self):
        response = self.client.post(
            "/v1/video/analyze",
            files={"video": ("reference.txt", b"x" * 2048, "text/plain")},
        )
        self.assertEqual(response.status_code, 400)

    def test_generated_clip_quality_accepts_source_and_sampled_frames(self):
        from unittest.mock import AsyncMock, patch
        expected = {
            "success": True,
            "quality": {
                "score": 88, "pass": True, "identity_preserved": True,
                "motion_natural": True, "background_consistent": True,
                "issues": [], "retry_prompt": ""
            }
        }
        with patch.object(service, "proxy_vision_files", new=AsyncMock(return_value=expected)) as mocked:
            response = self.client.post(
                "/v1/video/vision",
                data={
                    "task": "generated_clip_quality",
                    "timestamps_seconds": "[0.1,0.8]",
                    "duration_seconds": "2.5",
                    "shot_context": '{"role":"酒店客房展示","motion":"pan_left_to_right"}'
                },
                files=[
                    ("source_image", ("source.jpg", b"s" * 2048, "image/jpeg")),
                    ("keyframes", ("frame-1.jpg", b"a" * 2048, "image/jpeg")),
                    ("keyframes", ("frame-2.jpg", b"b" * 2048, "image/jpeg")),
                ],
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["quality"]["score"], 88)
        kwargs = mocked.await_args.kwargs
        self.assertEqual(kwargs["task"], "generated_clip_quality")
        self.assertEqual(kwargs["timestamps"], [0.1, 0.8])
        self.assertEqual(kwargs["shot_context"]["role"], "酒店客房展示")
        self.assertIsNotNone(kwargs["source_image"])


if __name__ == "__main__":
    unittest.main()
