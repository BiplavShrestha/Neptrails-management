"""Tests for the Content request and output adapter (stdlib only)."""

import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from content_adapter import index_outputs, prepare_request


PROJECT = Path("/Users/biplavshrestha_office/Documents/Github/Neptrails-Management")
PHOTO_BATCH = PROJECT / "Content/Photo Development/outputs/pack-the-right-things_v002"
VIDEO_MANIFEST = PROJECT / "Content/Video Development/outputs/character-travel-v001/render-manifest.json"


class ContentAdapterTests(unittest.TestCase):
    def test_real_packing_batch_has_hash_checked_theme_assets(self):
        if not (PHOTO_BATCH / "run.json").is_file():
            self.skipTest("live packing photo batch is not available")
        result = index_outputs([PHOTO_BATCH], "pack-the-right-things")
        self.assertEqual(len(result["assets"]), 11)
        self.assertEqual(result["pending"], [])
        self.assertEqual({asset["media_type"] for asset in result["assets"]}, {"photo"})
        for asset in result["assets"]:
            self.assertTrue(Path(asset["path"]).is_file())
            self.assertEqual(asset["sha256"], hashlib.sha256(Path(asset["path"]).read_bytes()).hexdigest())
            self.assertEqual(len(asset["files"]), 2)
            self.assertTrue(all(item["sha256_matches_manifest"] is True for item in asset["files"]))
            self.assertIsNone(asset["review"]["structured_status"])
            self.assertIsInstance(asset["review"]["reported_note"], str)

    def test_real_character_animation_is_indexed_with_caption_and_review(self):
        if not VIDEO_MANIFEST.is_file():
            self.skipTest("live character animation is not available")
        result = index_outputs([VIDEO_MANIFEST], "character-travel")
        self.assertEqual(result["pending"], [])
        self.assertEqual(len(result["assets"]), 1)
        asset = result["assets"][0]
        self.assertEqual(asset["media_type"], "video")
        self.assertEqual(asset["version"], "character-travel-v001")
        self.assertTrue(Path(asset["path"]).is_file())
        self.assertEqual(asset["sha256"], hashlib.sha256(Path(asset["path"]).read_bytes()).hexdigest())
        self.assertEqual(asset["review"]["status"], "Rendered for user review")
        self.assertEqual(asset["review"]["sha256_matches_manifest"], True)
        self.assertTrue(asset["caption"])
        self.assertTrue(asset["caption_details"]["source_path"].endswith("06-character-travel-caption.md"))

    def test_incomplete_photo_theme_remains_pending(self):
        with tempfile.TemporaryDirectory() as temp:
            run_dir = Path(temp) / "sample_v001"
            theme_dir = run_dir / "finished-theme" / "render"
            theme_dir.mkdir(parents=True)
            png = theme_dir / "photo.png"
            jpg = theme_dir / "photo.jpg"
            png.write_bytes(b"png example")
            jpg.write_bytes(b"jpg example")
            hashes = {"photo.png": hashlib.sha256(png.read_bytes()).hexdigest(),
                      "photo.jpg": hashlib.sha256(jpg.read_bytes()).hexdigest()}
            (theme_dir / "render.json").write_text(json.dumps({
                "theme": "finished-theme", "dimensions": [80, 120],
                "exports": hashes, "review": "Source note only", "references": [],
            }), encoding="utf-8")
            (run_dir / "brief.json").write_text(json.dumps({
                "slug": "sample", "copy_by_theme": {"finished-theme": {"headline": "Map"}},
            }), encoding="utf-8")
            (run_dir / "run.json").write_text(json.dumps({
                "schema_version": 1, "topic": "Sample",
                "jobs": [
                    {"id": "finished-theme", "code": "A", "name": "Finished", "references": [],
                     "prompt_file": "finished-theme/prompt.txt"},
                    {"id": "unfinished-theme", "code": "B", "name": "Unfinished", "references": [],
                     "prompt_file": "unfinished-theme/prompt.txt"},
                ],
            }), encoding="utf-8")

            result = index_outputs([run_dir], "sample-campaign")
            self.assertEqual([item["theme"]["id"] for item in result["assets"]], ["finished-theme"])
            self.assertEqual(len(result["pending"]), 1)
            self.assertEqual(result["pending"][0]["theme_id"], "unfinished-theme")
            self.assertEqual(result["pending"][0]["reason"], "incomplete_theme")

    def test_direct_topic_prepares_photo_and_video_requests_without_rendering(self):
        if not (PROJECT / "Content/Photo Development/themes/catalog.json").is_file():
            self.skipTest("live Content projects are not available")
        with tempfile.TemporaryDirectory() as temp:
            result = prepare_request({
                "topic": "Trail junction mapping",
                "title": "Choose from the map",
                "area": "Annapurna region",
                "focus": "How to compare three trail branches",
                "outputs": ["photo", "video"],
                "source": "direct_user",
            }, PROJECT, Path(temp))
            self.assertEqual(result["campaign_id"], "choose-from-the-map")
            self.assertTrue(Path(result["request_json"]).is_file())
            self.assertTrue(Path(result["request_markdown"]).is_file())
            photo = json.loads(Path(result["photo_brief"]).read_text(encoding="utf-8"))
            catalog = json.loads((PROJECT / "Content/Photo Development/themes/catalog.json").read_text(encoding="utf-8"))
            ids = {item["id"] for item in catalog["themes"]}
            self.assertEqual(set(photo["copy_by_theme"]), ids)
            self.assertIn("Trail junction mapping", photo["prompt"])
            self.assertIn("Choose from the map", photo["prompt"])
            self.assertIn("photo_run.py", result["photo_command"])
            self.assertIn("--output-dir", result["photo_command"])
            video = json.loads(Path(result["video_request"]).read_text(encoding="utf-8"))
            self.assertEqual(video["campaign_id"], "choose-from-the-map")
            self.assertIn("Choose from the map", video["prompt"])
            self.assertEqual(video["publication_authorized"], False)
            self.assertEqual(video["sources"]["posts.md"], "drafts/content-requests/choose-from-the-map/posts.md")
            self.assertFalse((Path(temp) / "choose-from-the-map_v001" / "photo-runs").exists())


    def test_photo_handoff_uses_configured_compatible_python(self):
        if not (PROJECT / "Content/Photo Development/themes/catalog.json").is_file():
            self.skipTest("live Content projects are not available")
        with tempfile.TemporaryDirectory() as temp:
            with patch.dict(os.environ, {"NEPTRAILS_PHOTO_PYTHON": "/compatible/python3.12"}):
                with patch("content_adapter._supports_photo_pipeline", return_value=True):
                    result = prepare_request({"topic": "Journey", "outputs": ["photo"]}, PROJECT, Path(temp))
            self.assertTrue(result["photo_command"].startswith("/compatible/python3.12 "))
            self.assertIn("Verified Python 3.11+", result["photo_runtime_note"])
            self.assertIsNone(result["video_request"])
            request = Path(result["request_markdown"]).read_text(encoding="utf-8")
            self.assertIn("Runtime: Verified Python 3.11+", request)

    def test_photo_handoff_rejects_incompatible_configured_python(self):
        if not (PROJECT / "Content/Photo Development/themes/catalog.json").is_file():
            self.skipTest("live Content projects are not available")
        with tempfile.TemporaryDirectory() as temp:
            with patch.dict(os.environ, {"NEPTRAILS_PHOTO_PYTHON": "/incompatible/python"}):
                with patch("content_adapter._supports_photo_pipeline", return_value=False):
                    with self.assertRaisesRegex(ValueError, "Python 3.11\+"):
                        prepare_request({"topic": "Journey", "outputs": ["photo"]}, PROJECT, Path(temp))


if __name__ == "__main__":
    unittest.main()
