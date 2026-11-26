"""Meaningful checks for source integrity, review gates and version preservation."""

from datetime import date
import importlib.util
from pathlib import Path
import shutil
import socket
import tempfile
import unittest
from unittest.mock import patch


MODULE_PATH = Path(__file__).resolve().parents[1] / "prepare_review.py"
SPEC = importlib.util.spec_from_file_location("prepare_review", MODULE_PATH)
helper = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(helper)
PROJECT = MODULE_PATH.parents[1]


class ReviewWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="neptrails-video-review-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        for folder in ("assets", "references", "scripts", "agent"):
            shutil.copytree(PROJECT / folder, self.root / folder, ignore=shutil.ignore_patterns("tools", "__pycache__"))
        (self.root / "drafts").mkdir()
        for filename in ("01-storyboard.md", "02-facebook-posts.md"):
            shutil.copyfile(PROJECT / "drafts" / filename, self.root / "drafts" / filename)
        self.brief = helper.read_json(self.root / "agent/example-brief.json")

    def write_brief(self):
        helper.save_json(self.root / "agent/example-brief.json", self.brief)

    def master(self):
        return self.root / "assets/characters/647FF704-E4C4-43B2-B793-CF3B889F80B0.jpeg"

    def test_real_asset_hashes_and_unchanged_sources(self):
        before = helper.digest(self.master())
        manifest = helper.verify_assets(self.root)
        self.assertEqual(len(manifest["assets"]), 4)
        helper.prepare(self.root, "agent/example-brief.json")
        self.assertEqual(before, helper.digest(self.master()))
        self.assertEqual(before, helper.MASTER_SHA256)

    def test_missing_master_blocks_without_sample_fallback(self):
        self.master().unlink()
        folder, result = helper.prepare(self.root, "agent/example-brief.json")
        self.assertEqual(result["status"], "Blocked")
        self.assertIn("missing approved reference", " ".join(result["issues"]))
        self.assertEqual(result["generated_media"], [])
        self.assertFalse(helper.read_json(folder / "assets-manifest.json")["verified"])

    def test_changed_master_cannot_be_reapproved_by_changing_manifest(self):
        self.master().write_bytes(b"replacement image")
        manifest = helper.read_json(self.root / "assets/manifest.json")
        entry = next(item for item in manifest["assets"] if item["id"] == helper.MASTER_ID)
        entry["sha256"] = helper.digest(self.master())
        entry["bytes"] = self.master().stat().st_size
        helper.save_json(self.root / "assets/manifest.json", manifest)
        with self.assertRaisesRegex(helper.ReferenceError, "master hash"):
            helper.verify_assets(self.root)

    def test_publication_authorization_is_rejected(self):
        self.brief["publication_authorized"] = True
        self.write_brief()
        with self.assertRaisesRegex(ValueError, "cannot publish"):
            helper.prepare(self.root, "agent/example-brief.json")
        self.assertFalse((self.root / "drafts/reviews").exists())

    def test_missing_fact_evidence_needs_facts(self):
        self.brief["factual_claims"] = [{"claim": "A Discovery is available for instant booking.", "source": None, "verified": False}]
        self.write_brief()
        _, result = helper.prepare(self.root, "agent/example-brief.json")
        self.assertEqual(result["status"], "Needs facts")
        self.assertIsNone(result["approval_record"])

    def test_versions_preserve_previous_drafts_and_complete_package(self):
        first, first_result = helper.prepare(self.root, "agent/example-brief.json")
        original = (first / "video-script.md").read_text()
        source = self.root / self.brief["sources"]["video-script.md"]
        source.write_text(original + "\nRevision for review.\n", encoding="utf-8")
        second, second_result = helper.prepare(self.root, "agent/example-brief.json")
        self.assertEqual(first_result["revision"], 1)
        self.assertEqual(second_result["revision"], 2)
        self.assertEqual((first / "video-script.md").read_text(), original)
        self.assertNotEqual((second / "video-script.md").read_text(), original)
        self.assertEqual({path.name for path in second.iterdir()}, {
            "brief.json", "video-script.md", "storyboard.md", "posts.md", "assets-manifest.json", "review.json", "qa.md", "audit.jsonl"
        })
        self.assertTrue(second_result["inputs"])
        self.assertIn("Nepali dialogue and typography", second_result["human_review_pending"])
        self.assertIsNone(second_result["reference_image_attachment_evidence"])
        self.assertIsNone(second_result["publication_record"])

    def test_outside_paths_and_symlinks_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "leaves Video Development"):
            helper.local_path(self.root, "../outside.md")
        (self.root / "escape").symlink_to(self.root.parent, target_is_directory=True)
        with self.assertRaisesRegex(ValueError, "leaves Video Development"):
            helper.local_path(self.root, "escape/outside.md")

    def test_sales_stub_rejects_missing_consent_stale_facts_and_instant_booking(self):
        record = {"property_id": "fictional-pilot", "listing_stage": "Discovery", "source_reference": "fictional exercise",
                  "last_verified_at": "2026-01-01", "publication_consent": None, "media_use_approved": None, "instant_booking": True}
        issues = helper.validate_sales_handoff(record, today=date(2026, 11, 14))
        self.assertTrue(any("consent" in item for item in issues))
        self.assertTrue(any("Instant booking" in item for item in issues))
        self.assertTrue(any("90-day" in item for item in issues))
        record.update(last_verified_at="2026-11-14", publication_consent=True, media_use_approved=True, instant_booking=False)
        self.assertEqual(helper.validate_sales_handoff(record, today=date(2026, 11, 14)), [])
        record["phone"] = "private placeholder"
        self.assertTrue(helper.validate_sales_handoff(record, today=date(2026, 11, 14)))
        record["listing_stage"] = []
        self.assertTrue(helper.validate_sales_handoff(record, today=date(2026, 11, 14)))

    def test_preparation_performs_no_network_or_media_generation(self):
        with patch.object(socket, "socket", side_effect=AssertionError("network forbidden")), patch.object(socket, "create_connection", side_effect=AssertionError("network forbidden")):
            _, result = helper.prepare(self.root, "agent/example-brief.json")
        self.assertEqual(result["status"], "Ready for user review")
        self.assertFalse(result["publication_authorized"])
        self.assertIn("unconfigured", result["capabilities"]["image_generation"])
        self.assertEqual(result["generated_media"], [])


if __name__ == "__main__":
    unittest.main()
