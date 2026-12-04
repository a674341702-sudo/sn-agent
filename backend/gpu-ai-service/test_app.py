import json
import os
import unittest
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
from fastapi import HTTPException

import app as service


class GpuAiServiceTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(service.app)
        self.env = patch.dict(os.environ, {
            "MODEL_BASE_URL": "http://127.0.0.1:8001/v1",
            "MODEL_NAME": "test-model",
            "ALLOW_REMOTE_MODEL_ENDPOINT": "false",
            "MAX_DAILY_MODEL_CALLS": "30",
            "PAI_TOKEN_ENABLED": "false",
            "PAI_TOKEN_ALLOW_PAID_CALLS": "false",
            "PAI_TOKEN_MAX_DAILY_CALLS": "0",
            "PAI_TOKEN_API_KEY": "",
        })
        self.env.start()

    def tearDown(self):
        self.env.stop()

    def test_health_and_capabilities_are_free_first(self):
        health = self.client.get("/health").json()
        caps = self.client.get("/v1/capabilities").json()
        self.assertEqual(health["billing_mode"], "local_model_only")
        self.assertTrue(caps["director"])
        self.assertTrue(caps["media_analysis"])
        self.assertTrue(caps["video_analysis"])
        self.assertFalse(caps["music_generation"])
        self.assertFalse(caps["remote_fallback"])

    def test_pai_token_is_disabled_by_default_and_never_calls_provider(self):
        with patch.dict(os.environ, {
            "PAI_TOKEN_ENABLED": "true",
            "PAI_TOKEN_ALLOW_PAID_CALLS": "false",
            "PAI_TOKEN_MAX_DAILY_CALLS": "0",
            "PAI_TOKEN_API_KEY": "test-secret",
        }):
            self.assertIsNone(service.model_settings())
            health = self.client.get("/health").json()
            self.assertFalse(health["model_configured"])
            self.assertEqual(health["billing_mode"], "pai_token_disabled")
            with self.assertRaises(HTTPException) as raised:
                service.consume_model_call("pai-token")
        self.assertEqual(raised.exception.status_code, 403)
        self.assertEqual(raised.exception.detail["code"], "paid_model_calls_disabled")

    def test_pai_token_qwen37_settings_require_explicit_opt_in_and_keep_key_server_side(self):
        with patch.dict(os.environ, {
            "PAI_TOKEN_ENABLED": "true",
            "PAI_TOKEN_ALLOW_PAID_CALLS": "true",
            "PAI_TOKEN_MAX_DAILY_CALLS": "2",
            "PAI_TOKEN_BASE_URL": "https://cn-beijing.pai-token.aliyuncs.com/v1",
            "PAI_TOKEN_MODEL": "qwen3.7-flash",
            "PAI_TOKEN_API_KEY": "server-only-test-key",
        }):
            settings = service.model_settings()
            self.assertEqual(settings["provider"], "pai-token")
            self.assertEqual(settings["model"], "qwen3.7-flash")
            self.assertEqual(settings["base_url"], "https://cn-beijing.pai-token.aliyuncs.com/v1")
            self.assertEqual(settings["api_key"], "server-only-test-key")
            caps = self.client.get("/v1/capabilities").json()
            self.assertEqual(caps["model_provider"], "pai-token")
            self.assertEqual(caps["model_name"], "qwen3.7-flash")
            self.assertEqual(caps["billing_mode"], "pai_token_metered_opt_in")
            self.assertTrue(caps["paid_remote_calls_enabled"])

    def test_pai_token_rejects_non_official_endpoint(self):
        with patch.dict(os.environ, {
            "PAI_TOKEN_ENABLED": "true",
            "PAI_TOKEN_ALLOW_PAID_CALLS": "true",
            "PAI_TOKEN_MAX_DAILY_CALLS": "1",
            "PAI_TOKEN_BASE_URL": "https://attacker.example/v1",
            "PAI_TOKEN_API_KEY": "server-only-test-key",
        }):
            with self.assertRaises(HTTPException) as raised:
                service.model_settings()
        self.assertEqual(raised.exception.status_code, 503)

    def test_remote_model_endpoint_rejected_by_default(self):
        with patch.dict(os.environ, {
            "MODEL_BASE_URL": "https://paid-provider.example/v1",
            "ALLOW_REMOTE_MODEL_ENDPOINT": "false",
        }):
            with self.assertRaises(HTTPException):
                service.model_settings()

    def test_director_returns_validated_storyboard(self):
        model_result = {
            "content": {"narration": "欢迎来到本店，公共空间明亮温馨。", "captions": ["舒适客房", "温馨大堂"]},
            "storyboard": [
                {"asset_index": 1, "role": "公共空间", "caption": "温馨大堂", "narration": "欢迎来到本店，", "shot_size": "wide", "story_beat": "hook", "motion": "reveal_left_to_right", "transition_out": "crossfade", "focus_x": 0.72, "focus_y": 0.35, "duration_seconds": 7.5},
                {"asset_index": 0, "role": "房间全景", "caption": "舒适客房", "narration": "公共空间明亮温馨。"},
            ],
        }
        with patch.object(service, "call_model", new=AsyncMock(return_value=json.dumps(model_result, ensure_ascii=False))):
            response = self.client.post("/v1/production/plan", json={
                "brief": {"industry": "酒店"},
                "assets": [{"name": "room.jpg"}, {"name": "lobby.jpg"}],
                "visual_analysis": [{"asset_index": 0, "role": "房间全景", "focus_x": 0.66, "focus_y": 0.4}],
                "target_seconds": 30,
            })
        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["asset_index"] for item in response.json()["storyboard"]], [1, 0])
        self.assertEqual(response.json()["storyboard"][0]["motion"], "reveal_left_to_right")
        self.assertEqual(response.json()["storyboard"][0]["shot_size"], "wide")
        self.assertEqual(response.json()["storyboard"][0]["story_beat"], "hook")
        self.assertEqual(response.json()["storyboard"][0]["transition_out"], "crossfade")
        self.assertEqual(response.json()["storyboard"][0]["focus_x"], 0.72)
        self.assertEqual(response.json()["storyboard"][0]["focus_y"], 0.35)
        self.assertEqual(response.json()["storyboard"][0]["duration_seconds"], 7.5)
        self.assertEqual(response.json()["storyboard"][0]["narration"], "欢迎来到本店，")
        self.assertEqual(response.json()["storyboard"][1]["focus_x"], 0.66)
        self.assertEqual(response.json()["storyboard"][1]["focus_y"], 0.4)
        self.assertEqual(response.json()["content"]["narration"], "欢迎来到本店，公共空间明亮温馨。")
        self.assertEqual(response.json()["content"]["captions"], ["温馨大堂", "舒适客房"])

    def test_director_rebuilds_full_narration_and_captions_from_ordered_shots(self):
        model_result = {
            "content": {"narration": "这段整段旁白与镜头口播不一致。", "captions": ["错误字幕"]},
            "storyboard": [
                {"asset_index": 1, "role": "产品特写", "caption": "招牌产品", "narration": "先看这款特色产品。"},
                {"asset_index": 0, "role": "门店环境", "caption": "舒适环境", "narration": "再感受舒适的到店环境。"},
            ],
        }
        with patch.object(service, "call_model", new=AsyncMock(return_value=json.dumps(model_result, ensure_ascii=False))):
            response = self.client.post("/v1/production/plan", json={
                "brief": {}, "assets": [{"name": "a.jpg"}, {"name": "b.jpg"}],
            })
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["content"]["narration"], "先看这款特色产品。再感受舒适的到店环境。")
        self.assertEqual(payload["content"]["captions"], ["招牌产品", "舒适环境"])

    def test_director_rejects_missing_shot_narration(self):
        model_result = {
            "content": {"narration": "整段旁白", "captions": ["门头"]},
            "storyboard": [
                {"asset_index": 0, "role": "门头", "caption": "门店门头", "narration": ""},
            ],
        }
        with patch.object(service, "call_model", new=AsyncMock(return_value=json.dumps(model_result, ensure_ascii=False))):
            response = self.client.post("/v1/production/plan", json={
                "brief": {}, "assets": [{"name": "a.jpg"}],
            })
        self.assertEqual(response.status_code, 502)
        self.assertIn("逐镜头中文口播", response.json()["detail"])

    def test_director_rejects_duplicate_asset_indices(self):
        model_result = {
            "content": {"narration": "文案", "captions": []},
            "storyboard": [
                {"asset_index": 0, "role": "门头"},
                {"asset_index": 0, "role": "客房"},
            ],
        }
        with patch.object(service, "call_model", new=AsyncMock(return_value=json.dumps(model_result))):
            response = self.client.post("/v1/production/plan", json={
                "brief": {}, "assets": [{"name": "a.jpg"}, {"name": "b.jpg"}],
            })
        self.assertEqual(response.status_code, 502)

    def test_media_analysis_handles_image_and_video_keyframes(self):
        model_result = {
            "scene": "客房",
            "role": "房间全景",
            "subject": "床和窗户",
            "description": "可见客床与窗户",
            "ocr_text": "",
            "motion_hint": "缓慢横移",
            "confidence": 0.92,
        }
        with patch.object(service, "call_model", new=AsyncMock(return_value=json.dumps(model_result, ensure_ascii=False))), \
             patch.object(service, "extract_video_keyframes", return_value=(8.5, [
                 {"timestamp": 1.2, "data": b"frame-one" * 300},
                 {"timestamp": 4.2, "data": b"frame-two" * 300},
                 {"timestamp": 7.2, "data": b"frame-three" * 300},
             ])):
            response = self.client.post("/v1/media/analyze", files=[
                ("files", ("room.jpg", b"image-bytes" * 300, "image/jpeg")),
                ("files", ("clip.mp4", b"video-bytes" * 300, "video/mp4")),
            ])
        self.assertEqual(response.status_code, 200)
        assets = response.json()["assets"]
        self.assertEqual(len(assets), 2)
        self.assertEqual(assets[0]["role"], "房间全景")
        self.assertEqual(assets[1]["role"], "房间全景")
        self.assertEqual(assets[1]["sampled_keyframes"], 3)
        self.assertEqual(assets[1]["duration_seconds"], 8.5)

    def test_reference_video_returns_abstract_segments(self):
        model_result = {
            "segments": [
                {"start_seconds": 0, "end_seconds": 3, "scene": "门头", "shot_size": "远景"},
                {"start_seconds": 3, "end_seconds": 8, "scene": "产品", "camera_motion": "推进"},
            ]
        }
        with patch.object(service, "call_model", new=AsyncMock(return_value=json.dumps(model_result, ensure_ascii=False))):
            response = self.client.post("/v1/video/analyze", data={
                "timestamps_seconds": "[1,5]",
                "duration_seconds": "10",
            }, files=[
                ("keyframes", ("frame1.jpg", b"frame-one" * 300, "image/jpeg")),
                ("keyframes", ("frame2.jpg", b"frame-two" * 300, "image/jpeg")),
            ])
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()["segments"]), 2)

    def test_wan_capabilities_require_model_files_and_compatible_gpu(self):
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            repo_dir = root / "Wan2.2"
            repo_dir.mkdir()
            (repo_dir / "generate.py").write_text("# test runner")
            checkpoint_dir = root / "Wan2.2-TI2V-5B"
            checkpoint_dir.mkdir()
            (checkpoint_dir / "config.json").write_text("{}")
            with patch.dict(os.environ, {
                "WAN_I2V_ENABLED": "true",
                "WAN_REPO_DIR": str(repo_dir),
                "WAN_CHECKPOINT_DIR": str(checkpoint_dir),
            }), patch.object(service, "check_wan_gpu", return_value=24):
                caps = self.client.get("/v1/capabilities").json()

        self.assertTrue(caps["image_to_video"])
        self.assertEqual(caps["image_to_video_engine"], "wan2.2-ti2v-5b")
        self.assertEqual(caps["image_to_video_vram_gb"], 24)
        self.assertIsNone(caps["image_to_video_reason"])

    def test_wan_capabilities_explain_missing_model_setup(self):
        with patch.dict(os.environ, {
            "WAN_I2V_ENABLED": "true",
            "WAN_REPO_DIR": "/missing/Wan2.2",
            "WAN_CHECKPOINT_DIR": "/missing/Wan2.2-TI2V-5B",
        }):
            caps = self.client.get("/v1/capabilities").json()

        self.assertFalse(caps["image_to_video"])
        self.assertIsNone(caps["image_to_video_engine"])
        self.assertIn("代码目录", caps["image_to_video_reason"])

    def test_wan_i2v_is_disabled_by_default(self):
        with patch.dict(os.environ, {"WAN_I2V_ENABLED": "false"}, clear=False):
            caps = self.client.get("/v1/capabilities").json()
            self.assertFalse(caps["image_to_video"])
            response = self.client.post("/v1/video/generate", data={
                "prompt": "镜头缓慢推进，展示真实客房空间",
                "orientation": "portrait",
            }, files={"image": ("room.jpg", b"fake-image", "image/jpeg")})
        self.assertEqual(response.status_code, 503)
        self.assertIn("i2v_not_configured", response.text)

    def test_wan_i2v_uses_local_model_and_returns_mp4(self):
        import tempfile
        from pathlib import Path

        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            repo_dir = root / "Wan2.2"
            repo_dir.mkdir()
            (repo_dir / "generate.py").write_text("# test runner")
            checkpoint_dir = root / "Wan2.2-TI2V-5B"
            checkpoint_dir.mkdir()
            (checkpoint_dir / "config.json").write_text("{}")

            def fake_run(command, **kwargs):
                output_path = Path(command[command.index("--save_file") + 1])
                output_path.write_bytes(b"fake-mp4" * 300)
                class Result:
                    returncode = 0
                    stdout = ""
                    stderr = ""
                return Result()

            with patch.dict(os.environ, {
                "WAN_I2V_ENABLED": "true",
                "WAN_REPO_DIR": str(repo_dir),
                "WAN_CHECKPOINT_DIR": str(checkpoint_dir),
            }), patch.object(service, "check_wan_gpu", return_value=24), patch.object(service.subprocess, "run", side_effect=fake_run):
                response = self.client.post("/v1/video/generate", data={
                    "prompt": "镜头缓慢推进，展示真实客房空间",
                    "orientation": "portrait",
                }, files={"image": ("room.jpg", b"fake-image", "image/jpeg")})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "video/mp4")
        self.assertEqual(response.headers["x-sn-video-engine"], "wan2.2-ti2v-5b")

    def test_music_is_explicitly_not_configured(self):
        response = self.client.post("/v1/music/generate")
        self.assertEqual(response.status_code, 501)
        self.assertIn("music_provider_not_configured", response.text)

    def test_daily_quota_stops_model_calls(self):
        service._quota_date = service.date.today()
        service._quota_calls = 0
        with patch.dict(os.environ, {"MAX_DAILY_MODEL_CALLS": "1"}):
            service.consume_model_call()
            with self.assertRaises(HTTPException) as raised:
                service.consume_model_call()
        self.assertEqual(raised.exception.status_code, 429)



    def test_unified_provider_registry_never_exposes_secrets(self):
        with patch.dict(os.environ, {
            "MODEL_BASE_URL": "http://127.0.0.1:8001/v1",
            "MODEL_NAME": "test-model",
            "MODEL_API_KEY": "must-never-leak-this",
        }):
            response = self.client.get("/v1/providers")
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertTrue(payload["providers"]["director_llm"]["configured"])
        self.assertFalse(payload["providers"]["tts"]["configured"])
        self.assertFalse(payload["providers"]["music"]["configured"])
        self.assertFalse(payload["billing"]["automatic_paid_fallback"])
        self.assertNotIn("must-never-leak-this", response.text)
        self.assertNotIn("api_key", response.text.lower())

    def test_unified_gateway_compatibility_routes_are_registered(self):
        routes = {(route.path, method) for route in service.app.routes
                  for method in (getattr(route, "methods", None) or set())}
        expected = {
            ("/v1/director/generate", "POST"),
            ("/v1/media/vision", "POST"),
            ("/v1/video/vision", "POST"),
            ("/v1/providers", "GET"),
            ("/v1/voices", "GET"),
            ("/v1/tts", "POST"),
            ("/v1/images/generate", "POST"),
            ("/v1/audio/transcriptions", "POST"),
            ("/v1/images/upscale", "POST"),
            ("/v1/video/jobs/{job_id}", "GET"),
            ("/v1/video/jobs/{job_id}/result", "GET"),
        }
        self.assertTrue(expected.issubset(routes))

    def test_unimplemented_capabilities_return_explicit_501_not_fake_success(self):
        checks = [
            (self.client.get("/v1/voices"), 200),
            (self.client.post("/v1/tts", json={"text": "测试"}), 501),
            (self.client.post("/v1/images/generate", json={}), 501),
            (self.client.post("/v1/audio/transcriptions"), 501),
            (self.client.post("/v1/images/upscale"), 501),
            (self.client.get("/v1/video/jobs/demo-job"), 501),
            (self.client.get("/v1/video/jobs/demo-job/result"), 501),
        ]
        for response, expected_status in checks:
            self.assertEqual(response.status_code, expected_status)
        self.assertEqual(self.client.get("/v1/voices").json()["voices"], [])

    def test_capabilities_expose_provider_slots_without_claiming_unconfigured_services(self):
        payload = self.client.get("/v1/capabilities").json()
        self.assertTrue(payload["provider_slots"]["director_llm"]["configured"])
        self.assertFalse(payload["provider_slots"]["tts"]["configured"])
        self.assertFalse(payload["provider_slots"]["music"]["configured"])
        self.assertFalse(payload["provider_slots"]["image_generation"]["configured"])
        self.assertFalse(payload["provider_slots"]["asr"]["configured"])
        self.assertFalse(payload["provider_slots"]["image_upscale"]["configured"])

if __name__ == "__main__":
    unittest.main()
