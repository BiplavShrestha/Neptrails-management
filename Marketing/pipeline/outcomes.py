"""Keep observed delivery and analytics linked to the approved Buffer target."""

from collections import defaultdict
from datetime import datetime, timezone

from releases import current_dispatch, get_release, save_dispatch, target_id
from store import digest, fields, number, objects, parse_time, text, timestamp


DELIVERY_STATES = {"scheduled", "published", "failed", "canceled", "not_submitted"}


def target_for(release, channel_id):
    for target in release["targets"]:
        if target["channel_id"] == channel_id:
            return target
    raise ValueError(f"channel is absent from the release: {channel_id}")


def current_delivery(campaign, target):
    record = campaign.current(f"delivery-{target_id(target)}", required=False)
    return record["data"] if record else None


def delivery_template(campaign, release_id, channel_id):
    release = get_release(campaign, release_id)
    target = target_for(release, channel_id)
    dispatch = current_dispatch(campaign, target) or {}
    return {"channel_id": channel_id, "state": "published",
            "buffer_post_id": (dispatch.get("buffer_post") or {}).get("id", ""),
            "actual_publish_at": "", "source": ""}


def record_delivery(campaign, release_id, document):
    fields(document, "delivery", ("channel_id", "state", "buffer_post_id", "actual_publish_at", "source"))
    release = get_release(campaign, release_id)
    channel = text(document.get("channel_id"), "channel_id")
    target = target_for(release, channel)
    state = text(document.get("state"), "state")
    source = text(document.get("source"), "delivery source")
    if state not in DELIVERY_STATES:
        raise ValueError("delivery state must be scheduled, published, failed, canceled or not_submitted")
    receipt = current_dispatch(campaign, target)
    if not receipt or receipt["state"] not in ("pending", "unknown", "accepted"):
        raise ValueError("there is no submitted or ambiguous Buffer attempt for this target")
    existing = current_delivery(campaign, target)
    if existing and existing["state"] in ("published", "failed", "canceled"):
        if existing["state"] != state:
            raise ValueError("delivery already has a final state")
    record = {"release_id": release_id, "channel_id": channel, "target_id": target_id(target),
              "state": state, "source": source, "observed_at": timestamp()}
    if state == "not_submitted":
        if receipt["state"] not in ("pending", "unknown") or "buffer_post_id" in document:
            raise ValueError("not_submitted resolves ambiguous attempts after verifying the post is absent")
    else:
        post_id = text(document.get("buffer_post_id"), "buffer_post_id")
        known_id = (receipt.get("buffer_post") or {}).get("id")
        if known_id and known_id != post_id:
            raise ValueError("Buffer post ID must match the dispatch receipt")
        record["buffer_post_id"] = post_id
    if state == "published":
        actual = parse_time(document.get("actual_publish_at"), "actual_publish_at")
        if actual > datetime.now(timezone.utc):
            raise ValueError("actual_publish_at cannot be in the future")
        record["actual_publish_at"] = actual.isoformat()
    elif "actual_publish_at" in document:
        raise ValueError("omit actual_publish_at unless the post was published")

    if receipt["state"] in ("pending", "unknown"):
        if state == "not_submitted":
            resolved = {**receipt, "state": "rejected", "reconciled_at": timestamp(), "detail": source}
        else:
            resolved = {**receipt, "state": "accepted", "reconciled_at": timestamp(),
                        "buffer_post": {"id": record["buffer_post_id"]}, "detail": source}
        save_dispatch(campaign, target, resolved)
    campaign.record(f"delivery-{target_id(target)}", record)
    return record


def result_template(campaign, release_id):
    release = get_release(campaign, release_id)
    metric = release["success_metric"]
    rows = []
    for target in release["targets"]:
        delivery = current_delivery(campaign, target)
        if delivery and delivery["state"] == "published":
            rows.append({
                "channel_id": target["channel_id"], "buffer_post_id": delivery["buffer_post_id"],
                "metric_definition": metric, "numerator": None, "denominator": None, "scale": 1000,
                "window_start": delivery["actual_publish_at"], "window_end": "", "source": "", "paid": None,
            })
    return {"results": rows, "next_action": ""}


def validate_outcome(campaign, release, row):
    fields(row, "outcome", ("channel_id", "buffer_post_id", "metric_definition", "numerator", "denominator",
                            "scale", "window_start", "window_end", "source", "paid"))
    channel = text(row.get("channel_id"), "channel_id")
    target = target_for(release, channel)
    delivery = current_delivery(campaign, target)
    if not delivery or delivery["state"] != "published" or row.get("buffer_post_id") != delivery["buffer_post_id"]:
        raise ValueError("results require a matching published Buffer post and channel")
    start = parse_time(row.get("window_start"), "window_start")
    end = parse_time(row.get("window_end"), "window_end")
    if start < parse_time(delivery["actual_publish_at"], "actual_publish_at"):
        raise ValueError("measurement window cannot start before the actual publication")
    if start >= end:
        raise ValueError("measurement window must advance in time")
    if end > datetime.now(timezone.utc):
        raise ValueError("the measurement window has not ended")
    numerator = number(row.get("numerator"), "numerator")
    denominator = number(row.get("denominator"), "denominator")
    scale = number(row.get("scale", 1), "scale")
    if numerator < 0 or denominator <= 0 or scale <= 0:
        raise ValueError("numerator must be nonnegative and denominator and scale must be positive")
    rate = number(numerator / denominator * scale, "rate")
    if type(row.get("paid")) is not bool:
        raise ValueError("paid must be true or false")
    result = {
        **row, "release_id": release["release_id"], "target_id": target_id(target),
        "metric_definition": text(row.get("metric_definition"), "metric_definition"),
        "source": text(row.get("source"), "measurement source"), "window_start": start.isoformat(),
        "window_end": end.isoformat(), "window_seconds": (end - start).total_seconds(),
        "platform": target["platform"], "post_format": target["post_format"], "scale": scale, "rate": rate,
    }
    identity = digest({key: result[key] for key in (
        "channel_id", "buffer_post_id", "metric_definition", "window_start", "window_end", "paid", "scale",
    )})
    return identity, result


def record_results(campaign, release_id, document):
    fields(document, "analytics import", ("results", "next_action"))
    release = get_release(campaign, release_id)
    current = campaign.current("results", required=False)
    previous = current["data"] if current else {"results": {}, "next_action": None}
    by_identity = dict(previous["results"])
    next_action = document.get("next_action", previous["next_action"])
    if next_action is not None and not isinstance(next_action, str):
        raise ValueError("next_action requires text")
    for row in objects(document.get("results"), "results"):
        field, result = validate_outcome(campaign, release, row)
        by_identity[field] = result
    state = {"results": by_identity, "next_action": next_action or None}
    campaign.record("results", state)
    return state


def summary(campaign):
    brief = campaign.current("brief")["data"]
    current = campaign.current("results", required=False)
    inputs = current["data"] if current else {"results": {}, "next_action": None}
    groups = defaultdict(dict)
    dimensions = ("platform", "post_format", "metric_definition", "window_seconds", "paid", "scale")
    for row in inputs["results"].values():
        key = tuple(row[field] for field in dimensions)
        post = (row["channel_id"], row["buffer_post_id"])
        previous = groups[key].get(post)
        if previous is None or row["window_end"] > previous["window_end"]:
            groups[key][post] = row
    outcomes = []
    for keys, group in sorted(groups.items()):
        numerator = sum(row["numerator"] for row in group.values())
        denominator = sum(row["denominator"] for row in group.values())
        outcomes.append({
            **dict(zip(dimensions, keys)), "posts": len(group), "numerator": numerator,
            "denominator": denominator, "rate": numerator / denominator * keys[-1],
        })
    return {"campaign_id": campaign.index["campaign_id"], "topic": brief["topic"],
            "objective": brief["objective"], "success_metric": brief["success_metric"],
            "observed_social_results": outcomes, "next_action": inputs["next_action"]}
