import unittest
from unittest.mock import patch
from fastapi import HTTPException
from provider_gateway import slot_config

class ProviderGatewayTests(unittest.TestCase):
    def test_missing_provider_credentials_fails_closed(self):
        with patch.dict("os.environ", {}, clear=True):
            with self.assertRaises(HTTPException) as ctx:
                slot_config("image_to_video")
            self.assertEqual(ctx.exception.status_code, 503)

    def test_provider_endpoint_must_be_https(self):
        values = {
            "SN_VIDEO_BASE_URL": "http://unsafe.example",
            "SN_VIDEO_API_KEY": "secret",
            "SN_VIDEO_MODEL": "video-model",
        }
        with patch.dict("os.environ", values, clear=True):
            with self.assertRaises(HTTPException) as ctx:
                slot_config("image_to_video")
            self.assertEqual(ctx.exception.status_code, 503)

    def test_server_side_path_override_is_supported(self):
        values = {
            "SN_VIDEO_BASE_URL": "https://provider.example/v1",
            "SN_VIDEO_API_KEY": "secret",
            "SN_VIDEO_MODEL": "video-model",
            "SN_VIDEO_API_PATH": "/jobs",
        }
        with patch.dict("os.environ", values, clear=True):
            base, key, model, path = slot_config("image_to_video")
            self.assertEqual((base, model, path), ("https://provider.example/v1", "video-model", "/jobs"))
            self.assertEqual(key, "secret")

if __name__ == "__main__":
    unittest.main()
