"""Standard-library tests for Discovery analytics intake and recommendations."""

import csv
import hashlib
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from intake import load_source, recommend


class IntakeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def write(self, name, content):
        path = self.root / name
        if isinstance(content, bytes):
            path.write_bytes(content)
        else:
            path.write_text(content, encoding="utf-8")
        return path

    def test_loads_discovery_dashboard_csv_and_drops_extra_columns(self):
        path = self.write(
            "dashboard.csv",
            "section,key,label,value,period,contact_phone\n"
            "KPI,active,Active Discoveries,264,Current,+9779800000000\n",
        )

        result = load_source(path)

        self.assertEqual(result["status"], "ready")
        self.assertEqual(result["source_type"], "csv")
        self.assertEqual(len(result["source_sha256"]), 64)
        self.assertTrue(result["received_at"].endswith("Z"))
        self.assertEqual(result["metrics"], [{
            "section": "KPI",
            "key": "active",
            "label": "Active Discoveries",
            "value": 264,
            "period": "Current",
        }])
        self.assertNotIn("contact_phone", result["metrics"][0])
        self.assertNotIn("+9779800000000", json.dumps(result["metrics"]))
        self.assertIn("unrecognized_csv_columns_ignored", result["warnings"])
        self.assertIn("capture_time", result["missing_context"])

    def test_missing_csv_fields_return_review_state_with_explicit_fields(self):
        path = self.write("incomplete.csv", "section,label,value,period\nKPI,Active Discoveries,3,Current\n")

        result = load_source(path)

        self.assertEqual(result["status"], "needs_review")
        self.assertTrue(result["needs_review"])
        self.assertEqual(result["metrics"], [])
        self.assertIn("csv.columns.key", result["missing_context"])

    def test_json_metrics_list_is_normalized_without_extra_fields(self):
        path = self.write("metrics.json", json.dumps({
            "metrics": [{
                "section": "KPI",
                "key": "overdueTasks",
                "label": "Overdue Tasks",
                "value": 3,
                "period": "Current",
                "owner_phone": "+9779800000000",
            }],
            "unrelated": {"email": "person@example.com"},
        }))

        result = load_source(path)

        self.assertEqual(result["status"], "ready")
        self.assertEqual(result["metrics"], [{
            "section": "KPI",
            "key": "overdueTasks",
            "label": "Overdue Tasks",
            "value": 3,
            "period": "Current",
        }])
        self.assertNotIn("owner_phone", result["metrics"][0])
        self.assertNotIn("person@example.com", json.dumps(result["metrics"]))

    def test_nonfinite_csv_value_is_not_normalized(self):
        path = self.write("nonfinite.csv", "section,key,label,value,period\nKPI,active,Active Discoveries,NaN,Current\n")

        result = load_source(path)

        self.assertEqual(result["status"], "needs_review")
        self.assertEqual(result["metrics"], [])
        self.assertIn("metrics[0].value", result["missing_context"])

    def test_nonfinite_json_constant_is_rejected(self):
        path = self.write(
            "nonfinite.json",
            '{"metrics":[{"section":"KPI","key":"active","label":"Active Discoveries","value":NaN,"period":"Current"}]}',
        )

        result = load_source(path)

        self.assertEqual(result["status"], "needs_review")
        self.assertEqual(result["metrics"], [])
        self.assertIn("json.metrics", result["missing_context"])

    def test_screenshot_without_transcription_is_reviewable_not_an_exception(self):
        path = self.write("dashboard.png", b"image bytes")

        result = load_source(path)

        self.assertEqual(result["source_type"], "screenshot")
        self.assertEqual(result["status"], "needs_review")
        self.assertEqual(result["metrics"], [])
        self.assertIn("transcription", result["missing_context"])
        self.assertIn("transcription.source_sha256", result["missing_context"])
        self.assertIn("transcription.reviewer", result["missing_context"])
        self.assertIn("transcription.reviewed_at", result["missing_context"])

    def _transcription(self, source, *, source_sha256=None, metrics=None):
        digest = hashlib.sha256(source.read_bytes()).hexdigest()
        return self.write("review.json", json.dumps({
            "source_sha256": source_sha256 or digest,
            "reviewer": "Director",
            "reviewed_at": "2026-11-17T09:00:00+05:45",
            "metrics": metrics or [{
                "section": "KPI",
                "key": "active",
                "label": "Active Discoveries",
                "value": 264,
                "period": "Current",
                "property_name": "must not pass through",
            }],
        }))

    def test_bound_reviewed_screenshot_transcription_is_accepted(self):
        source = self.write("chart.webp", b"reviewed source image")
        transcript = self._transcription(source)

        result = load_source(source, transcript)

        self.assertEqual(result["status"], "ready")
        self.assertFalse(result["needs_review"])
        self.assertEqual(result["review"]["reviewer"], "Director")
        self.assertEqual(result["review"]["source_sha256"], result["source_sha256"])
        self.assertEqual(result["metrics"][0]["value"], 264)
        self.assertNotIn("property_name", result["metrics"][0])

    def test_wrong_screenshot_hash_discards_transcribed_values(self):
        source = self.write("chart.png", b"original screenshot")
        transcript = self._transcription(source, source_sha256="0" * 64)

        result = load_source(source, transcript)

        self.assertEqual(result["status"], "needs_review")
        self.assertEqual(result["metrics"], [])
        self.assertIn("transcription_source_hash_mismatch", result["warnings"])
        self.assertIn("transcription.source_sha256", result["missing_context"])

    def test_pdf_uses_local_pdftotext_but_requires_key_confirmation(self):
        path = self.write("dashboard.pdf", b"%PDF placeholder")
        extracted = (
            "Neptrails Discovery and Sales Management System\n"
            "KPI | Active Discoveries | 264 | Current\n"
        )
        completed = subprocess.CompletedProcess(["pdftotext"], 0, stdout=extracted, stderr="")
        with patch("intake.shutil.which", return_value="/usr/bin/pdftotext"), patch(
            "intake.subprocess.run", return_value=completed
        ):
            result = load_source(path)

        self.assertEqual(result["source_type"], "pdf")
        self.assertEqual(result["status"], "needs_review")
        self.assertEqual(result["metrics"][0]["value"], 264)
        self.assertEqual(result["metrics"][0]["key"], "active_discoveries")
        self.assertIn("metric_keys", result["missing_context"])

    def test_pdf_without_pdftotext_or_transcript_returns_missing_context(self):
        path = self.write("dashboard.pdf", b"%PDF placeholder")
        with patch("intake.shutil.which", return_value=None):
            result = load_source(path)

        self.assertEqual(result["status"], "needs_review")
        self.assertEqual(result["metrics"], [])
        self.assertIn("pdftotext_or_reviewed_transcription", result["missing_context"])

    def test_recommendation_uses_supported_operational_metric_with_caveat(self):
        summary = {
            "status": "ready",
            "needs_review": False,
            "missing_context": ["capture_time"],
            "metrics": [{
                "section": "KPI",
                "key": "overdueTasks",
                "label": "Overdue Tasks",
                "value": 3,
                "period": "Current",
                "extra_contact": "not included",
            }],
        }

        result = recommend(summary)

        self.assertEqual(result["status"], "proposed")
        self.assertEqual(result["focus"], "partner_follow_up_workload")
        self.assertEqual(result["action"], "internal_review")
        self.assertIn("Ask Sales to review", result["suggested_action"])
        self.assertEqual(result["basis_metrics"][0]["value"], 3)
        self.assertTrue(result["requires_human_review"])
        self.assertIn("not a claim about audience interest", result["rationale"])
        self.assertIn("missing source context: capture_time", result["unknown_area"])
        self.assertNotIn("success_probability_pct", result)
        self.assertNotIn("extra_contact", json.dumps(result))

    def test_recommendation_falls_back_when_source_needs_review(self):
        result = recommend({
            "needs_review": True,
            "missing_context": ["transcription.source_sha256"],
            "metrics": [{
                "section": "KPI",
                "key": "overdueTasks",
                "label": "Overdue Tasks",
                "value": 3,
                "period": "Current",
            }],
        })

        self.assertEqual(result["status"], "needs_review")
        self.assertEqual(result["focus"], "broad_evergreen_content")
        self.assertEqual(result["action"], "needs_review")
        self.assertIn("Draft a broad", result["suggested_action"])
        self.assertEqual(result["basis_metrics"], [])
        self.assertIn("missing source context: transcription.source_sha256", result["unknown_area"])

    def test_recommendation_uses_broad_fallback_for_unrelated_aggregate(self):
        result = recommend({
            "needs_review": False,
            "metrics": [{
                "section": "KPI",
                "key": "active",
                "label": "Active Discoveries",
                "value": 264,
                "period": "Current",
            }],
        })

        self.assertEqual(result["status"], "insufficient_evidence")
        self.assertEqual(result["basis_metrics"], [])
        self.assertEqual(result["topic"], "Practical trail preparation")
        self.assertTrue(result["requires_human_review"])


if __name__ == "__main__":
    unittest.main()
