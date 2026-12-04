import unittest
from provider_registry import get_provider_registry, get_capabilities
from fastapi.testclient import TestClient
import app as service


class ProviderRegistryTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(service.app)

    def test_http_endpoints_expose_safe_registry_and_truthful_capabilities(self):
        health = self.client.get('/health')
        self.assertEqual(health.status_code, 200)
        self.assertTrue(health.json().get('success'))
        self.assertIn('service', health.json())
        providers = self.client.get('/v1/providers')
        capabilities = self.client.get('/v1/capabilities')
        self.assertEqual(providers.status_code, 200)
        self.assertEqual(capabilities.status_code, 200)
        self.assertFalse(providers.json()['security']['secrets_exposed'])
        self.assertFalse(providers.json()['remote_calls_enabled'])
        self.assertFalse(capabilities.json()['image_to_video'])
        self.assertIn('image_to_video', capabilities.json()['provider_slots'])
        self.assertIn('vision_analysis', capabilities.json()['provider_slots'])
        self.assertIn('image_generation', capabilities.json()['provider_slots'])
        self.assertIn('asr', capabilities.json()['provider_slots'])
        self.assertIn('music', capabilities.json()['provider_slots'])
        self.assertIn('upscale', capabilities.json()['provider_slots'])


    def test_cors_allows_github_pages_and_android_origins_and_exposes_license_headers(self):
        for origin in ("https://a674341702-sudo.github.io", "https://localhost", "http://localhost", "capacitor://localhost"):
            response = self.client.options("/v1/providers", headers={
                "Origin": origin,
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "accept",
            })
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers.get("access-control-allow-origin"), origin)
        from fastapi.middleware.cors import CORSMiddleware
        cors = next(item for item in service.app.user_middleware if item.cls is CORSMiddleware)
        self.assertIn("https://localhost", cors.kwargs["allow_origins"])
        self.assertIn("capacitor://localhost", cors.kwargs["allow_origins"])
        self.assertIn("X-Music-License", cors.kwargs["expose_headers"])
        self.assertIn("X-Music-Commercial-Use", cors.kwargs["expose_headers"])


    def test_remote_tts_uses_provider_voice_mapping(self):
        from unittest.mock import patch
        from fastapi.responses import Response
        values = {
            "SN_TTS_PROVIDER": "example",
            "SN_TTS_BASE_URL": "https://tts.example.test",
            "SN_TTS_API_KEY": "secret",
            "SN_TTS_MODEL": "speech-model",
            "SN_TTS_VOICE_MAP": '{"xiaozhi_zh_f_warm":"voice-zh-f-01"}',
            "SN_PROVIDER_CALLS_ENABLED": "true",
            "SN_PROVIDER_DAILY_CALL_LIMIT": "10",
        }
        with patch.dict("os.environ", values, clear=False), patch.object(
            service, "proxy_json_sync", return_value=Response(content=b"RIFF", media_type="audio/wav")
        ) as proxy:
            response = self.client.post("/v1/tts", json={"text": "你好", "voice": "xiaozhi_zh_f_warm"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(proxy.call_args.args[0], "tts")
        self.assertEqual(proxy.call_args.args[1]["voice"], "voice-zh-f-01")


    def test_configured_unverified_tts_is_not_reported_ready_but_voices_remain_testable(self):
        from unittest.mock import patch
        values = {
            "SN_TTS_PROVIDER": "example",
            "SN_TTS_BASE_URL": "https://tts.example.test",
            "SN_TTS_API_KEY": "secret",
            "SN_TTS_MODEL": "speech-model",
            "SN_PROVIDER_CALLS_ENABLED": "true",
            "SN_PROVIDER_DAILY_CALL_LIMIT": "10",
            "XIAOZHI_TTS_ENGINE": "edge",
        }
        with patch.dict("os.environ", values, clear=False):
            health = self.client.get("/health").json()
            voices = self.client.get("/v1/voices").json()
        self.assertFalse(health["ready"])
        self.assertFalse(health["provider_verified"])
        self.assertEqual(health["status"], "configured_unverified")
        self.assertFalse(voices["ready"])
        self.assertEqual(len(voices["voices"]), 6)
        self.assertEqual(voices["status"], "configured_unverified")

    def test_all_required_provider_slots_exist(self):
        result = get_provider_registry({})
        self.assertEqual(
            set(result["providers"]),
            {"director_llm", "image_generation", "vision_analysis", "image_to_video", "tts", "asr", "music", "upscale"},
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
        self.assertEqual(slot["status"], "disabled_by_admin")


    def test_configured_video_adapter_is_reported_but_unverified(self):
        env = {
            "SN_VIDEO_PROVIDER": "example",
            "SN_VIDEO_BASE_URL": "https://video.example.test",
            "SN_VIDEO_API_KEY": "secret",
            "SN_VIDEO_MODEL": "video-model",
            "SN_PROVIDER_CALLS_ENABLED": "true",
            "SN_PROVIDER_DAILY_CALL_LIMIT": "10",
        }
        result = get_capabilities(env)
        self.assertTrue(result["image_to_video"])
        self.assertEqual(result["image_to_video_engine"], "example")
        self.assertTrue(result["provider_slots"]["image_to_video"]["enabled"])
        self.assertEqual(result["provider_slots"]["image_to_video"]["status"], "configured_adapter_ready_unverified")

    def test_capabilities_do_not_claim_unimplemented_video_generation(self):
        result = get_capabilities({}, tts_ready=True)
        self.assertTrue(result["tts"])
        self.assertFalse(result["image_to_video"])
        self.assertIsNone(result["image_to_video_engine"])
        self.assertTrue(result["reference_video_analysis"])



    def test_credentials_do_not_enable_provider_calls_by_default(self):
        env = {
            "SN_DIRECTOR_PROVIDER": "example",
            "SN_DIRECTOR_BASE_URL": "https://director.example.test",
            "SN_DIRECTOR_API_KEY": "secret",
            "SN_DIRECTOR_MODEL": "director-model",
        }
        registry = get_provider_registry(env)
        caps = get_capabilities(env)
        self.assertTrue(registry["providers"]["director_llm"]["configured"])
        self.assertFalse(registry["providers"]["director_llm"]["enabled"])
        self.assertEqual(registry["providers"]["director_llm"]["status"], "disabled_by_admin")
        self.assertFalse(caps["director"])
        self.assertFalse(registry["remote_calls_enabled"])


    def test_unified_frontend_route_contract_is_present(self):
        routes = {(route.path, method) for route in service.app.routes
                  for method in (getattr(route, "methods", None) or set())}
        expected = {
            ("/health", "GET"),
            ("/v1/providers", "GET"),
            ("/v1/capabilities", "GET"),
            ("/v1/director/generate", "POST"),
            ("/v1/media/vision", "POST"),
            ("/v1/video/vision", "POST"),
            ("/v1/video/analyze", "POST"),
            ("/v1/video/generate", "POST"),
            ("/v1/video/jobs/{job_id}", "GET"),
            ("/v1/video/jobs/{job_id}/result", "GET"),
            ("/v1/voices", "GET"),
            ("/v1/tts", "POST"),
            ("/v1/music/generate", "POST"),
            ("/v1/images/generate", "POST"),
            ("/v1/audio/transcriptions", "POST"),
            ("/v1/images/upscale", "POST"),
        }
        self.assertTrue(expected.issubset(routes))

if __name__ == "__main__":
    unittest.main()
