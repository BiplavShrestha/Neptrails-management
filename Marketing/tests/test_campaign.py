"""Exercise the Marketing handoffs with real local Content assets and mocked Buffer."""
from datetime import datetime, timedelta, timezone
import io
import json
import os
from pathlib import Path
import socket
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

MARKETING = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(MARKETING / "pipeline"))

import buffer_publish
import campaign
import outcomes
import releases
from store import Campaign, atomic_json, file_digest


class CampaignFlow(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.temp = Path(temporary.name)
        self.data = self.temp / "campaigns"
        self.project = Path(os.environ.get("NEPTRAILS_TEST_PROJECT_ROOT", MARKETING.parent))
        self.now = datetime.now(timezone.utc)

    def run_command(self, *args):
        parsed = campaign.parser().parse_args([
            "--project-root", str(self.project), "--campaigns-root", str(self.data), *(str(arg) for arg in args),
        ])
        return campaign.run(parsed)

    def write(self, name, document):
        path = self.temp / name
        atomic_json(path, document)
        return path

    def start(self, cid, origin):
        if origin == "direct":
            result = self.run_command("create", "--campaign-id", cid,
                                      "--topic", "Trail signs: close-ups", "--title", "Read each sign!")
            self.assertEqual(result["brief"]["title"], "Read each sign!")
            self.assertEqual(result["brief"]["topic"], "Trail signs: close-ups")
            return
        metric = {"section": "Overview", "key": "properties", "label": "Properties", "value": 11,
                  "period": "2026-10-01 to 2026-10-31"}
        if origin == "csv":
            source = self.temp / "discovery.csv"
            source.write_text("section,key,label,value,period\n" + ",".join(map(str, metric.values())) + "\n")
            self.run_command("create", "--campaign-id", cid, "--source", source)
        else:
            source = self.temp / "discovery.png"
            source.write_bytes(bytes.fromhex(
                "89504e470d0a1a0a0000000d4948445200000001000000010804000000b51c0c02"
                "0000000b4944415478da6364f80f00010501012718e3660000000049454e44ae426082"
            ))
            blocked = self.run_command("create", "--campaign-id", cid, "--source", source)
            self.assertEqual(blocked["brief"]["publication_action"], "needs_review")
            with self.assertRaisesRegex(ValueError, "social-post decision"):
                self.run_command("prepare-content", cid)
            reviewed = self.write("transcription.json", {"source_sha256": file_digest(source), "reviewer": "Fixture reviewer",
                                  "reviewed_at": self.now.isoformat(), "metrics": [metric]})
            self.run_command("intake", cid, "--transcription", reviewed)
        self.assertEqual(self.run_command("brief", cid)["publication_action"], "needs_review")
        self.run_command("brief", cid, "--input", self.write("brief.json", {
            "publication_action": "social_post",
            "rationale": "Fixture review chose an evergreen topic without publishing dashboard figures.",
        }))
        with Campaign.open(self.data, cid) as record:
            available = record.current("intake")["data"]["summary"]
            self.assertEqual(len(available["metrics"]), 1)
            self.assertEqual(available["source_sha256"], file_digest(source))

    def review(self, cid):
        request = self.run_command("prepare-content", cid)["data"]
        for key in ("photo_brief", "video_request"):
            self.assertTrue(Path(request[key]).is_file())
        photo = self.project / "Content/Photo Development/outputs/pack-the-right-things_v002"
        video = self.project / "Content/Video Development/outputs/character-travel-v001"
        batch = self.run_command("attach", cid, "--source", photo, video)["data"]
        self.assertEqual(len(batch["assets"]), 12)
        output = self.temp / "upload-package"
        package = self.run_command("export-media", cid, "--output-dir", output,
                                   "--base-url", "https://media.example.com/neptrails")
        self.assertEqual(len(package["assets"]), 12)
        for staged in package["assets"]:
            path = Path(staged["local_path"])
            self.assertEqual(file_digest(path), staged["sha256"])
            self.assertEqual(staged["media_url"], f"https://media.example.com/neptrails/{path.name}")
            self.assertTrue(path.name.startswith(staged["sha256"]))
        again = self.run_command("export-media", cid, "--output-dir", output,
                                 "--base-url", "https://media.example.com/neptrails")
        self.assertEqual(package, again)
        self.assertEqual(set(output.resolve().iterdir()), {Path(item["local_path"]) for item in package["assets"]})
        draft = self.run_command("review-template", cid)
        with self.assertRaisesRegex(ValueError, "reviewer"):
            self.run_command("evaluate", cid, "--input", self.write("incomplete.json", draft))
        draft["reviewer"] = "Synthetic test review"
        for item in draft["reviews"]:
            item["ratings"] = dict.fromkeys(item["ratings"], 4)
            item["reasons"] = dict.fromkeys(item["reasons"], "Synthetic test rationale")
        self.run_command("evaluate", cid, "--input", self.write("scores.json", draft))
        template = self.run_command("release-template", cid)
        self.assertEqual(len(template["targets"]), 2)
        for target in template["targets"]:
            fmt = target["post_format"]
            target.update(channel_id=f"mock-{fmt}", caption=f"Synthetic {fmt} caption",
                          media_url=f"https://media.example.com/{fmt}.{'mp4' if fmt == 'reel' else 'png'}")
            if fmt == "reel":
                due = self.now.astimezone(timezone(timedelta(hours=5, minutes=45))) + timedelta(days=2)
                target.update(action="schedule", publish_at=due.replace(microsecond=0).isoformat())
        return template

    def test_campaign_routes_and_publish(self):
        for origin in ("direct", "csv", "screenshot"):
            with self.subTest(origin=origin):
                cid = f"test-{origin}"
                self.start(cid, origin)
                template = self.review(cid)
                selected = self.run_command("release", cid, "--input", self.write("selection.json", template))
                rid, checksum = selected["release_id"], selected["digest"]
                dry_run = self.run_command("publish", cid, rid)
                self.assertFalse(dry_run["approved"])
                posts = [item["request"]["variables"]["input"] for item in dry_run["targets"]]
                self.assertEqual([item["mode"] for item in posts], ["shareNow", "customScheduled"])
                self.assertTrue(posts[1]["dueAt"].endswith("Z"))
                with self.assertRaisesRegex(ValueError, "digest"):
                    self.run_command("approve", cid, rid, "--by", "Fixture approver", "--digest", "invalid")
                self.run_command("approve", cid, rid, "--by", "Fixture approver", "--digest", checksum)
                sent = []
                verified = []

                def sender(payload, token):
                    channel = payload["variables"]["input"]["channelId"]
                    sent.append(channel)
                    if sent == ["mock-feed", "mock-reel"]:
                        raise buffer_publish.BufferError("Synthetic ambiguous error")
                    return {"id": f"mock-id-{channel}", "status": "buffer"}

                with Campaign.open(self.data, cid) as record:
                    def execute():
                        return releases.publish(record, rid, execute=True, token="mock-token", sender=sender,
                                                hosted_verifier=lambda target: verified.append(target["channel_id"]))
                    first = execute()["targets"]
                    self.assertEqual([row["state"] for row in first], ["accepted", "unknown"])
                    execute()
                    self.assertEqual(sent, ["mock-feed", "mock-reel"])
                    outcomes.record_delivery(record, rid, {
                        "channel_id": "mock-reel", "state": "not_submitted",
                        "source": "Fixture check: post explicitly absent from Buffer",
                    })
                    self.assertEqual([row["state"] for row in execute()["targets"]], ["accepted", "accepted"])
                    self.assertEqual(sent, ["mock-feed", "mock-reel", "mock-reel"])
                    self.assertEqual(sent, verified)
                for post in posts:
                    channel = post["channelId"]
                    delivery = self.run_command("delivery-template", cid, rid, "--channel", channel)
                    delivery.update(actual_publish_at=(self.now - timedelta(days=8)).isoformat(),
                                    source="Synthetic mocked delivery")
                    self.run_command("delivery", cid, rid, "--input", self.write("delivery.json", delivery))
                results = self.run_command("results-template", cid, rid)
                results["next_action"] = "Run a comparable second campaign"
                for result in results["results"]:
                    result.update(
                        numerator=10, denominator=200, paid=False, source="Synthetic platform export",
                        window_end=(self.now - timedelta(days=1)).isoformat(),
                    )
                self.run_command("results", cid, rid, "--input", self.write("results.json", results))
                summary = self.run_command("summary", cid)
                self.assertEqual([item["rate"] for item in summary["observed_social_results"]], [50, 50])
                self.assertEqual(len(self.run_command("status", cid)["releases"]), 1)
                with Campaign.open(self.data, cid) as record:
                    release_path = record.path / record.current_ref(f"release-{rid}")
                    stale = json.loads(release_path.read_text())
                    stale["data"]["targets"][0]["caption"] = "Edited after approval"
                    atomic_json(release_path, stale)
                    with self.assertRaisesRegex(ValueError, "integrity"):
                        releases.publish(record, rid)

    def test_replace_content_batch_preserves_history_and_requires_new_review(self):
        cid = "revision-test"
        self.start(cid, "direct")
        old_run = self.temp / "packing-v002"
        new_run = self.temp / "packing-v003"
        old_run.mkdir()
        new_run.mkdir()

        def index_outputs(runs, campaign_id):
            assets = []
            for run in runs:
                for theme in ("04", "original"):
                    assets.append({"asset_id": f"{campaign_id}--{run.name}--{theme}",
                                   "version": run.name, "path": str(run / f"{theme}.png"),
                                   "sha256": "1" * 64, "media_type": "photo"})
            return {"assets": assets, "pending": []}

        with patch.object(campaign.content_adapter, "index_outputs", side_effect=index_outputs) as index:
            original = self.run_command("attach", cid, "--source", old_run)["data"]
            review = self.run_command("review-template", cid)
            review["reviewer"] = "Fixture reviewer"
            for row in review["reviews"]:
                row["ratings"] = dict.fromkeys(row["ratings"], 4)
                row["reasons"] = dict.fromkeys(row["reasons"], "Fixture reason")
            ratings = self.write("old-ratings.json", review)
            self.run_command("evaluate", cid, "--input", ratings)
            previous = self.run_command("status", cid)
            self.assertTrue(previous["evaluation_current"])

            current = self.run_command("attach", cid, "--replace", "--source", new_run)["data"]
            self.assertEqual(index.call_args.args[0], [new_run.resolve()])
            self.assertEqual(current["run_paths"], [str(new_run.resolve())])
            self.assertEqual({item["version"] for item in current["assets"]}, {new_run.name})
            self.assertEqual(len(current["assets"]), len(original["assets"]))

            status = self.run_command("status", cid)
            self.assertFalse(status["evaluation_current"])
            self.assertNotEqual(status["records"]["batch"], previous["records"]["batch"])
            self.assertEqual(status["records"]["evaluation"], previous["records"]["evaluation"])
            history = self.data / cid / previous["records"]["batch"]
            self.assertEqual(json.loads(history.read_text())["data"], original)
            with self.assertRaisesRegex(ValueError, "older or different Content batch"):
                self.run_command("evaluate", cid, "--input", ratings)
            with self.assertRaisesRegex(ValueError, "review the current"):
                self.run_command("release-template", cid)
            new_review = self.run_command("review-template", cid)
            self.assertEqual(new_review["batch_ref"], status["records"]["batch"])
            self.assertTrue(all(new_run.name in row["asset_id"] for row in new_review["reviews"]))

    def test_hosted_media_must_match_exact_approved_bytes(self):
        asset = self.temp / "asset.png"
        asset.write_bytes(b"approved")
        target = {"media_url": "https://media.example.com/asset.png", "asset_path": str(asset),
                  "asset_sha256": file_digest(asset)}

        def resolve(*args, **kwargs):
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("8.8.8.8", 443))]

        buffer_publish.verify_hosted_media(target, resolver=resolve, opener=lambda *a, **k: io.BytesIO(b"approved"))
        with self.assertRaisesRegex(ValueError, "bytes do not match"):
            buffer_publish.verify_hosted_media(target, resolver=resolve, opener=lambda *a, **k: io.BytesIO(b"modified"))
        staged = self.temp / "staged.png"
        releases.stage_media(asset, staged, target["asset_sha256"])
        self.assertEqual(staged.read_bytes(), b"approved")
        staged.write_bytes(b"unexpected")
        with self.assertRaisesRegex(ValueError, "does not match its hash"):
            releases.stage_media(asset, staged, target["asset_sha256"])
        self.assertEqual(staged.read_bytes(), b"unexpected")
        asset.write_bytes(b"changed")
        target["asset_id"] = "fixture"
        with self.assertRaisesRegex(ValueError, "changed"):
            releases.verify_media(target)
