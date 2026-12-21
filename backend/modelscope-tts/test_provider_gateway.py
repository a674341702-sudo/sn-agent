import unittest
import asyncio
from unittest.mock import AsyncMock
from starlette.datastructures import Headers
from starlette.datastructures import UploadFile as StarletteUploadFile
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
            "SN_VIDEO_PROVIDER": "example",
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
            "SN_VIDEO_PROVIDER": "example",
            "SN_VIDEO_BASE_URL": "https://provider.example/v1",
            "SN_VIDEO_API_KEY": "secret",
            "SN_VIDEO_MODEL": "video-model",
            "SN_VIDEO_API_PATH": "/jobs",
        }
        with patch.dict("os.environ", values, clear=True):
            base, key, model, path = slot_config("image_to_video")
            self.assertEqual((base, model, path), ("https://provider.example/v1", "video-model", "/jobs"))
            self.assertEqual(key, "secret")


    def test_director_response_parser_accepts_json_fences(self):
        from provider_gateway import _parse_model_json
        self.assertEqual(_parse_model_json(' ```json\n{"script":"hello"}\n``` '), {"script": "hello"})

    def test_director_adapter_normalizes_chat_completion(self):
        from provider_gateway import proxy_director
        with patch.dict("os.environ", {
            "SN_DIRECTOR_BASE_URL": "https://director.example",
            "SN_DIRECTOR_API_KEY": "secret",
            "SN_DIRECTOR_MODEL": "director-model",
            "SN_DIRECTOR_PROVIDER": "openai-compatible"
        }, clear=True), patch("provider_gateway._chat_completion", new=AsyncMock(return_value={
            "script": "欢迎到店", "storyboard": [{"asset_index": 0, "role": "门头", "caption": "门头"}]
        })):
            result = asyncio.run(proxy_director({"brief": {"shop": "测试门店"}, "assets": [{"name": "门头.jpg"}]}))
        self.assertTrue(result["success"])
        self.assertEqual(result["script"], "欢迎到店")
        self.assertEqual(result["content"]["narration"], "欢迎到店")
        self.assertEqual(result["content"]["captions"], ["门头"])
        self.assertEqual(result["storyboard"][0]["asset_index"], 0)

    def test_director_adapter_normalizes_camel_case_asset_indices_and_duration(self):
        from provider_gateway import proxy_director
        values = {
            "SN_DIRECTOR_BASE_URL": "https://director.example",
            "SN_DIRECTOR_API_KEY": "secret",
            "SN_DIRECTOR_MODEL": "director-model",
            "SN_DIRECTOR_PROVIDER": "openai-compatible"
        }
        with patch.dict("os.environ", values, clear=True), patch("provider_gateway._chat_completion", new=AsyncMock(return_value={
            "shots": [{"assetIndex": 1, "role": "产品特写", "seconds": 4, "tip": "展示细节"}]
        })):
            result = asyncio.run(proxy_director({"brief": {}, "assets": [{"name": "a.jpg"}, {"name": "b.jpg"}]}))
        self.assertEqual(result["storyboard"][0]["asset_index"], 1)
        self.assertEqual(result["storyboard"][0]["duration_seconds"], 4.0)
        self.assertEqual(result["storyboard"][0]["caption"], "展示细节")
        self.assertNotIn("assetIndex", result["storyboard"][0])

    def test_director_adapter_rejects_out_of_range_asset_index(self):
        from provider_gateway import proxy_director
        values = {
            "SN_DIRECTOR_BASE_URL": "https://director.example",
            "SN_DIRECTOR_API_KEY": "secret",
            "SN_DIRECTOR_MODEL": "director-model",
            "SN_DIRECTOR_PROVIDER": "openai-compatible"
        }
        with patch.dict("os.environ", values, clear=True), patch("provider_gateway._chat_completion", new=AsyncMock(return_value={
            "storyboard": [{"asset_index": 3, "role": "无效素材"}]
        })):
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(proxy_director({"brief": {}, "assets": [{"name": "only.jpg"}]}))
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertIn("不存在", ctx.exception.detail)

    def test_vision_adapter_keeps_video_asset_and_returns_normalized_assets(self):
        from provider_gateway import proxy_vision_files
        import io
        image = StarletteUploadFile(filename="front.jpg", file=io.BytesIO(b"image-bytes"), headers=Headers({"content-type": "image/jpeg"}))
        video = StarletteUploadFile(filename="inside.mp4", file=io.BytesIO(b"video-bytes"), headers=Headers({"content-type": "video/mp4"}))
        with patch.dict("os.environ", {
            "SN_VISION_BASE_URL": "https://vision.example",
            "SN_VISION_API_KEY": "secret",
            "SN_VISION_MODEL": "vision-model",
            "SN_VISION_PROVIDER": "openai-compatible"
        }, clear=True), patch("provider_gateway._chat_completion", new=AsyncMock(return_value={
            "assets": [{"asset_index": 0, "media_type": "image", "scene": "门头", "role": "开场", "focus_x": 0.5, "focus_y": 0.5}]
        })):
            result = asyncio.run(proxy_vision_files([image, video]))
        self.assertTrue(result["success"])
        self.assertEqual(len(result["assets"]), 2)
        self.assertEqual(result["assets"][1]["media_type"], "video")


    def test_vision_adapter_reorders_results_by_original_upload_index_and_fills_missing(self):
        from provider_gateway import proxy_vision_files
        import io
        first = StarletteUploadFile(filename="front.jpg", file=io.BytesIO(b"first"), headers=Headers({"content-type": "image/jpeg"}))
        second = StarletteUploadFile(filename="room.jpg", file=io.BytesIO(b"second"), headers=Headers({"content-type": "image/jpeg"}))
        values = {
            "SN_VISION_BASE_URL": "https://vision.example",
            "SN_VISION_API_KEY": "secret",
            "SN_VISION_MODEL": "vision-model",
            "SN_VISION_PROVIDER": "openai-compatible"
        }
        response = {"assets": [{"assetIndex": 1, "scene": "客房"}]}
        with patch.dict("os.environ", values, clear=True), patch("provider_gateway._chat_completion", new=AsyncMock(return_value=response)):
            result = asyncio.run(proxy_vision_files([first, second]))
        self.assertEqual([item["asset_index"] for item in result["assets"]], [0, 1])
        self.assertTrue(result["assets"][0]["analysis_fallback"])
        self.assertEqual(result["assets"][1]["scene"], "客房")
        self.assertNotIn("assetIndex", result["assets"][1])

    def test_vision_adapter_rejects_duplicate_asset_indices(self):
        from provider_gateway import proxy_vision_files
        import io
        first = StarletteUploadFile(filename="a.jpg", file=io.BytesIO(b"a"), headers=Headers({"content-type": "image/jpeg"}))
        second = StarletteUploadFile(filename="b.jpg", file=io.BytesIO(b"b"), headers=Headers({"content-type": "image/jpeg"}))
        values = {
            "SN_VISION_BASE_URL": "https://vision.example",
            "SN_VISION_API_KEY": "secret",
            "SN_VISION_MODEL": "vision-model",
            "SN_VISION_PROVIDER": "openai-compatible"
        }
        with patch.dict("os.environ", values, clear=True), patch("provider_gateway._chat_completion", new=AsyncMock(return_value={
            "assets": [{"asset_index": 0}, {"asset_index": 0}]
        })):
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(proxy_vision_files([first, second]))
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertIn("重复", ctx.exception.detail)

    def test_generated_video_quality_adapter_compares_source_and_sampled_frames(self):
        from provider_gateway import proxy_vision_files
        import io
        source = StarletteUploadFile(filename="merchant.jpg", file=io.BytesIO(b"s" * 2048), headers=Headers({"content-type": "image/jpeg"}))
        frame1 = StarletteUploadFile(filename="frame-1.jpg", file=io.BytesIO(b"a" * 2048), headers=Headers({"content-type": "image/jpeg"}))
        frame2 = StarletteUploadFile(filename="frame-2.jpg", file=io.BytesIO(b"b" * 2048), headers=Headers({"content-type": "image/jpeg"}))
        values = {
            "SN_VISION_BASE_URL": "https://vision.example",
            "SN_VISION_API_KEY": "secret",
            "SN_VISION_MODEL": "vision-model",
            "SN_VISION_PROVIDER": "openai-compatible"
        }
        response = {"quality": {
            "score": 86, "pass": True, "identity_preserved": True,
            "motion_natural": True, "background_consistent": True,
            "issues": [], "retry_prompt": ""
        }}
        with patch.dict("os.environ", values, clear=True), \
             patch("provider_gateway._chat_completion", new=AsyncMock(return_value=response)) as mocked:
            result = asyncio.run(proxy_vision_files(
                [frame1, frame2], task="generated_clip_quality",
                timestamps=[0.2, 1.4], duration_seconds=2.0,
                source_image=source, shot_context={"role": "酒店客房展示"}
            ))
        self.assertTrue(result["success"])
        self.assertEqual(result["quality"]["score"], 86)
        self.assertTrue(result["quality"]["pass"])
        messages = mocked.await_args.args[1]
        self.assertIn("商家原始照片", messages[0]["content"])
        self.assertIn("generated_clip_quality", messages[1]["content"][0]["text"])
        self.assertEqual(sum(1 for item in messages[1]["content"] if item.get("type") == "image_url"), 3)

    def test_remote_provider_calls_fail_closed_without_explicit_opt_in(self):
        from provider_gateway import consume_provider_call
        with patch.dict("os.environ", {}, clear=True):
            with self.assertRaises(HTTPException) as ctx:
                consume_provider_call("director_llm")
        self.assertEqual(ctx.exception.status_code, 403)
        self.assertEqual(ctx.exception.detail["code"], "remote_provider_calls_disabled")

    def test_remote_provider_calls_require_and_enforce_daily_limit(self):
        from provider_gateway import consume_provider_call
        import provider_gateway
        from datetime import date
        provider_gateway._quota_day = date.today()
        provider_gateway._quota_calls = {}
        with patch.dict("os.environ", {
            "SN_PROVIDER_CALLS_ENABLED": "true",
            "SN_PROVIDER_DAILY_CALL_LIMIT": "1",
        }, clear=True):
            consume_provider_call("director_llm")
            with self.assertRaises(HTTPException) as ctx:
                consume_provider_call("director_llm")
        self.assertEqual(ctx.exception.status_code, 429)
        self.assertEqual(ctx.exception.detail["code"], "remote_provider_daily_limit_reached")

    def test_remote_provider_calls_do_not_enable_with_zero_daily_limit(self):
        from provider_gateway import consume_provider_call
        with patch.dict("os.environ", {
            "SN_PROVIDER_CALLS_ENABLED": "true",
            "SN_PROVIDER_DAILY_CALL_LIMIT": "0",
        }, clear=True):
            with self.assertRaises(HTTPException) as ctx:
                consume_provider_call("tts")
        self.assertEqual(ctx.exception.status_code, 403)
        self.assertEqual(ctx.exception.detail["code"], "remote_provider_daily_limit_missing")

if __name__ == "__main__":
    unittest.main()
