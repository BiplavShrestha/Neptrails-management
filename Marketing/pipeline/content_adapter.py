"""Prepare Content requests and index existing NepTrails photo/video outputs.

This adapter is deliberately read-only with respect to Content projects.  The
request preparer writes only below its caller-supplied ``output_dir``; output
indexing reads existing manifests and hashes the media files it finds.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any


SCHEMA_VERSION = 1
DEFAULT_ASSET_IDS = ["nepte-master-v1", "nepte-nepti-sample", "nepti-sample"]
VIDEO_CONTEXT = [
    "references/CODEX_HANDOVER.md",
    "references/NepTrails-Marketing-Visual-Continuity.md",
]
_SLUG = re.compile(r"[a-z0-9][a-z0-9-]{0,95}\Z")
_VERSION = re.compile(r"(?:_|-)v(\d{3,})\Z")


def _read_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as stream:
        value = json.load(stream)
    if not isinstance(value, dict):
        raise ValueError(f"Expected a JSON object at {path}")
    return value


def _write_json(path: Path, value: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _version(path: Path) -> str:
    return path.name


def _safe_slug(value: str) -> str:
    stem = re.sub(r"[^a-z0-9]+", "-", value.lower()).strip("-")
    if not stem:
        stem = "content-" + hashlib.sha256(value.encode("utf-8")).hexdigest()[:10]
    return stem[:96].rstrip("-") or "content-request"


def _project_paths(project_root: Path) -> tuple[Path, Path, Path]:
    """Return (repo root, Photo Development, Video Development)."""
    root = Path(project_root).expanduser().resolve()
    if (root / "Content" / "Photo Development").is_dir():
        content = root / "Content"
    elif (root / "Photo Development").is_dir() and (root / "Video Development").is_dir():
        content = root
        root = root.parent
    else:
        raise FileNotFoundError(f"Content projects not found under {project_root}")
    return root, content / "Photo Development", content / "Video Development"


def _discover(paths: list[Path]) -> tuple[list[Path], list[Path], list[dict[str, str]]]:
    photo_runs: set[Path] = set()
    video_manifests: set[Path] = set()
    pending: list[dict[str, str]] = []

    def classify(candidate: Path) -> None:
        try:
            candidate = candidate.resolve()
        except OSError:
            return
        if candidate.name == "run.json" and candidate.is_file():
            photo_runs.add(candidate)
        elif candidate.name == "render-manifest.json" and candidate.is_file():
            video_manifests.add(candidate)

    for raw in paths:
        path = Path(raw).expanduser()
        if not path.exists():
            pending.append({"path": str(path), "reason": "input_path_not_found"})
            continue
        if path.is_file():
            classify(path)
            if path.suffix.lower() in {".mp4", ".mov", ".m4v"}:
                classify(path.parent / "render-manifest.json")
            for ancestor in path.parents:
                classify(ancestor / "run.json")
                classify(ancestor / "render-manifest.json")
            continue

        classify(path / "run.json")
        classify(path / "render-manifest.json")
        for ancestor in path.parents:
            classify(ancestor / "run.json")
            classify(ancestor / "render-manifest.json")
        if path.is_dir() and not (path / "run.json").is_file() and not (path / "render-manifest.json").is_file():
            for candidate in path.rglob("run.json"):
                classify(candidate)
            for candidate in path.rglob("render-manifest.json"):
                classify(candidate)

    if not photo_runs and not video_manifests and not pending:
        pending.append({"path": ", ".join(str(Path(p)) for p in paths),
                        "reason": "no_recognized_content_manifest"})
    return sorted(photo_runs), sorted(video_manifests), pending


def _reference_records(references: Any, bases: list[Path]) -> list[dict[str, Any]]:
    result = []
    if not isinstance(references, list):
        return result
    for reference in references:
        if not isinstance(reference, dict):
            continue
        record = dict(reference)
        raw_path = reference.get("path")
        candidate: Path | None = None
        if isinstance(raw_path, str) and raw_path:
            source = Path(raw_path).expanduser()
            candidates = [source] if source.is_absolute() else [base / source for base in bases]
            candidate = next((item.resolve() for item in candidates if item.is_file()), None)
        if candidate is not None:
            actual = _sha256(candidate)
            record["resolved_path"] = str(candidate)
            record["actual_sha256"] = actual
            expected = reference.get("sha256")
            record["sha256_matches"] = actual == expected if isinstance(expected, str) else None
        else:
            record["resolved_path"] = None
            record["actual_sha256"] = None
            record["sha256_matches"] = None
        result.append(record)
    return result


def _photo_caption(run_dir: Path, theme_id: str) -> tuple[str | None, dict[str, Any] | None]:
    brief_path = run_dir / "brief.json"
    if not brief_path.is_file():
        return None, None
    try:
        brief = _read_json(brief_path)
    except (OSError, ValueError, json.JSONDecodeError):
        return None, None
    copy_map = brief.get("copy_by_theme", {})
    copy = copy_map.get(theme_id) if isinstance(copy_map, dict) else None
    if not isinstance(copy, dict):
        return None, None
    lines = []
    if isinstance(copy.get("headline"), str) and copy["headline"].strip():
        lines.append(copy["headline"].strip())
    if isinstance(copy.get("caption"), str) and copy["caption"].strip():
        lines.append(copy["caption"].strip())
    labels = copy.get("labels", [])
    if isinstance(labels, list):
        lines.extend(item.strip() for item in labels if isinstance(item, str) and item.strip())
    details = {
        "type": "on_image_copy",
        "headline": copy.get("headline"),
        "caption": copy.get("caption"),
        "labels": labels if isinstance(labels, list) else [],
        "source_path": str(brief_path.resolve()),
    }
    return "\n".join(lines) or None, details


def _photo_assets(run_path: Path, campaign_id: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    run_path = run_path.resolve()
    run_dir = run_path.parent if run_path.name == "run.json" else run_path
    try:
        run = _read_json(run_dir / "run.json")
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        return [], [{"path": str(run_dir), "media_type": "photo", "reason": "invalid_run_manifest", "detail": str(exc)}]
    jobs = run.get("jobs")
    if not isinstance(jobs, list):
        return [], [{"path": str(run_dir / "run.json"), "media_type": "photo", "reason": "missing_jobs"}]

    assets: list[dict[str, Any]] = []
    pending: list[dict[str, Any]] = []
    for job in jobs:
        if not isinstance(job, dict) or not isinstance(job.get("id"), str):
            pending.append({"path": str(run_dir / "run.json"), "media_type": "photo", "reason": "invalid_job_entry"})
            continue
        theme_id = job["id"]
        version = _version(run_dir)
        asset_id = f"{campaign_id}--photo--{theme_id}--{version}"
        render_dir = run_dir / theme_id / "render"
        metadata_path = render_dir / "render.json"
        missing = [name for name in ("photo.png", "photo.jpg", "render.json") if not (render_dir / name).is_file()]
        metadata: dict[str, Any] = {}
        if metadata_path.is_file():
            try:
                metadata = _read_json(metadata_path)
            except (OSError, ValueError, json.JSONDecodeError) as exc:
                pending.append({"asset_id": asset_id, "version": version, "theme_id": theme_id,
                                "media_type": "photo", "reason": "invalid_render_metadata", "detail": str(exc)})
                metadata = {}

        files = []
        integrity_mismatches = []
        export_hashes = metadata.get("exports", {}) if isinstance(metadata.get("exports"), dict) else {}
        for filename, fmt in (("photo.png", "png"), ("photo.jpg", "jpg")):
            path = render_dir / filename
            if not path.is_file():
                continue
            actual = _sha256(path)
            expected = export_hashes.get(filename)
            matches = actual == expected if isinstance(expected, str) else None
            files.append({
                "format": fmt,
                "path": str(path.resolve()),
                "sha256": actual,
                "manifest_sha256": expected,
                "sha256_matches_manifest": matches,
            })
            if matches is False:
                integrity_mismatches.append(filename)

        if missing:
            pending.append({"asset_id": asset_id, "version": version, "theme_id": theme_id,
                            "media_type": "photo", "reason": "incomplete_theme", "missing": missing,
                            "available_formats": [item["format"] for item in files]})
        if integrity_mismatches:
            pending.append({"asset_id": asset_id, "version": version, "theme_id": theme_id,
                            "media_type": "photo", "reason": "export_hash_mismatch",
                            "files": integrity_mismatches})
        if not files:
            continue

        preferred = next((item for item in files if item["format"] == "png"), files[0])
        dimensions = metadata.get("dimensions") if isinstance(metadata.get("dimensions"), list) else None
        caption, caption_details = _photo_caption(run_dir, theme_id)
        references = metadata.get("references", job.get("references", []))
        review_note = metadata.get("review")
        assets.append({
            "asset_id": asset_id,
            "version": version,
            "path": preferred["path"],
            "sha256": preferred["sha256"],
            "media_type": "photo",
            "dimensions": dimensions,
            "caption": caption,
            "caption_details": caption_details,
            "files": files,
            "theme": {"id": theme_id, "code": job.get("code"), "name": job.get("name")},
            "source_references": _reference_records(references, [run_dir, *run_dir.parents]),
            "review": {
                "reported_note": review_note,
                "generator": metadata.get("generator"),
                "metadata_path": str(metadata_path.resolve()) if metadata_path.is_file() else None,
                "structured_status": None,
            },
        })
    return assets, pending


def _video_root(manifest_path: Path) -> Path:
    for parent in manifest_path.resolve().parents:
        if (parent / "assets" / "manifest.json").is_file() and (parent / "agent").is_dir():
            return parent
    # Standard Content/Video Development/outputs/<version>/render-manifest.json layout.
    return manifest_path.resolve().parent.parent.parent


def _caption_from_video(root: Path, manifest: dict[str, Any]) -> tuple[str | None, dict[str, Any]]:
    result: dict[str, Any] = {"type": "social_post", "path": None, "sha256": None,
                              "source_path": None, "source_sha256": None, "subtitle_files": []}
    review_ref = manifest.get("written_review")
    review_dir = (root / review_ref).resolve() if isinstance(review_ref, str) else None
    if review_dir is not None:
        posts = review_dir / "posts.md"
        if posts.is_file():
            full_text = posts.read_text(encoding="utf-8").strip()
            # Review notes are clearly marked in this existing caption file; keep
            # the caption itself separate while preserving the full-file hash.
            marker = "\n\nLocal draft caption for review."
            caption = full_text.split(marker, 1)[0].strip() if marker in full_text else full_text
            result.update({"path": str(posts.resolve()), "sha256": _sha256(posts), "text": caption})
            review_json = review_dir / "review.json"
            if review_json.is_file():
                try:
                    review_record = _read_json(review_json)
                    inputs = review_record.get("inputs", [])
                    source_path = None
                    brief_path = review_dir / "brief.json"
                    if brief_path.is_file():
                        source_map = _read_json(brief_path).get("sources", {})
                        if isinstance(source_map, dict):
                            source_path = source_map.get("posts.md")
                    for item in inputs:
                        if isinstance(item, dict) and isinstance(item.get("path"), str) and (
                            item["path"] == source_path or item["path"].endswith("posts.md")
                        ):
                            result["source_path"] = item["path"]
                            result["source_sha256"] = item.get("sha256")
                            break
                except (OSError, ValueError, json.JSONDecodeError):
                    pass
        script = review_dir / "video-script.md"
        if script.is_file():
            result["on_screen_script_path"] = str(script.resolve())
            result["on_screen_script_sha256"] = _sha256(script)
    video_path = manifest.get("video", {}).get("path") if isinstance(manifest.get("video"), dict) else None
    video_dir = (root / video_path).parent if isinstance(video_path, str) and not Path(video_path).is_absolute() else None
    if video_dir is not None and video_dir.is_dir():
        result["subtitle_files"] = [
            str(path.resolve()) for path in sorted(video_dir.iterdir())
            if path.is_file() and path.suffix.lower() in {".srt", ".vtt", ".ass", ".ssa"}
        ]
    return result.get("text"), result


def _video_assets(manifest_path: Path, campaign_id: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    manifest_path = manifest_path.resolve()
    try:
        manifest = _read_json(manifest_path)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        return [], [{"path": str(manifest_path), "media_type": "video", "reason": "invalid_render_manifest", "detail": str(exc)}]
    root = _video_root(manifest_path)
    version = _version(manifest_path.parent)
    asset_id = f"{campaign_id}--video--{version}"
    video_info = manifest.get("video") if isinstance(manifest.get("video"), dict) else {}
    raw_path = video_info.get("path")
    path: Path | None = None
    if isinstance(raw_path, str) and raw_path:
        candidate = Path(raw_path).expanduser()
        candidates = [candidate] if candidate.is_absolute() else [root / candidate, manifest_path.parent / candidate]
        path = next((item.resolve() for item in candidates if item.is_file()), None)
    if path is None:
        return [], [{"asset_id": asset_id, "version": version, "manifest_path": str(manifest_path),
                     "media_type": "video", "reason": "missing_video_output", "recorded_path": raw_path}]

    actual = _sha256(path)
    expected = video_info.get("sha256")
    matches = actual == expected if isinstance(expected, str) else None
    pending = []
    if matches is False:
        pending.append({"asset_id": asset_id, "version": version, "media_type": "video",
                        "reason": "output_hash_mismatch", "path": str(path),
                        "manifest_sha256": expected, "actual_sha256": actual})
    caption, caption_details = _caption_from_video(root, manifest)
    dimensions = None
    if type(video_info.get("width")) is int and type(video_info.get("height")) is int:
        dimensions = [video_info["width"], video_info["height"]]
    source_refs = manifest.get("source_assets", [])
    rig = manifest.get("rig")
    if isinstance(rig, dict):
        rig_sources = []
        for rig_item in rig.get("rigs", []):
            if isinstance(rig_item, dict):
                rig_sources.append({
                    "name": rig_item.get("source_asset_id"),
                    "role": "character rig source mapping",
                    "character": rig_item.get("name"),
                    "asset_id": rig_item.get("source_asset_id"),
                    "path": rig_item.get("source_path"),
                    "sha256": rig_item.get("source_sha256"),
                })
        source_refs = [*source_refs, *rig_sources]
    assets = [{
        "asset_id": asset_id,
        "version": version,
        "path": str(path),
        "sha256": actual,
        "media_type": "video",
        "dimensions": dimensions,
        "caption": caption,
        "caption_details": caption_details,
        "duration_seconds": video_info.get("duration_seconds"),
        "fps": video_info.get("fps"),
        "format": {"codec": video_info.get("video_codec"), "audio_tracks": video_info.get("audio_tracks")},
        "source_references": _reference_records(source_refs, [root]),
        "review": {
            "status": manifest.get("status"),
            "publication_authorized": manifest.get("publication_authorized"),
            "visual_review": manifest.get("visual_review"),
            "written_review_path": str((root / manifest["written_review"]).resolve())
            if isinstance(manifest.get("written_review"), str) else None,
            "metadata_path": str(manifest_path),
            "manifest_sha256": expected,
            "sha256_matches_manifest": matches,
        },
    }]
    return assets, pending


def index_outputs(paths: list[Path], campaign_id: str) -> dict[str, Any]:
    """Index Content manifests, preserving incomplete work in ``pending``.

    ``paths`` may contain photo run directories/``run.json`` paths, video
    version directories/``render-manifest.json`` paths, or parent output
    directories containing either. Each photo theme is one asset with PNG/JPEG
    variants; the PNG is its primary ``path`` when available.
    """
    if not isinstance(campaign_id, str) or not campaign_id.strip():
        raise ValueError("campaign_id must be nonempty text")
    if not isinstance(paths, list):
        raise TypeError("paths must be a list of pathlib.Path values")
    photo_runs, video_manifests, pending = _discover(paths)
    assets: list[dict[str, Any]] = []
    for run_path in photo_runs:
        current, waiting = _photo_assets(run_path, campaign_id.strip())
        assets.extend(current)
        pending.extend(waiting)
    for manifest_path in video_manifests:
        current, waiting = _video_assets(manifest_path, campaign_id.strip())
        assets.extend(current)
        pending.extend(waiting)
    assets.sort(key=lambda item: (item["version"], item["asset_id"]))
    pending.sort(key=lambda item: (item.get("version", ""), item.get("asset_id", ""), item.get("path", "")))
    return {"campaign_id": campaign_id.strip(), "assets": assets, "pending": pending}


def _new_request_dir(output_dir: Path, campaign_id: str) -> Path:
    output_dir = Path(output_dir).expanduser().resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    for number in range(1, 10000):
        candidate = output_dir / f"{campaign_id}_v{number:03d}"
        try:
            candidate.mkdir()
            return candidate
        except FileExistsError:
            continue
    raise FileExistsError("no free request version remains")


def _text_value(value: Any) -> str | None:
    return value.strip() if isinstance(value, str) and value.strip() else None


def _normalize_outputs(value: Any) -> list[str]:
    if value is None:
        return ["photo", "video"]
    values = [value] if isinstance(value, str) else value
    if not isinstance(values, list) or not values:
        raise ValueError("outputs must be a nonempty list containing photo and/or video")
    aliases = {"photo": "photo", "photos": "photo", "photo_batch": "photo",
               "video": "video", "videos": "video", "video_batch": "video"}
    result = []
    for item in values:
        if not isinstance(item, str) or item.strip().lower() not in aliases:
            raise ValueError(f"unsupported output type: {item!r}")
        normalized = aliases[item.strip().lower()]
        if normalized not in result:
            result.append(normalized)
    return result


def _claim_records(brief: dict[str, Any]) -> tuple[list[dict[str, Any]], list[str], list[dict[str, str]]]:
    claims = brief.get("claims", [])
    if not isinstance(claims, list):
        raise ValueError("claims must be an array")
    normalized: list[dict[str, Any]] = []
    verified_facts: list[str] = []
    sources: list[dict[str, str]] = []
    for item in claims:
        if isinstance(item, str):
            normalized.append({"claim": item, "verified": False, "source": None})
            continue
        if not isinstance(item, dict):
            raise ValueError("each claim must be text or an object")
        claim = _text_value(item.get("claim"))
        if not claim:
            raise ValueError("claim objects need nonempty claim text")
        record = dict(item)
        record["claim"] = claim
        normalized.append(record)
        source = _text_value(item.get("source"))
        if item.get("verified") is True and source:
            verified_facts.append(claim)
        if source:
            sources.append({"role": "campaign claim source", "url": source})
    for item in brief.get("sources", []) if isinstance(brief.get("sources", []), list) else []:
        if isinstance(item, dict) and isinstance(item.get("url"), str):
            sources.append(dict(item))
        elif isinstance(item, str):
            sources.append({"role": "campaign source", "url": item})
    # Preserve order while avoiding duplicate citations.
    unique = []
    seen = set()
    for source in sources:
        key = json.dumps(source, ensure_ascii=False, sort_keys=True)
        if key not in seen:
            seen.add(key)
            unique.append(source)
    return normalized, verified_facts, unique


def _render_prompt(request: dict[str, Any], original_prompt: str | None) -> str:
    lines = [
        "Create the requested NepTrails content. Preserve the topic and supplied title verbatim.",
        f"Topic: {request['topic']}",
        f"Title: {request['title']}",
    ]
    for key, label in (("area", "Area"), ("focus", "Focus"), ("objective", "Objective"),
                       ("audience", "Audience"), ("key_message", "Key message"),
                       ("call_to_action", "Call to action"), ("language", "Language"),
                       ("platform", "Platform"), ("format", "Format")):
        value = request.get(key)
        if value not in (None, "", [], {}):
            lines.append(f"{label}: {value}")
    if original_prompt:
        lines.extend(["Original user/Marketing prompt:", original_prompt])
    lines.append("Use only verified supplied claims as factual assertions; identify missing verification.")
    return "\n".join(lines)


def _supports_photo_pipeline(python: str) -> bool:
    """Check the interpreter requirements used by Photo Development."""
    check = (
        "import sys, PIL; major=int(PIL.__version__.split('.')[0]); "
        "raise SystemExit(0 if sys.version_info >= (3, 11) and 10 <= major < 14 else 1)"
    )
    try:
        result = subprocess.run([python, "-c", check], stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, timeout=5, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return False
    return result.returncode == 0


def _photo_python() -> tuple[str, str]:
    """Choose a usable photo runtime or provide an explicit setup instruction."""
    override = os.environ.get("NEPTRAILS_PHOTO_PYTHON")
    candidates = [override] if override else [sys.executable]
    if not override:
        names = ("python3.14", "python3.13", "python3.12", "python3.11")
        candidates.extend(shutil.which(name) for name in names)
        for directory in (Path("/opt/anaconda3/bin"), Path("/opt/homebrew/bin"),
                          Path("/usr/local/bin")):
            candidates.extend(str(directory / name) for name in names if (directory / name).is_file())
    seen: set[str] = set()
    for candidate in candidates:
        if not candidate or candidate in seen:
            continue
        seen.add(candidate)
        if _supports_photo_pipeline(candidate):
            return candidate, "Verified Python 3.11+ with Pillow >=10,<14 for Photo Development."
    if override:
        raise ValueError("NEPTRAILS_PHOTO_PYTHON must name Python 3.11+ with Pillow >=10,<14 installed")
    return ("python3.11", "Photo Development requires Python 3.11+ with Pillow >=10,<14. "
            "The fallback python3.11 command was not verified here; set NEPTRAILS_PHOTO_PYTHON "
            "to a compatible executable and rerun prepare-content if needed.")


def prepare_request(brief: dict, project_root: Path, output_dir: Path) -> dict[str, Any]:
    """Create a versioned Content request and compatible photo/video inputs.

    This function does not render images or video and never writes to a Content
    project. Its only writes are the request files below ``output_dir``.
    """
    if not isinstance(brief, dict):
        raise TypeError("brief must be an object")
    topic = _text_value(brief.get("topic")) or _text_value(brief.get("title"))
    if not topic:
        raise ValueError("brief needs topic or title")
    title = _text_value(brief.get("title")) or topic
    campaign_id = _text_value(brief.get("campaign_id")) or _safe_slug(title or topic)
    if not _SLUG.fullmatch(campaign_id):
        campaign_id = _safe_slug(campaign_id)
    repo, photo_root, video_root = _project_paths(project_root)
    outputs = _normalize_outputs(brief.get("outputs"))
    claims, verified_facts, sources = _claim_records(brief)
    asset_manifest = _read_json(video_root / "assets" / "manifest.json")
    asset_entries = {item.get("id"): item for item in asset_manifest.get("assets", []) if isinstance(item, dict)}
    missing_assets = set(DEFAULT_ASSET_IDS) - asset_entries.keys()
    if missing_assets:
        raise ValueError(f"shared character asset registry is missing: {', '.join(sorted(missing_assets))}")
    character_assets = [
        {key: asset_entries[asset_id].get(key) for key in ("id", "path", "sha256", "role", "approval", "publication_rights")}
        for asset_id in DEFAULT_ASSET_IDS
    ]
    language = _text_value(brief.get("language")) or "ne"
    assumptions = []
    if not _text_value(brief.get("language")):
        assumptions.append("Language defaulted to Nepali (ne), following the Content workflow.")
    if not _text_value(brief.get("audience")):
        assumptions.append("Audience was not supplied; Content should choose a suitable default or ask the Director.")
    if not _text_value(brief.get("objective")):
        assumptions.append("Objective was not supplied; retain the requested topic and focus without inventing a campaign goal.")

    common: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "campaign_id": campaign_id,
        "source": _text_value(brief.get("source")) or "direct_user",
        "topic": topic,
        "title": title,
        "area": _text_value(brief.get("area")),
        "focus": _text_value(brief.get("focus")),
        "objective": _text_value(brief.get("objective")),
        "audience": _text_value(brief.get("audience")),
        "key_message": _text_value(brief.get("key_message")),
        "call_to_action": _text_value(brief.get("call_to_action")),
        "channel": _text_value(brief.get("channel")) or _text_value(brief.get("platform")),
        "platform": _text_value(brief.get("platform")) or _text_value(brief.get("channel")),
        "language": language,
        "format": brief.get("format"),
        "outputs": outputs,
        "success_metric": _text_value(brief.get("success_metric")),
        "claims": claims,
        "sources": sources,
        "requested_publication_action": brief.get("publication_action"),
        "publication_authorized": False,
        "character_asset_ids": list(DEFAULT_ASSET_IDS),
        "character_assets": character_assets,
        "assumptions": assumptions,
    }
    original_prompt = _text_value(brief.get("prompt"))
    internal_prompt = _render_prompt(common, original_prompt)
    request_dir = _new_request_dir(Path(output_dir), campaign_id)
    request_json = request_dir / "content-request.json"
    request_md = request_dir / "content-request.md"

    photo_brief_path = None
    photo_command = None
    photo_runtime_note = None
    if "photo" in outputs:
        catalog_path = photo_root / "themes" / "catalog.json"
        catalog = _read_json(catalog_path)
        themes = catalog.get("themes")
        if not isinstance(themes, list) or not themes:
            raise ValueError(f"Theme catalog has no themes: {catalog_path}")
        theme_ids = [theme.get("id") for theme in themes if isinstance(theme, dict)]
        if len(theme_ids) != len(themes) or any(not isinstance(value, str) or not _SLUG.fullmatch(value) for value in theme_ids):
            raise ValueError("Photo catalog contains an invalid theme ID")
        if len(set(theme_ids)) != len(theme_ids):
            raise ValueError("Photo catalog contains duplicate theme IDs")
        supplied_copy = brief.get("copy_by_theme", {})
        if not isinstance(supplied_copy, dict):
            raise ValueError("copy_by_theme must be an object")
        unknown = supplied_copy.keys() - set(theme_ids)
        if unknown:
            raise ValueError(f"copy_by_theme has unknown theme IDs: {', '.join(sorted(unknown))}")
        copy_by_theme = {theme_id: supplied_copy.get(theme_id, {}) for theme_id in theme_ids}
        brand_manifest_path = photo_root / "assets" / "brand" / "manifest.json"
        brand_manifest = _read_json(brand_manifest_path)
        brand_asset = _text_value(brief.get("brand_asset")) or brand_manifest.get("default", "icon")
        if not isinstance(brand_manifest.get("assets"), dict) or brand_asset not in brand_manifest["assets"]:
            raise ValueError(f"unknown brand asset: {brand_asset}")
        photo_internal = {
            "slug": _safe_slug(campaign_id),
            "topic": topic,
            "title": title,
            "area": common["area"],
            "focus": common["focus"],
            "prompt": internal_prompt,
            "facts": verified_facts,
            "sources": sources,
            "copy_by_theme": copy_by_theme,
            "brand_asset": brand_asset,
            "character_asset_ids": list(DEFAULT_ASSET_IDS),
            "character_assets": character_assets,
            "source": common["source"],
            "requested_outputs": outputs,
            "requested_publication_action": common["requested_publication_action"],
            "publication_authorized": False,
        }
        photo_brief_path = request_dir / "photo-brief.json"
        _write_json(photo_brief_path, photo_internal)
        photo_script = photo_root / "agent" / "photo_run.py"
        photo_output = photo_root / "outputs"
        photo_python, photo_runtime_note = _photo_python()
        command = [photo_python, str(photo_script), "start", str(photo_brief_path), "--output-dir", str(photo_output)]
        photo_command = shlex.join(command)

    video_request_path = None
    video_workflow = None
    if "video" in outputs:
        video_workflow_path = video_root / "agent" / "workflow.md"
        video_workflow = str(video_workflow_path.resolve())
        video_sources_dir = f"drafts/content-requests/{campaign_id}"
        factual_claims = []
        for claim in claims:
            factual_claims.append({
                "claim": claim["claim"],
                "source": claim.get("source") or "",
                "verified": claim.get("verified") is True,
            })
        video_request = {
            "campaign_id": campaign_id,
            "campaign": title,
            "objective": common["objective"] or "",
            "audience": common["audience"] or "Unspecified by requester; Content should confirm or mark as an assumption.",
            "platform": common["platform"] or "unspecified",
            "language": language,
            "duration_seconds": brief.get("duration_seconds", 15),
            "publication_authorized": False,
            "sources": {
                "video-script.md": f"{video_sources_dir}/video-script.md",
                "storyboard.md": f"{video_sources_dir}/storyboard.md",
                "posts.md": f"{video_sources_dir}/posts.md",
            },
            "context_sources": VIDEO_CONTEXT,
            "asset_ids": list(DEFAULT_ASSET_IDS),
            "character_assets": character_assets,
            "factual_claims": factual_claims,
            "sales_handoff": None,
            "topic": topic,
            "title": title,
            "area": common["area"],
            "focus": common["focus"],
            "key_message": common["key_message"],
            "call_to_action": common["call_to_action"],
            "format": common["format"],
            "success_metric": common["success_metric"],
            "prompt": internal_prompt,
            "workflow_reference": video_workflow,
            "requested_publication_action": common["requested_publication_action"],
            "request_state": "content_request; draft sources must be created before prepare_review.py",
            "constraints": [
                "Preserve original character references and recorded approval levels.",
                "Use free or open-source video tools under the Video Development workflow.",
                "Do not publish or perform the requested publication action in this preparation step.",
            ],
        }
        video_request_path = request_dir / "video-request.json"
        _write_json(video_request_path, video_request)

    _write_json(request_json, {
        **common,
        "prompt": internal_prompt,
        "request_dir": str(request_dir.resolve()),
        "photo_brief": str(photo_brief_path.resolve()) if photo_brief_path else None,
        "photo_command": photo_command,
        "photo_runtime_note": photo_runtime_note,
        "video_request": str(video_request_path.resolve()) if video_request_path else None,
        "video_workflow": video_workflow,
    })

    md_lines = [
        f"# Content request: {title}", "",
        f"- Campaign: `{campaign_id}`", f"- Source: {common['source']}",
        f"- Topic: {topic}", f"- Title: {title}",
        f"- Area: {common['area'] or 'not supplied'}", f"- Focus: {common['focus'] or 'not supplied'}",
        f"- Requested outputs: {', '.join(outputs)}", f"- Language: {language}",
        f"- Publication authorized: no", "",
        "## Brief", "",
        f"- Objective: {common['objective'] or 'not supplied'}",
        f"- Audience: {common['audience'] or 'not supplied'}",
        f"- Platform/channel: {common['platform'] or 'not supplied'}",
        f"- Key message: {common['key_message'] or 'not supplied'}",
        f"- Call to action: {common['call_to_action'] or 'not supplied'}",
        "", "## Character references", "",
    ]
    for asset in character_assets:
        md_lines.append(
            f"- `{asset['id']}` — {asset.get('role')}; approval: {asset.get('approval')}; "
            f"publication rights: {asset.get('publication_rights')}; path: `{asset.get('path')}`"
        )
    md_lines.extend(["", "## Content inputs", ""])
    if photo_brief_path:
        md_lines.extend([
            f"- Photo brief: `{photo_brief_path.name}`", "",
            "Run the existing photo workflow with:", "", "```sh", photo_command or "", "```", "",
            f"- Runtime: {photo_runtime_note}", "",
        ])
    if video_request_path:
        md_lines.extend([
            f"- Video request: `{video_request_path.name}`",
            f"- Video workflow: `{video_workflow}`",
            "- Content must create the requested script, storyboard, and post copy before the written-review helper can run.", "",
        ])
    if claims:
        md_lines.extend(["## Claims supplied", ""])
        for claim in claims:
            state = "verified" if claim.get("verified") is True and claim.get("source") else "verification not recorded"
            md_lines.append(f"- {claim['claim']} — {state}; source: {claim.get('source') or 'not supplied'}")
        md_lines.append("")
    if assumptions:
        md_lines.extend(["## Assumptions and open inputs", ""])
        md_lines.extend(f"- {item}" for item in assumptions)
        md_lines.append("")
    md_lines.extend(["## External action", "", "The requested publication action is recorded as scope only. This request-preparation step does not publish or authorize publication.", ""])
    request_md.write_text("\n".join(md_lines), encoding="utf-8")

    return {
        "campaign_id": campaign_id,
        "version": request_dir.name,
        "request_dir": str(request_dir.resolve()),
        "request_json": str(request_json.resolve()),
        "request_markdown": str(request_md.resolve()),
        "photo_brief": str(photo_brief_path.resolve()) if photo_brief_path else None,
        "photo_command": photo_command,
        "photo_runtime_note": photo_runtime_note,
        "video_request": str(video_request_path.resolve()) if video_request_path else None,
        "video_workflow": video_workflow,
        "publication_action_executed": False,
    }


__all__ = ["index_outputs", "prepare_request"]
