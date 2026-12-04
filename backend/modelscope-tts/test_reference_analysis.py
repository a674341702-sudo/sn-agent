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


if __name__ == "__main__":
    unittest.main()
