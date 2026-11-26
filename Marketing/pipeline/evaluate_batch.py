"""Rank completed Content drafts after Marketing has inspected each export."""
from collections import defaultdict
from datetime import datetime, timezone

from store import fields, number, objects, parse_time, text, timestamp


WEIGHTS = {
    "objective_fit": 20, "hook": 15, "message_clarity": 15,
    "factual_accuracy": 20, "brand_fit": 15, "platform_fit": 15,
}


def default_format(asset, brief):
    formats = brief.get("formats") or {}
    return formats.get(asset["media_type"], brief.get("format") or (
        "reel" if asset["media_type"] == "video" else "feed"))


def template(batch, brief, batch_ref):
    return {
        "batch_ref": batch_ref, "reviewer": "",
        "reviews": [
            {"asset_id": asset["asset_id"], "asset_sha256": asset["sha256"],
             "platform": brief.get("platform") or "instagram", "post_format": default_format(asset, brief),
             "ratings": dict.fromkeys(WEIGHTS), "reasons": dict.fromkeys(WEIGHTS, ""),
             "revision_request": ""}
            for asset in batch["assets"]
        ],
        "posting_slots": [],
    }


def posting_windows(data, metric, now):
    windows = defaultdict(list)
    for slot in objects(data, "posting_slots", empty=True):
        fields(slot, "posting slot", ("platform", "post_format", "publish_at", "source", "history"))
        source = text(slot.get("source"), "posting slot source")
        due = parse_time(slot.get("publish_at"), "publish_at")
        history = fields(slot.get("history"), "posting history", ("metric", "average", "post_count"))
        if history.get("metric") != metric:
            raise ValueError("posting history metric must match the campaign success metric")
        average = number(history.get("average"), "posting history average")
        count = history.get("post_count")
        if type(count) is not int or count <= 0:
            raise ValueError("posting history post_count requires a positive integer")
        platform, post_format = audience_format(slot)
        if due > now:
            windows[platform, post_format].append({
                "publish_at": due.isoformat(), "source": source, "history": history,
                "confidence": "observational", "basis": "comparable_channel_history",
            })
    return {
        key: max(slots, key=lambda slot: (
            slot["history"]["average"], slot["history"]["post_count"],
            -parse_time(slot["publish_at"], "publish_at").timestamp()))
        for key, slots in windows.items()
    }


def audience_format(record):
    return tuple(text(record.get(key), key).strip().lower() for key in ("platform", "post_format"))


def assess(item, asset):
    common = {key: asset[key] for key in ("asset_id", "sha256", "version", "path", "media_type")}
    if "skip_reason" in item:
        if {"ratings", "reasons", "revision_request"} & item.keys():
            raise ValueError("provide either a skip_reason or completed ratings and reasons")
        reason = text(item["skip_reason"], "skip_reason")
        return {**common, "state": "skipped", "skip_reason": reason, "success_probability_pct": None}
    ratings = fields(item.get("ratings"), "ratings", WEIGHTS)
    reasons = fields(item.get("reasons"), "reasons", WEIGHTS)
    if ratings.keys() != WEIGHTS.keys() or reasons.keys() != WEIGHTS.keys():
        raise ValueError("provide a rating and reason for every rubric criterion")
    if any(type(value) is not int or not 0 <= value <= 5 for value in ratings.values()):
        raise ValueError("each rating must be an integer from 0 to 5")
    for key, reason in reasons.items():
        text(reason, f"reason for {key}")
    revision = item.get("revision_request", "")
    if not isinstance(revision, str):
        raise ValueError("revision_request requires text")
    score = sum(ratings[key] * weight for key, weight in WEIGHTS.items()) / 5
    state = "needs_revision" if revision.strip() else "reviewed"
    return {**common, "state": state, "readiness_score_pct": score, "success_probability_pct": None,
            "ratings": ratings, "reasons": reasons, "revision_request": revision or None}


def evaluate(batch, brief, reviews, batch_ref):
    fields(reviews, "Marketing review", ("batch_ref", "reviewer", "reviews", "posting_slots"))
    if reviews.get("batch_ref") != batch_ref:
        raise ValueError("review is for an older or different Content batch; regenerate the template")
    reviewer = text(reviews.get("reviewer"), "reviewer")
    assets = {item["asset_id"]: item for item in batch["assets"]}
    groups = defaultdict(list)
    reviewed = set()
    seen = set()
    now = datetime.now(timezone.utc)
    for item in objects(reviews.get("reviews"), "reviews"):
        fields(item, "asset review", ("asset_id", "asset_sha256", "platform", "post_format", "ratings",
                                     "reasons", "revision_request", "skip_reason"))
        asset_id = text(item.get("asset_id"), "asset_id")
        asset = assets.get(asset_id)
        if asset is None or item.get("asset_sha256") != asset["sha256"]:
            raise ValueError(f"review does not match the current asset ID and hash: {asset_id}")
        key = audience_format(item)
        identity = (asset_id, key)
        if identity in seen:
            raise ValueError(f"duplicate review for {asset_id} on {'/'.join(key)}")
        seen.add(identity)
        reviewed.add(asset_id)
        groups[key].append(assess(item, asset))
    if missing := assets.keys() - reviewed:
        raise ValueError(f"missing a review or skip reason for: {', '.join(sorted(missing))}")
    metric = brief["success_metric"]
    windows = posting_windows(reviews.get("posting_slots", []), metric, now)
    if windows.keys() - groups.keys():
        raise ValueError("posting history does not match a reviewed platform and format")
    results = []
    for (platform, post_format), items in sorted(groups.items()):
        ranked = sorted(items, key=lambda item: (-item.get("readiness_score_pct", -1), item["asset_id"]))
        previous_score = None
        rank = 0
        for position, item in enumerate(ranked, 1):
            if "readiness_score_pct" in item:
                score = item["readiness_score_pct"]
                if score != previous_score:
                    rank, previous_score = position, score
                item["rank"] = rank
        results.append({"platform": platform, "post_format": post_format,
                        "recommended_slot": windows.get((platform, post_format)), "assets": ranked})
    return {"batch_ref": batch_ref, "reviewer": reviewer, "evaluated_at": timestamp(),
            "success_metric": metric, "rubric_version": 2, "weights": WEIGHTS, "groups": results}
