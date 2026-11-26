"""Create versioned releases and dispatch one authorized Buffer mutation per destination."""

from datetime import datetime, timezone
import os
from pathlib import Path
import re
import shutil
import tempfile

from buffer_publish import BufferError, make_payload, public_url, send_to_buffer, verify_hosted_media
from store import digest, fields, file_digest, objects, parse_time, text, timestamp, validated_id


def verify_media(target):
    path = Path(target["asset_path"])
    if not path.is_file() or file_digest(path) != target["asset_sha256"]:
        raise ValueError("media changed or is missing for " + target["asset_id"] + "; attach and review the new export")


def stage_media(source, output, checksum):
    if not output.exists():
        with tempfile.NamedTemporaryFile(dir=output.parent, delete=False) as temp:
            staged = Path(temp.name)
            try:
                with source.open("rb") as media:
                    shutil.copyfileobj(media, temp)
                temp.flush()
                os.fsync(temp.fileno())
                if file_digest(staged) != checksum:
                    raise ValueError("Content changed during staging; reattach the new export")
                try:
                    os.link(staged, output)
                except FileExistsError:
                    pass
            finally:
                staged.unlink(missing_ok=True)
    if output.is_symlink() or not output.is_file() or file_digest(output) != checksum:
        raise ValueError(f"existing media at {output} does not match its hash")


def export_media(campaign, output_dir, base_url):
    batch = campaign.current("batch")["data"]
    if not batch["assets"]:
        raise ValueError("the batch has no completed media")
    if "?" in base_url or "#" in base_url:
        raise ValueError("base URL cannot include a query or fragment")
    base_url = base_url.rstrip("/")
    public_url(f"{base_url}/asset", "base URL")
    output_dir = output_dir.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)
    exported = []
    for asset in batch["assets"]:
        source = Path(asset["path"])
        suffix = source.suffix.lower()
        checksum = asset["sha256"]
        if not re.fullmatch(r"\.[a-z0-9]{1,10}", suffix) or not re.fullmatch(r"[a-f0-9]{64}", checksum):
            raise ValueError("cannot stage media without a valid extension and SHA256")
        if file_digest(source) != checksum:
            raise ValueError("Content changed before staging; reattach the new export")
        name = checksum + suffix
        destination = output_dir / name
        stage_media(source, destination, checksum)
        exported.append({"asset_id": asset["asset_id"], "version": asset["version"], "sha256": checksum,
                         "local_path": str(destination), "media_url": f"{base_url}/{name}"})
    return {"batch_ref": campaign.current_ref("batch"), "output_dir": str(output_dir), "assets": exported}


def current_evaluation(campaign):
    evaluation = campaign.current("evaluation")["data"]
    if evaluation["batch_ref"] != campaign.current_ref("batch") or evaluation["brief_ref"] != campaign.current_ref("brief"):
        raise ValueError("review the current brief and Content batch before selecting a release")
    return evaluation


def release_template(campaign):
    evaluation = current_evaluation(campaign)
    by_id = {item["asset_id"]: item for item in campaign.current("batch")["data"]["assets"]}
    targets = []
    for group in evaluation["groups"]:
        winner = next((item for item in group["assets"] if item["state"] == "reviewed"), None)
        if winner is None:
            continue
        caption = by_id[winner["asset_id"]].get("caption")
        target = {
            "asset_id": winner["asset_id"], "channel_id": "", "platform": group["platform"],
            "post_format": group["post_format"], "caption": caption if isinstance(caption, str) else "",
            "action": "now", "media_url": "",
        }
        if slot := group.get("recommended_slot"):
            target.update(action="schedule", publish_at=slot["publish_at"])
        targets.append(target)
    return {"targets": targets}


def target_from_selection(item, reviews):
    fields(item, "target", ("asset_id", "channel_id", "platform", "post_format", "caption",
                            "action", "publish_at", "media_url", "metadata", "ai_assisted"))
    channel = text(item.get("channel_id"), "channel_id").strip()
    platform = text(item.get("platform"), "platform").strip().lower()
    asset_id = text(item.get("asset_id"), "asset_id")
    candidates = reviews.get((asset_id, platform), [])
    post_format = item.get("post_format")
    if post_format is not None:
        post_format = text(post_format, "post_format").strip().lower()
        candidates = [pair for pair in candidates if pair[0] == post_format]
    if len(candidates) != 1:
        raise ValueError(f"select one reviewed platform and post format for {asset_id}")
    post_format, asset = candidates[0]
    if asset["state"] != "reviewed":
        raise ValueError(f"resolve the review or revision for {asset_id} before release")
    action = item.get("action")
    if action not in ("now", "schedule"):
        raise ValueError("action requires now or schedule")
    target = {
        "asset_id": asset_id, "asset_version": asset["version"], "asset_path": asset["path"],
        "asset_sha256": asset["sha256"], "media_type": asset["media_type"],
        "platform": platform, "post_format": post_format, "channel_id": channel,
        "caption": "" if post_format == "story" and item.get("caption") == ""
        else text(item.get("caption"), "caption"), "action": action,
        "media_url": text(item.get("media_url"), "media_url"),
    }
    if asset["media_type"] not in ("photo", "video"):
        raise ValueError(f"unsupported media type for {asset_id}")
    if action == "schedule":
        due = parse_time(item.get("publish_at"), "publish_at")
        if due <= datetime.now(timezone.utc):
            raise ValueError("publish_at must be in the future")
        if due.microsecond % 1000:
            raise ValueError("Buffer timestamps support milliseconds")
        target["publish_at"] = due.isoformat()
    elif "publish_at" in item:
        raise ValueError("omit publish_at when posting now")
    for key in ("metadata", "ai_assisted"):
        if key in item:
            target[key] = item[key]
    verify_media(target)
    make_payload(target)
    return target


def target_id(target):
    # An identical post in a different bundle or on a mirror should share its receipt.
    return digest({key: target.get(key) for key in (
        "channel_id", "asset_sha256", "media_type", "caption", "action", "publish_at", "metadata", "ai_assisted",
    )})


def create_release(campaign, selection):
    evaluation = current_evaluation(campaign)
    fields(selection, "release selection", ("targets",))
    reviews = {}
    for group in evaluation["groups"]:
        for asset in group["assets"]:
            reviews.setdefault((asset["asset_id"], group["platform"]), []).append((group["post_format"], asset))
    targets = [target_from_selection(item, reviews) for item in objects(selection.get("targets"), "targets")]
    if len({item["channel_id"] for item in targets}) != len(targets):
        raise ValueError("a release can target each Buffer channel only once")
    payload = {"campaign_id": campaign.index["campaign_id"],
               "evaluation_ref": campaign.current_ref("evaluation"),
               "success_metric": evaluation["success_metric"], "targets": sorted(targets, key=lambda item: item["channel_id"])}
    checksum = digest(payload)
    release_id = f"rel-{checksum[:24]}"
    kind = f"release-{release_id}"
    existing = campaign.current(kind, required=False)
    release = {"release_id": release_id, "digest": checksum, **payload}
    if existing:
        return get_release(campaign, release_id)
    campaign.record(kind, release)
    return release


def get_release(campaign, release_id):
    validated_id(release_id, "release ID")
    doc = campaign.current(f"release-{release_id}")["data"]
    payload = {key: value for key, value in doc.items() if key not in {"release_id", "digest"}}
    checksum = digest(payload)
    if doc.get("digest") != checksum or release_id != doc.get("release_id") or release_id != f"rel-{checksum[:24]}":
        raise ValueError("release integrity check failed; create and approve a new release")
    return doc


def get_approval(campaign, release):
    record = campaign.current(f"approval-{release['release_id']}", required=False)
    approval = record["data"] if record else None
    if approval and (approval.get("release_digest") != release["digest"]
                     or approval.get("release_id") != release["release_id"]
                     or approval.get("decision") != "approved"):
        raise ValueError("approval does not match this exact release")
    return approval


def approve(campaign, release_id, expected_digest, approver):
    release = get_release(campaign, release_id)
    if expected_digest != release["digest"]:
        raise ValueError("approval digest must match the release shown to the reviewer")
    for target in release["targets"]:
        verify_media(target)
    approval = {
        "release_id": release_id, "release_digest": expected_digest, "decision": "approved",
        "approved_by": text(approver, "named human approver"), "approved_at": timestamp(),
    }
    campaign.record(f"approval-{release_id}", approval)
    return approval


def current_dispatch(campaign, target):
    record = campaign.current(f"dispatch-{target_id(target)}", required=False)
    return record["data"] if record else None


def save_dispatch(campaign, target, state):
    campaign.record(f"dispatch-{target_id(target)}", state)


def dispatch(campaign, release, target, payload, previous, token, sender):
    attempts = 1 + (previous["attempts"] if previous else 0)
    record = {
        "release_id": release["release_id"], "target_id": target_id(target), "channel_id": target["channel_id"],
        "attempts": attempts, "state": "pending", "attempted_at": timestamp(),
    }
    save_dispatch(campaign, target, record)
    try:
        receipt = sender(payload, token)
    except BufferError as error:
        record = {**record, "state": "unknown" if error.ambiguous else "rejected", "detail": str(error)}
    else:
        record = {**record, "state": "accepted", "buffer_post": receipt}
    save_dispatch(campaign, target, record)
    return record


def publish(campaign, release_id, *, execute=False, token=None, sender=send_to_buffer,
            hosted_verifier=verify_hosted_media):
    release = get_release(campaign, release_id)
    approval = get_approval(campaign, release)
    if execute and approval is None:
        raise ValueError("publishing requires a named human's approval of this release digest")
    if execute and (not token or any(ch.isspace() or not 33 <= ord(ch) <= 126 for ch in token)):
        raise ValueError("provide the Buffer token as BUFFER_API_TOKEN before using --execute")
    prepared = []
    now = datetime.now(timezone.utc)
    for target in release["targets"]:
        previous = current_dispatch(campaign, target)
        request = make_payload(target)
        state = previous["state"] if previous else "ready"
        if state in ("ready", "rejected"):
            verify_media(target)
            if target["action"] == "schedule" and parse_time(target["publish_at"], "publish_at") <= now:
                state = "expired"
        prepared.append((target, previous, request, state))
    outcomes = []
    for target, previous, request, state in prepared:
        summary = {"channel_id": target["channel_id"], "target_id": target_id(target), "state": state}
        if execute and state in ("ready", "rejected"):
            try:
                hosted_verifier(target)
            except ValueError as error:
                summary.update(state="media_unverified", detail=str(error))
            else:
                receipt = dispatch(campaign, release, target, request, previous, token, sender)
                summary.update(state=receipt["state"], receipt=receipt)
        elif previous:
            summary["receipt"] = previous
        if not execute:
            summary["request"] = request
        outcomes.append(summary)
    return {"release_id": release_id, "release_digest": release["digest"], "approved": approval is not None,
            "mode": "executed" if execute else "preview", "targets": outcomes}
