import unittest
from provider_registry import get_provider_registry, get_capabilities


class ProviderRegistryTests(unittest.TestCase):
    def test_all_required_provider_slots_exist(self):
        result = get_provider_registry({})
        self.assertEqual(
            set(result["providers"]),
            {"director_llm", "image_generation", "image_to_video", "tts", "asr", "music", "upscale"},
        )
        self.assertFalse(result["security"]["secrets_exposed"])

    def test_slot_requires_provider_url_key_and_model(self):
        env = {
            "SN_VIDEO_PROVIDER": "example",
            "SN_VIDEO_BASE_URL": "https://api.example.test",
            "SN_VIDEO_MODEL": "video-model",
        }
        result = get_provider_registry(env)["providers"]["image_to_video"]
        self.assertFalse(result["configured"])
        self.assertFalse(result["api_key_configured"])
        self.assertEqual(result["status"], "awaiting_credentials")

    def test_configured_slot_never_returns_secret(self):
        secret = "do-not-return-this-secret"
        env = {
            "SN_VIDEO_PROVIDER": "example",
            "SN_VIDEO_BASE_URL": "https://api.example.test",
            "SN_VIDEO_API_KEY": secret,
            "SN_VIDEO_MODEL": "video-model",
        }
        result = get_provider_registry(env)
        rendered = repr(result)
        self.assertNotIn(secret, rendered)
        slot = result["providers"]["image_to_video"]
        self.assertTrue(slot["configured"])
        self.assertTrue(slot["api_key_configured"])
        self.assertEqual(slot["status"], "configured_adapter_pending")

    def test_capabilities_do_not_claim_unimplemented_video_generation(self):
        result = get_capabilities({}, tts_ready=True)
        self.assertTrue(result["tts"])
        self.assertFalse(result["image_to_video"])
        self.assertIsNone(result["image_to_video_engine"])
        self.assertTrue(result["reference_video_analysis"])


if __name__ == "__main__":
    unittest.main()
