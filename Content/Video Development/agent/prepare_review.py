#!/usr/bin/env python3
"""Verify local references and snapshot written drafts. No network or rendering."""

import argparse
from datetime import date, datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import re
import shutil
import sys


ROOT = Path(__file__).resolve().parents[1]
NEPAL_TIME = timezone(timedelta(hours=5, minutes=45))
MASTER_ID = "nepte-master-v1"
MASTER_SHA256 = "0fbe753ca0d71905f748e469786caf820804fc8e42050c1d3f490c35e7b53ce9"
REQUIRED_ASSETS = {MASTER_ID, "nepte-sample", "nepti-sample", "nepte-nepti-sample"}
SOURCE_NAMES = {"video-script.md", "storyboard.md", "posts.md"}


class ReferenceError(ValueError):
    pass


def local_path(root, value):
    """Reject absolute paths, traversal and symlinks leaving this workspace."""
    if not isinstance(value, str) or not value or Path(value).is_absolute():
        raise ValueError("Expected a nonempty path relative to Video Development.")
    path = (root / value).resolve()
    try:
        path.relative_to(root.resolve())
    except ValueError:
        raise ValueError("Path leaves Video Development: " + value)
    return path


def read_json(path):
    with path.open(encoding="utf-8") as handle:
        return json.load(handle)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify_assets(root):
    try:
        manifest = read_json(local_path(root, "assets/manifest.json"))
        entries = manifest["assets"]
        ids = [entry["id"] for entry in entries]
        if set(ids) != REQUIRED_ASSETS or len(ids) != len(REQUIRED_ASSETS):
            raise ReferenceError("Blocked — incomplete or duplicate character registry")
        if manifest.get("master_asset_id") != MASTER_ID:
            raise ReferenceError("Blocked — approved master designation changed")
        for entry in entries:
            path = local_path(root, entry["path"])
            is_master = entry["id"] == MASTER_ID
            if not path.is_file():
                reason = "missing approved reference" if is_master else "missing supporting reference"
                raise ReferenceError("Blocked — " + reason + ": " + entry["path"])
            if is_master and (entry["role"] != "master" or entry["sha256"] != MASTER_SHA256):
                raise ReferenceError("Blocked — approved master hash or role changed")
            if digest(path) != entry["sha256"] or path.stat().st_size != entry["bytes"]:
                raise ReferenceError("Blocked — reference integrity mismatch: " + entry["path"])
        return manifest
    except ReferenceError:
        raise
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise ReferenceError("Blocked — reference registry unavailable or invalid: " + str(error))


def validate_sales_handoff(record, today=None):
    """Validate a future sanitized file contract; never fetch or write Sales data."""
    if not isinstance(record, dict):
        return ["Sales handoff must be a local object."]
    allowed = {"property_id", "listing_stage", "source_reference", "last_verified_at",
               "publication_consent", "media_use_approved", "instant_booking"}
    issues = []
    if set(record) - allowed:
        issues.append("Sales handoff has unsupported fields; exclude private contact data.")
    for key in ("property_id", "source_reference"):
        if not isinstance(record.get(key), str) or not record[key].strip():
            issues.append("Sales handoff missing " + key + ".")
    stage = record.get("listing_stage")
    if not isinstance(stage, str) or stage not in {"Discovery", "Ownership", "Bookable"}:
        issues.append("Sales listing stage must be Discovery, Ownership or Bookable.")
    if record.get("publication_consent") is not True or record.get("media_use_approved") is not True:
        issues.append("Sales facts need explicit publication consent and media permission.")
    if record.get("instant_booking") is not False:
        issues.append("Instant booking claims are unsupported by this draft contract.")
    try:
        verified = date.fromisoformat(record["last_verified_at"])
        age = ((today or datetime.now(NEPAL_TIME).date()) - verified).days
        if not 0 <= age <= 90:
            issues.append("Sales evidence is future-dated or older than the provisional 90-day limit.")
    except (KeyError, TypeError, ValueError):
        issues.append("Sales handoff needs a valid last_verified_at date (YYYY-MM-DD).")
    return issues


def validate_brief(root, brief):
    if not isinstance(brief, dict):
        raise ValueError("Brief must be a JSON object.")
    for name in ("campaign_id", "campaign", "objective", "audience", "platform", "language"):
        if not isinstance(brief.get(name), str) or not brief[name].strip():
            raise ValueError("Brief needs a nonempty " + name + ".")
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,79}", brief["campaign_id"]):
        raise ValueError("campaign_id must use lowercase letters, numbers and hyphens.")
    if brief.get("publication_authorized") is not False:
        raise ValueError("This helper requires publication_authorized=false and cannot publish.")
    duration = brief.get("duration_seconds")
    if type(duration) is not int or duration <= 0:
        raise ValueError("duration_seconds must be a positive integer.")
    sources = brief.get("sources")
    if not isinstance(sources, dict) or set(sources) != SOURCE_NAMES:
        raise ValueError("sources must specify video-script.md, storyboard.md and posts.md.")
    for value in sources.values():
        path = local_path(root, value)
        if not path.is_file() or not path.read_text(encoding="utf-8").strip():
            raise ValueError("Draft source is missing or empty: " + value)
    assets = brief.get("asset_ids")
    if (not isinstance(assets, list) or not all(isinstance(value, str) for value in assets)
            or MASTER_ID not in assets or not set(assets).issubset(REQUIRED_ASSETS)):
        raise ValueError("asset_ids must include the approved master and only registered references.")
    contexts = brief.get("context_sources")
    if not isinstance(contexts, list) or not contexts:
        raise ValueError("context_sources must list the local source documents.")
    for value in contexts:
        if not local_path(root, value).is_file():
            raise ValueError("Context document is missing: " + value)
    facts = brief.get("factual_claims")
    if not isinstance(facts, list):
        raise ValueError("factual_claims must be a list; use [] only when no factual claims are made.")
    issues = []
    for index, fact in enumerate(facts, 1):
        if (not isinstance(fact, dict) or not isinstance(fact.get("claim"), str)
                or not fact["claim"].strip() or not isinstance(fact.get("source"), str)
                or not fact["source"].strip() or fact.get("verified") is not True):
            issues.append("Claim {} needs a claim, source and completed verification.".format(index))
    if brief.get("sales_handoff") is not None:
        issues.extend(validate_sales_handoff(brief["sales_handoff"]))
    return issues


def capabilities():
    local_ffmpeg = next((str(path) for path in sorted((ROOT / "agent/tools/python/imageio_ffmpeg/binaries").glob("ffmpeg-*"))
                         if path.is_file() and shutil.which(str(path))), None)
    renderer_available = bool(shutil.which("swiftc") and (shutil.which("ffmpeg") or local_ffmpeg)
                              and (ROOT / "agent/render_travel.py").is_file())
    return {
        "drafting": "assistant/manual; helper snapshots supplied text",
        "asset_hash_checks": "available",
        "review_snapshots": "available",
        "image_generation": "unconfigured; no image input sent by this helper",
        "video_rendering": ("available separately via agent/render_travel.py; free local motion montage"
                            if renderer_available else "unconfigured; no video produced"),
        "character_animation": ("available separately via agent/render_characters.py; 2D reference-image puppets with articulated limbs; Python with Pillow required"
                                if renderer_available and (ROOT / "agent/render_characters.py").is_file()
                                else "unconfigured"),
        "voice_generation": "unconfigured",
        "publishing": "disabled",
        "sales_connection": "disabled; validation-only file stub",
        "executables_on_path": {name: shutil.which(name) for name in ("ffmpeg", "blender")},
        "project_ffmpeg": local_ffmpeg,
    }


def save_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def prepare(root, brief_name):
    brief_path = local_path(root, brief_name)
    brief = read_json(brief_path)
    issues = validate_brief(root, brief)
    manifest = None
    status = "Needs facts" if issues else "Ready for user review"
    try:
        manifest = verify_assets(root)
    except ReferenceError as error:
        issues.append(str(error))
        status = "Blocked"

    reviews = local_path(root, "drafts/reviews")
    reviews.mkdir(parents=True, exist_ok=True)
    revision = 1
    while True:
        folder = reviews / "{}_v{:03d}".format(brief["campaign_id"], revision)
        try:
            folder.mkdir()
            break
        except FileExistsError:
            revision += 1

    now = datetime.now(NEPAL_TIME).isoformat(timespec="seconds")
    inputs = [{"path": brief_name, "sha256": digest(brief_path)}]
    save_json(folder / "brief.json", brief)
    for destination, source in sorted(brief["sources"].items()):
        path = local_path(root, source)
        shutil.copyfile(path, folder / destination)
        inputs.append({"path": source, "sha256": digest(path)})
    for source in brief["context_sources"]:
        inputs.append({"path": source, "sha256": digest(local_path(root, source))})
    save_json(folder / "assets-manifest.json", {"verified": manifest is not None, "manifest": manifest})
    result = {
        "campaign_id": brief["campaign_id"], "revision": revision, "timestamp_nst": now,
        "status": status, "scope": "written review package",
        "inputs": inputs, "issues": issues, "capabilities": capabilities(),
        "publication_authorized": False, "approval_record": None, "publication_record": None,
        "reference_image_attachment_evidence": None, "generated_media": [],
        "human_review_pending": ["factual accuracy including undeclared claims", "Nepali dialogue and typography",
                                 "script/format/voice choices", "character consistency after production",
                                 "Nepti master designation", "publication rights"],
    }
    save_json(folder / "review.json", result)
    checks = "\n".join("- " + issue for issue in issues) or "- Local input and asset checks passed."
    qa = """# Review checks

Status: **{status}** (written package only)  
Prepared: {now}

{checks}

## Limits of these checks

- Original image hashes: {asset_state}. Hashes check file integrity, not visual fidelity of future renders.
- Claim/source fields are checked for presence. Sources are not independently verified by this helper, and undeclared claims cannot be detected automatically.
- Human Nepali-language, typography and visual review remain pending.
- No image was generated or passed to a generation tool. Reference attachment evidence is absent.
- No voice or video was rendered. Tools detected on PATH are not configured adapters.
- No approval, publication, message, account connection or Sales write occurred.

Review the snapshotted script, storyboard and posts. Image paths inside those files are relative to the Video Development root; the verified source image locations and hashes are in assets-manifest.json. Keep feedback alongside this bundle and prepare a new version after changes.
""".format(status=status, now=now, checks=checks, asset_state="passed" if manifest else "blocked")
    (folder / "qa.md").write_text(qa, encoding="utf-8")
    events = [
        {"timestamp_nst": now, "actor": "local-review-helper", "operation": "read supplied brief",
         "state": "Proposed", "campaign_id": brief["campaign_id"]},
        {"timestamp_nst": now, "actor": "local-review-helper", "operation": "snapshot supplied written drafts",
         "state": "Drafting", "inputs": inputs},
        {"timestamp_nst": now, "actor": "local-review-helper", "operation": "check inputs and reference hashes",
         "state": "Internal QA", "issues": issues},
        {"timestamp_nst": now, "actor": "local-review-helper", "operation": "save review package",
         "state": status, "revision": revision, "approval_reference": None},
    ]
    (folder / "audit.jsonl").write_text("".join(json.dumps(event, ensure_ascii=False) + "\n" for event in events), encoding="utf-8")
    return folder, result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("brief", nargs="?", help="JSON brief path relative to Video Development")
    parser.add_argument("--check-assets", action="store_true", help="verify all original reference hashes")
    args = parser.parse_args()
    try:
        if args.check_assets:
            manifest = verify_assets(ROOT)
            print("Verified {} original character references; approved master matches.".format(len(manifest["assets"])))
            print(json.dumps(capabilities(), ensure_ascii=False, indent=2))
        if args.brief:
            folder, result = prepare(ROOT, args.brief)
            print(str(folder))
            print(result["status"] + " — written package; no video rendered or published.")
            return 0 if result["status"] == "Ready for user review" else 2
        if not args.check_assets:
            parser.error("provide a brief or --check-assets")
        return 0
    except (OSError, ValueError) as error:
        print(str(error), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
