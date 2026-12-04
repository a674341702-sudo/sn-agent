import unittest

from merchant_pipeline import (
    MerchantBrief, MediaItem, MediaAnalysisRequest, StoryboardRequest,
    generate_content, analyze_media, generate_storyboard, get_music_plan
)


class MerchantPipelineTests(unittest.TestCase):
    def test_copy_uses_only_supplied_facts(self):
        result = generate_content(MerchantBrief(
            shop="云朵咖啡", industry="餐饮探店", product="手冲咖啡",
            selling_points=["现磨咖啡"], cta="欢迎到店体验"
        ))
        self.assertTrue(result["success"])
        self.assertIn("手冲咖啡", result["narration"])
        self.assertIn("现磨咖啡", result["narration"])
        self.assertNotIn("立减", result["narration"])
        self.assertEqual(result["mode"], "rule_based_draft")
        self.assertFalse(result["provider_configured"])

    def test_media_analysis_discloses_heuristic_mode(self):
        result = analyze_media(MediaAnalysisRequest(
            industry="餐饮探店",
            assets=[MediaItem(name="门店招牌.jpg"), MediaItem(name="IMG_001.jpg")]
        ))
        self.assertEqual(result["analysis_mode"], "filename_and_metadata_heuristic")
        self.assertEqual(result["assets"][0]["suggested_role"], "门店门头")
        self.assertFalse(result["vision_model_configured"])

    def test_storyboard_orders_and_respects_target_duration(self):
        result = generate_storyboard(StoryboardRequest(
            industry="酒店民宿", target_seconds=30,
            assets=[MediaItem(name="房间全景.jpg"), MediaItem(name="酒店门头.jpg")]
        ))
        self.assertEqual(len(result["shots"]), 2)
        self.assertEqual(result["shots"][0]["role"], "门店门头")
        total = sum(item["duration"] for item in result["shots"])
        self.assertLessEqual(total, 30.01)
        self.assertFalse(result["vision_model_configured"])

    def test_music_plan_is_industry_matched_and_truthful(self):
        result = get_music_plan("酒店民宿")
        self.assertEqual(result["style"], "舒缓轻奢")
        self.assertEqual(result["generation_mode"], "browser_synthesized_original_audio")
        self.assertFalse(result["ai_music_model_configured"])


if __name__ == "__main__":
    unittest.main()
