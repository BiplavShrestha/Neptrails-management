"""Run the local NepTrails Marketing campaign workflow."""
import argparse
import json
from pathlib import Path
import shutil
import sys

import buffer_credentials
import content_adapter
import evaluate_batch
import intake
import outcomes
import releases
import scheduler
from store import Campaign, fields, file_digest, new_id, objects, read_json, text, timestamp


MARKETING_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = MARKETING_ROOT.parent
BRIEF_FIELDS = (
    "topic", "title", "area", "focus", "outputs", "objective", "audience", "language",
    "platform", "format", "formats", "success_metric", "claims", "call_to_action",
    "publication_action", "rationale", "message", "measurement_window",
)
SOCIAL_ACTIONS = {"social_post", "post", "content", "content_post", "campaign", "create_content"}


def outputs(value):
    if isinstance(value, str):
        value = [item.strip() for item in value.split(",")]
    if not isinstance(value, list) or not value or any(item not in ("photo", "video") for item in value):
        raise ValueError("outputs must be photo, video or photo,video")
    return list(dict.fromkeys(value))


def checked_brief(brief):
    for key in ("topic", "title", "focus", "objective", "audience", "language", "platform", "success_metric",
                "publication_action", "rationale", "message", "measurement_window"):
        text(brief[key], key)
    for key in ("area", "format"):
        if brief.get(key) is not None:
            text(brief[key], key)
    for key in ("call_to_action",):
        if not isinstance(brief.get(key), str):
            raise ValueError(f"{key} requires text")
    fields(brief.get("formats"), "formats", ("photo", "video"))
    for value in brief["formats"].values():
        text(value, "format")
    if not isinstance(brief.get("claims"), list) or any(
            not isinstance(claim, (str, dict)) for claim in brief["claims"]):
        raise ValueError("claims must be an array of sourced claims")
    return {**brief, "outputs": outputs(brief["outputs"])}


def new_brief(source, proposed, inputs):
    source_type = source.get("origin") or source.get("source_type") or source.get("kind")
    topic = inputs.get("topic") or proposed.get("topic") or inputs.get("title")
    if not topic:
        topic = "Review Discovery finding"
    title = inputs.get("title") or proposed.get("title") or topic
    if inputs.get("topic") and not inputs.get("title"):
        title = topic
    focus = (inputs.get("topic") or proposed.get("focus") or topic)
    if inputs.get("topic") or inputs.get("title"):
        action = "social_post"
    elif source.get("needs_review"):
        action = "needs_review"
    else:
        action = proposed.get("action") or "needs_review"
    rationale = ("Campaign topic or title supplied by the user." if inputs.get("topic") or inputs.get("title")
                 else proposed.get("rationale") or "Marketing review of the supplied Discovery summary.")
    defaults = {
        "topic": topic, "title": title, "focus": focus, "area": proposed.get("area"),
        "objective": f"Help the intended audience understand {focus}",
        "audience": proposed.get("audience") or "NepTrails audience",
        "language": "ne", "platform": "instagram", "format": None,
        "formats": {"photo": "feed", "video": "reel"}, "outputs": ["photo", "video"],
        "success_metric": "saves per 1,000 impressions within seven days",
        "measurement_window": "seven days after publication", "message": title, "claims": [],
        "call_to_action": "", "publication_action": action, "rationale": rationale,
        "recommended_action": proposed.get("suggested_action"),
        "source": {"kind": source_type or "direct_topic", "intake_ref": "history/intake.v000001.json"},
        "user_choices": {key: inputs[key] for key in ("topic", "title") if inputs.get(key) is not None},
    }
    defaults.update({key: value for key, value in inputs.items() if value is not None})
    if inputs.get("format"):
        defaults["formats"] = {}
    return checked_brief(defaults)


def load_discovery(source_path, transcription):
    source = intake.load_source(source_path.resolve(strict=True),
                                transcription=transcription.resolve(strict=True) if transcription else None)
    origin = "discovery_screenshot" if source.get("source_type") == "screenshot" else "discovery_export"
    return {**source, "origin": origin}


def start(args, root):
    inputs = {key: getattr(args, key, None) for key in BRIEF_FIELDS}
    for key in ("topic", "title"):
        if inputs[key] is not None:
            text(inputs[key], key)
    if args.source:
        source = load_discovery(args.source, args.transcription)
        proposal = intake.recommend(source)
        origin = source["origin"]
    elif inputs["topic"] or inputs["title"]:
        if args.transcription:
            raise ValueError("transcription requires a source")
        origin = "direct_topic"
        source, proposal = {}, {}
    else:
        raise ValueError("provide --source, --topic or --title")
    source = {"received_at": timestamp(), **source, "origin": origin}
    brief = new_brief(source, proposal, inputs)
    campaign_id = args.campaign_id or new_id(brief["topic"])
    brief["campaign_id"] = campaign_id
    campaign = Campaign.create(root, campaign_id, origin, {"summary": source, "recommendation": proposal}, brief)
    return {"campaign_id": campaign_id, "origin": origin, "campaign_path": str(campaign.path), "brief": brief}


def refresh_intake(campaign, source_path, transcription):
    old = campaign.current("intake")["data"]["summary"]
    if source_path is None and old.get("source_path"):
        source_path = Path(old["source_path"])
    if source_path is None:
        raise ValueError("provide an authorized Discovery --source")
    source = load_discovery(source_path, transcription)
    proposal = intake.recommend(source)
    updated = campaign.record("intake", {"summary": source, "recommendation": proposal})
    previous = campaign.current("brief")["data"]
    generated = new_brief(source, proposal, previous["user_choices"])
    current = {**previous, "recommended_action": generated["recommended_action"]}
    current["source"] = {**generated["source"], "intake_ref": campaign.current_ref("intake")}
    if previous["publication_action"] in {"needs_review", "internal_review"}:
        current["publication_action"] = generated["publication_action"]
        if not previous["user_choices"]:
            for key in ("topic", "title", "focus", "rationale", "objective", "message"):
                current[key] = generated[key]
    campaign.record("brief", current)
    return updated


def brief_command(campaign, input_path, *, user_directed=False):
    current = campaign.current("brief")["data"]
    if not input_path:
        return current
    update = fields(read_json(input_path), "brief decisions", BRIEF_FIELDS)
    user_choices = dict(current["user_choices"])
    for key in ("topic", "title"):
        if key in update:
            if key in user_choices and update[key] != user_choices[key] and not user_directed:
                raise ValueError(f"changing the user-supplied {key} requires --user-directed")
            if user_directed:
                user_choices[key] = update[key]
    if "format" in update and "formats" not in update:
        update["formats"] = {}
    brief = checked_brief({**current, **update, "user_choices": user_choices})
    return campaign.record("brief", brief)


def prepare(campaign, project_root):
    brief = campaign.current("brief")["data"]
    if brief["publication_action"] not in SOCIAL_ACTIONS:
        raise ValueError("record a social-post decision in the brief before generating a Content request")
    content_brief = {**brief, "source": brief["source"]["kind"], "key_message": brief["message"]}
    request = content_adapter.prepare_request(content_brief, project_root, campaign.path / "requests")
    return campaign.record("request", {**request, "brief_ref": campaign.current_ref("brief")})


def attach(campaign, run_paths, *, replace=False):
    current = None if replace else campaign.current("batch", required=False)
    old_paths = current["data"]["run_paths"] if current else []
    paths = list(dict.fromkeys([*old_paths, *(str(path.resolve(strict=True)) for path in run_paths)]))
    batch = content_adapter.index_outputs([Path(path) for path in paths], campaign.index["campaign_id"])
    pending_ids = {item.get("asset_id") for item in batch.get("pending", [])}
    batch["assets"] = [
        asset for asset in objects(batch.get("assets"), "completed assets", empty=True)
        if asset.get("asset_id") not in pending_ids
    ]
    ids = set()
    for asset in batch["assets"]:
        asset_id = text(asset.get("asset_id"), "asset_id")
        if asset_id in ids:
            raise ValueError(f"duplicate asset ID: {asset_id}")
        ids.add(asset_id)
    return campaign.record("batch", {**batch, "run_paths": paths, "brief_ref": campaign.current_ref("brief")})


def review_template(campaign):
    batch = campaign.current("batch")["data"]
    if not batch["assets"]:
        raise ValueError("the batch has no completed assets to review")
    return evaluate_batch.template(batch, campaign.current("brief")["data"], campaign.current_ref("batch"))


def evaluation(campaign, input_path):
    batch = campaign.current("batch")["data"]
    brief = campaign.current("brief")["data"]
    report = evaluate_batch.evaluate(batch, brief, read_json(input_path), campaign.current_ref("batch"))
    return campaign.record("evaluation", {**report, "brief_ref": campaign.current_ref("brief")})


def status(campaign):
    all_releases = []
    for kind in sorted(campaign.index["records"]):
        if not kind.startswith("release-"):
            continue
        release = releases.get_release(campaign, kind.removeprefix("release-"))
        targets = []
        for target in release["targets"]:
            dispatch = releases.current_dispatch(campaign, target)
            delivery = outcomes.current_delivery(campaign, target)
            targets.append({"channel_id": target["channel_id"], "asset_id": target["asset_id"],
                            "dispatch": dispatch, "delivery": delivery})
        all_releases.append({"release_id": release["release_id"], "digest": release["digest"],
                             "approval": releases.get_approval(campaign, release), "targets": targets})
    batch = campaign.current("batch", required=False)
    report = campaign.current("evaluation", required=False)
    evaluated = bool(report and report["data"]["batch_ref"] == campaign.current_ref("batch")
                     and report["data"]["brief_ref"] == campaign.current_ref("brief"))
    return {**campaign.index, "campaign_path": str(campaign.path),
            "assets": len(batch["data"]["assets"]) if batch else 0,
            "pending": batch["data"].get("pending", []) if batch else [],
            "evaluation_current": evaluated, "releases": all_releases}


def parser():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--project-root", type=Path, default=PROJECT_ROOT)
    cli.add_argument("--campaigns-root", "--root", type=Path, default=MARKETING_ROOT / "campaigns")
    commands = cli.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create", help="start a campaign from a topic/title or supplied Discovery evidence")
    for key in ("campaign-id", "topic", "title", "area", "audience", "objective", "language", "platform",
                "format", "success-metric", "outputs"):
        create.add_argument(f"--{key}")
    create.add_argument("--source", type=Path)
    create.add_argument("--transcription", type=Path)
    commands.add_parser("setup", help="check local tool and Buffer token presence without connecting to Buffer")
    commands.add_parser("verify-buffer", help="run a read-only Buffer account authentication check")
    schedule = commands.add_parser("schedule", help="manage the approved release queue before Buffer")
    schedule_commands = schedule.add_subparsers(dest="schedule_command", required=True)
    settings = schedule_commands.add_parser("configure", help="configure or pause automatic Buffer submissions")
    settings.add_argument("--enabled", action="store_true")
    settings.add_argument("--not-before", default="2026-11-27T00:00:00+05:45")
    settings.add_argument("--lead-minutes", type=int, default=15)
    settings.add_argument("--capacity", type=int, default=10)
    settings.add_argument("--allow-time-shift", action="store_true")
    settings.add_argument("--organization-id", help="Buffer organization for channel queue checks")
    enqueue = schedule_commands.add_parser("enqueue", help="queue a previously approved release")
    enqueue.add_argument("campaign_id")
    enqueue.add_argument("release_id")
    schedule_commands.add_parser("status", help="show queued posts and their current states")
    cancel = schedule_commands.add_parser("cancel", help="remove a placement that has not been submitted")
    cancel.add_argument("queue_id")
    tick = schedule_commands.add_parser("tick", help="inspect or submit placements whose handoff is due")
    tick.add_argument("--execute", action="store_true")
    transcript = commands.add_parser("transcription-template", help="print the schema for reviewing screenshot or PDF figures")
    transcript.add_argument("--source", type=Path, required=True)
    specs = {
        "brief": "show or revise the Marketing brief",
        "intake": "refresh the same campaign with a confirmed Discovery transcription or replacement source",
        "prepare-content": "build the handoff for the existing Content tools",
        "attach": "attach one or more Content output folders or supported run files",
        "review-template": "print a rubric template covering every completed asset",
        "evaluate": "score the batch using completed Marketing review JSON",
        "export-media": "stage complete batch exports under immutable SHA256 file names",
        "release-template": "print a destination-selection template",
        "release": "save the exact selected assets and per-channel publishing details",
        "approve": "record a named human approval of the release digest",
        "publish": "preview or execute the approved Buffer release",
        "delivery-template": "print the delivery status input template for one channel",
        "delivery": "record observed delivery or reconcile an ambiguous submission",
        "results-template": "print the post-outcome input template",
        "results": "import post outcomes from an operator-supplied report",
        "summary": "show aggregate social outcomes for the Discovery handoff",
        "status": "show current and historical record pointers by campaign ID",
    }
    for name, help_text in specs.items():
        child = commands.add_parser(name, help=help_text)
        child.add_argument("campaign_id")
        if name in {"approve", "publish", "delivery", "delivery-template", "results", "results-template"}:
            child.add_argument("release_id")
        if name in {"brief", "evaluate", "release", "delivery", "results"}:
            child.add_argument("--input", type=Path, required=name != "brief")
        if name == "intake":
            child.add_argument("--source", type=Path)
            child.add_argument("--transcription", type=Path)
        if name == "brief":
            child.add_argument("--user-directed", action="store_true",
                               help="record a user-requested revision of the topic or title")
        if name == "attach":
            child.add_argument("--source", type=Path, action="append", nargs="+", required=True)
            child.add_argument("--replace", action="store_true",
                               help="replace the current source list while retaining batch history")
        if name == "approve":
            child.add_argument("--by", required=True)
            child.add_argument("--digest", required=True)
            child.add_argument("--queue", action="store_true", help="also queue the approved release before Buffer")
        if name == "publish":
            child.add_argument("--execute", action="store_true", help="submit an approved release to Buffer")
        if name == "export-media":
            child.add_argument("--output-dir", type=Path, required=True)
            child.add_argument("--base-url", required=True)
        if name == "delivery-template":
            child.add_argument("--channel", required=True)
    return cli


def run(args):
    root = args.campaigns_root.resolve()
    project = args.project_root.resolve()
    if args.command == "create":
        return start(args, root)
    if args.command == "transcription-template":
        return {"source_sha256": file_digest(args.source), "reviewer": "", "reviewed_at": "",
                "metrics": [{"section": "", "key": "", "label": "", "value": None, "period": ""}]}
    if args.command == "setup":
        token, source = buffer_credentials.load_buffer_token(MARKETING_ROOT)
        return {"project_root": str(project), "campaigns_root": str(root),
                "content_photo_workflow_present": (project / "Content" / "Photo Development").is_dir(),
                "content_video_workflow_present": (project / "Content" / "Video Development").is_dir(),
                "pdftotext_installed": shutil.which("pdftotext") is not None,
                "buffer_token_set": bool(token), "buffer_token_source": source}
    if args.command == "verify-buffer":
        token, _ = buffer_credentials.load_buffer_token(MARKETING_ROOT)
        if token is None:
            return {"authenticated": False, "reason": "credential_missing"}
        return buffer_credentials.verify_buffer_account(token)
    if args.command == "schedule":
        return run_schedule(root, args)
    if args.command == "approve" and args.queue:
        # Release the campaign lock before acquiring the scheduler lock.
        with Campaign.open(root, args.campaign_id) as campaign:
            approval = releases.approve(campaign, args.release_id, args.digest, args.by)
        return {"approval": approval, "schedule": scheduler.enqueue(root, args.campaign_id, args.release_id)}
    with Campaign.open(root, args.campaign_id) as campaign:
        command = args.command
        if command == "intake":
            return refresh_intake(campaign, args.source, args.transcription)
        if command == "brief":
            return brief_command(campaign, args.input, user_directed=args.user_directed)
        if command == "prepare-content":
            return prepare(campaign, project)
        if command == "attach":
            return attach(campaign, [path for batch in args.source for path in batch], replace=args.replace)
        if command == "review-template":
            return review_template(campaign)
        if command == "evaluate":
            return evaluation(campaign, args.input)
        if command == "export-media":
            return releases.export_media(campaign, args.output_dir, args.base_url)
        if command == "release-template":
            return releases.release_template(campaign)
        if command == "release":
            return releases.create_release(campaign, read_json(args.input))
        if command == "approve":
            return releases.approve(campaign, args.release_id, args.digest, args.by)
        if command == "publish":
            token = buffer_credentials.load_buffer_token(MARKETING_ROOT)[0] if args.execute else None
            return releases.publish(campaign, args.release_id, execute=args.execute,
                                    token=token)
        if command == "delivery-template":
            return outcomes.delivery_template(campaign, args.release_id, args.channel)
        if command == "delivery":
            return outcomes.record_delivery(campaign, args.release_id, read_json(args.input))
        if command == "results-template":
            return outcomes.result_template(campaign, args.release_id)
        if command == "results":
            return outcomes.record_results(campaign, args.release_id, read_json(args.input))
        if command == "summary":
            return outcomes.summary(campaign)
        return status(campaign)


def run_schedule(root, args):
    command = args.schedule_command
    if command == "configure":
        return scheduler.configure(root, enabled=args.enabled, not_before=args.not_before,
                                   lead_minutes=args.lead_minutes, capacity=args.capacity,
                                   allow_time_shift=args.allow_time_shift,
                                   organization_id=args.organization_id)
    if command == "enqueue":
        return scheduler.enqueue(root, args.campaign_id, args.release_id)
    if command == "cancel":
        return scheduler.cancel(root, args.queue_id)
    if command == "tick":
        token = buffer_credentials.load_buffer_token(MARKETING_ROOT)[0] if args.execute else None
        return scheduler.tick(root, execute=args.execute, token=token)
    return scheduler.status(root)


def main():
    args = parser().parse_args()
    try:
        result = run(args)
        print(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False))
    except (ValueError, OSError, OverflowError) as error:
        print(f"Campaign: {error}", file=sys.stderr)
        return 2
    if args.command == "publish" and args.execute:
        if any(target["state"] not in {"accepted"} for target in result["targets"]):
            return 2
    if args.command == "verify-buffer" and not result["authenticated"]:
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
