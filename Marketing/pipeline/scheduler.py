"""Persistent, opt-in staging before Buffer; never edits an approved release.

Queue reads count every scheduled/sending post, including stories. A full queue
can delay an opted-in entry; its original target ID remains the receipt key.
Unknown submissions must be reconciled with campaign.py delivery, never retried.
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import json
from urllib.request import Request, build_opener
from urllib.error import HTTPError, URLError
from http.client import HTTPException

from buffer_publish import (BUFFER_ENDPOINT, RESPONSE_LIMIT, NoRedirect, BufferError,
                            make_payload, send_to_buffer, verify_hosted_media)
from releases import (get_release, get_approval, target_id, current_dispatch,
                      dispatch, verify_media)
from store import Campaign, atomic_json, lock, read_json, parse_time, timestamp

DEFAULTS = dict(enabled=False, not_before=None, lead_minutes=15, capacity=10,
                allow_time_shift=False, organization_id=None)
TERMINAL = {"accepted", "canceled", "expired"}


def _paths(root):
    path = Path(root) / ".scheduler"
    path.mkdir(parents=True, exist_ok=True)
    return path / "state.json", path / ".lock"


def _load(path):
    state = read_json(path) if path.exists() else {"version": 1, "config": dict(DEFAULTS), "entries": [], "last_tick_at": None}
    if state.get("version") != 1 or not isinstance(state.get("entries"), list):
        raise ValueError("invalid scheduler state; do not reset it before reconciling dispatches")
    return state


def _now(value=None):
    value = value or datetime.now(timezone.utc)
    if isinstance(value, str):
        value = parse_time(value, "now")
    if value.tzinfo is None:
        raise ValueError("now needs a timezone")
    return value.astimezone(timezone.utc)


def configure(root, *, enabled=False, not_before=None, lead_minutes=15, capacity=10,
              allow_time_shift=False, organization_id=None):
    if type(enabled) is not bool or type(allow_time_shift) is not bool:
        raise ValueError("enabled and allow_time_shift must be boolean")
    if type(lead_minutes) is not int or lead_minutes <= 0:
        raise ValueError("lead_minutes must be a positive integer")
    if type(capacity) is not int or not 1 <= capacity <= 10:
        raise ValueError("capacity must be between one and ten")
    if not_before is not None:
        not_before = parse_time(not_before, "not_before").isoformat()
    if organization_id is not None and (not isinstance(organization_id, str) or not organization_id.strip()):
        raise ValueError("organization_id requires nonempty text")
    path, guard = _paths(root)
    with lock(guard):
        state = _load(path)
        state["config"] = dict(enabled=enabled, not_before=not_before, lead_minutes=lead_minutes,
                               capacity=capacity, allow_time_shift=allow_time_shift, organization_id=organization_id)
        atomic_json(path, state)
        return state["config"]


def status(root):
    path, guard = _paths(root)
    with lock(guard):
        return _load(path)


def enqueue(root, campaign_id, release_id, *, allow_time_shift=None, now=None):
    """Explicit opt-in only. Caller must not already hold the campaign lock."""
    now = _now(now)
    path, guard = _paths(root)
    with lock(guard):
        state = _load(path)
        config = state["config"]
        shift = config["allow_time_shift"] if allow_time_shift is None else allow_time_shift
        if type(shift) is not bool:
            raise ValueError("allow_time_shift must be boolean")
        with Campaign.open(Path(root), campaign_id) as campaign:
            release = get_release(campaign, release_id)
            if not get_approval(campaign, release):
                raise ValueError("queue requires approval of the exact release digest")
            known = {row["queue_id"]: row for row in state["entries"]}
            additions, result = [], []
            for target in release["targets"]:
                key = target_id(target)
                if key in known:
                    result.append(known[key]); continue
                if target["action"] != "schedule":
                    raise ValueError("queue accepts scheduled releases only")
                due = parse_time(target["publish_at"], "publish_at")
                if due <= now:
                    raise ValueError("cannot enqueue an expired release; prepare a new approved time")
                if config["not_before"] and due < parse_time(config["not_before"], "not_before"):
                    raise ValueError("release precedes scheduler rollout date")
                previous = current_dispatch(campaign, target)
                if previous:
                    raise ValueError("target already has a dispatch; reconcile it before any new queue work")
                verify_media(target)
                row = dict(queue_id=key, campaign_id=campaign_id, release_id=release_id,
                           release_digest=release["digest"], channel_id=target["channel_id"],
                           media_type=target["media_type"], post_format=target["post_format"],
                           planned_publish_at=due.isoformat(), effective_publish_at=due.isoformat(),
                           next_check_at=(due-timedelta(minutes=config["lead_minutes"])).isoformat(),
                           state="waiting", capacity_delayed=False, allow_time_shift=shift,
                           enqueued_at=now.isoformat())
                additions.append(row);result.append(row)
            state["entries"].extend(additions)
            atomic_json(path, state)
            return {"entries": result}


def cancel(root, queue_id):
    path, guard = _paths(root)
    with lock(guard):
        state = _load(path)
        row = next((e for e in state["entries"] if e["queue_id"] == queue_id), None)
        if row is None:
            raise ValueError("queue entry not found")
        with Campaign.open(Path(root), row["campaign_id"]) as campaign:
            release = get_release(campaign, row["release_id"])
            target = next(t for t in release["targets"] if target_id(t) == queue_id)
            receipt = current_dispatch(campaign, target)
            if receipt and receipt["state"] in {"pending", "unknown", "accepted"}:
                raise ValueError("cannot cancel submitted or uncertain work locally; reconcile Buffer first")
        row.update(state="canceled", canceled_at=timestamp())
        atomic_json(path, state)
        return row


def _query(token, query, *, opener=None):
    opener = opener or build_opener(NoRedirect()).open
    request = Request(BUFFER_ENDPOINT, data=json.dumps({"query": query}).encode(),
                      headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"}, method="POST")
    try:
        with opener(request, timeout=20) as response:
            raw = response.read(RESPONSE_LIMIT + 1)
        if len(raw) > RESPONSE_LIMIT:
            raise ValueError("oversize")
        body = json.loads(raw)
        if not isinstance(body, dict) or body.get("errors") or not isinstance(body.get("data"), dict):
            raise ValueError("invalid response")
        return body["data"]
    except (HTTPError, URLError, OSError, HTTPException, ValueError, UnicodeError):
        raise ValueError("Buffer queue could not be read completely; no submission attempted") from None


def read_queue(token, channel_id, organization_id, *, opener=None):
    """Read all pages; an incomplete result never grants queue capacity.

    API reference: https://developers.buffer.com/guides/posts-and-scheduling.html
    """
    if not organization_id:
        raise ValueError("scheduler organization_id must be configured before a live queue read")
    posts, seen, after = {}, set(), None
    for _ in range(1000):
        query = ('query { posts(first: 100, after: ' + json.dumps(after) + ', input: { organizationId: '
                 + json.dumps(organization_id) + ', filter: {channelIds: [' + json.dumps(channel_id)
                 + '], status: [scheduled, sending]}}) { edges {node {id dueAt channelId status}} '
                   'pageInfo {hasNextPage endCursor}}}')
        result = _query(token, query, opener=opener).get("posts")
        if not isinstance(result, dict) or not isinstance(result.get("edges"), list):
            raise ValueError("incomplete Buffer queue response")
        for edge in result["edges"]:
            row = edge.get("node") if isinstance(edge, dict) else None
            if not isinstance(row, dict) or not row.get("id") or row.get("channelId") != channel_id:
                raise ValueError("invalid Buffer queue row")
            posts[row["id"]] = row
        page = result.get("pageInfo", {})
        if page.get("hasNextPage") is False:
            return {"posts": list(posts.values()), "complete": True}
        cursor = page.get("endCursor")
        if page.get("hasNextPage") is not True or not cursor or cursor in seen:
            raise ValueError("incomplete Buffer queue pagination")
        seen.add(cursor); after = cursor
    raise ValueError("Buffer queue pagination limit reached")


def _snapshot(reader, token, channel):
    value = reader(token, channel)
    if not isinstance(value, dict) or value.get("complete") is not True or not isinstance(value.get("posts"), list):
        raise ValueError("queue reader must return a complete posts snapshot")
    posts = value["posts"]
    if any(not isinstance(p, dict) or not isinstance(p.get("id"), str) or not p["id"] for p in posts):
        raise ValueError("queue snapshot contains an invalid post")
    if len({p["id"] for p in posts}) != len(posts):
        raise ValueError("queue snapshot contains duplicate posts")
    for post in posts:
        if post.get("dueAt"):
            parse_time(post["dueAt"], "Buffer dueAt")
    return posts


def tick(root, *, execute=False, token=None, now=None, queue_reader=None,
         sender=send_to_buffer, hosted_verifier=verify_hosted_media):
    """One bounded pass. Preview performs no writes or network calls by default.

    A live pass holds the scheduler lock and each campaign lock through dispatch.
    Persisted pending dispatches survive crashes; neither retries nor time shifts
    bypass those receipts. Normal campaign delivery reconciliation remains valid.
    """
    clock_injected = now is not None
    now = _now(now)
    path, guard = _paths(root)
    with lock(guard):
        state = _load(path)
        config = state["config"]
        if execute and not config["enabled"]:
            return {"mode": "disabled", **state}
        if execute and (not token or any(ch.isspace() or not 33 <= ord(ch) <= 126 for ch in token)):
            raise ValueError("a valid Buffer token is required")
        if not execute and queue_reader is None:
            return {"mode": "preview", **state}
        reader = queue_reader or (lambda key, channel: read_queue(key, channel, config["organization_id"]))
        lead = timedelta(minutes=config["lead_minutes"])
        blocked, last_due = {}, {}
        ordered = sorted(state["entries"], key=lambda e: (e["planned_publish_at"], e["enqueued_at"], e["queue_id"]))
        def save():
            if execute:
                atomic_json(path, state)
        for row in ordered:
            channel = row["channel_id"]
            if row["state"] in {"canceled", "expired"}:
                continue
            with Campaign.open(Path(root), row["campaign_id"]) as campaign:
                release = get_release(campaign, row["release_id"])
                if release["digest"] != row["release_digest"] or not get_approval(campaign, release):
                    row.update(state="approval_required"); blocked[channel] = row; save(); continue
                target = next(t for t in release["targets"] if target_id(t) == row["queue_id"])
                previous = current_dispatch(campaign, target)
                if previous and previous["state"] in {"accepted", "pending", "unknown"}:
                    row["state"] = previous["state"]
                    row["receipt"] = previous
                    if previous["state"] == "accepted":
                        last_due[channel] = max(last_due.get(channel, datetime.min.replace(tzinfo=timezone.utc)), parse_time(row["effective_publish_at"], "effective_publish_at"))
                    else:
                        blocked[channel] = row
                    save(); continue
                if row["state"] in {"dispatching", "unknown", "reconciliation_required"} and previous is None:
                    # dispatch writes its pending ledger before calling the sender.
                    # With no ledger, a crash happened before any network attempt.
                    row.update(state="waiting", next_check_at=None)
                if previous and previous["state"] == "rejected":
                    retryable = "LimitReachedError" in previous.get("detail", "") or bool(previous.get("reconciled_at"))
                    if not retryable:
                        row.update(state="rejected_permanent", receipt=previous, next_check_at=None)
                        save();continue
                if row["state"] == "accepted":
                    row.update(state="reconciliation_required");blocked[channel] = row;save();continue
                planned = parse_time(row["planned_publish_at"], "planned_publish_at")
                due = parse_time(row["effective_publish_at"], "effective_publish_at")
                if config["not_before"] and due < parse_time(config["not_before"], "not_before"):
                    row.update(state="before_rollout");blocked[channel] = row;save();continue
                if channel in blocked:
                    row.update(state="waiting_for_predecessor")
                    if blocked[channel].get("capacity_delayed") and row["allow_time_shift"]:
                        row["capacity_delayed"] = True
                    save();continue
                if now < planned-lead:
                    row.update(state="waiting");blocked[channel] = row;save();continue
                if now >= planned and not row["capacity_delayed"]:
                    row.update(state="expired", detail="Original slot passed without a recorded capacity delay; new approval required")
                    save();continue
                if row.get("next_check_at") and now < parse_time(row["next_check_at"], "next_check_at"):
                    blocked[channel] = row;continue
                try:
                    posts = _snapshot(reader, token, channel)
                except (ValueError, BufferError, OSError):
                    row.update(state="queue_unavailable", next_check_at=(now+timedelta(minutes=1)).isoformat())
                    blocked[channel] = row;save();continue
                # Reserve accepted local receipts missing from a possibly stale API snapshot.
                visible = {p["id"] for p in posts}
                for other in state["entries"]:
                    if other["channel_id"] != channel or other["state"] != "accepted":
                        continue
                    receipt = other.get("receipt", {}).get("buffer_post", {})
                    oid = receipt.get("id")
                    odue = parse_time(other["effective_publish_at"], "effective_publish_at")
                    if oid and oid not in visible and odue > now:
                        posts.append({"id": oid, "dueAt": odue.isoformat()});visible.add(oid)
                row["observed_queue_count"] = len(posts)
                row["queue_checked_at"] = now.isoformat()
                if len(posts) >= config["capacity"]:
                    times = [parse_time(p["dueAt"], "dueAt") for p in posts if p.get("dueAt")]
                    future = [t for t in times if t > now]
                    first = min(future) if future else now+timedelta(minutes=1)
                    row.update(state="waiting_capacity", capacity_delayed=True,
                               next_check_at=min(first, now+timedelta(minutes=1)).isoformat())
                    if row["allow_time_shift"] and first + lead > planned:
                        row["effective_publish_at"] = max(planned, first+lead).isoformat()
                    blocked[channel] = row;save();continue
                due = planned  # Keep the original time when its full lead window remains.
                if row["capacity_delayed"] and now + lead > planned:
                    if not row["allow_time_shift"]:
                        row.update(state="expired", detail="Capacity delay needs a new approved time");save();continue
                    due = now+lead
                prior = last_due.get(channel)
                if prior and due < prior:
                    if row["allow_time_shift"] and row["capacity_delayed"]:
                        due = max(prior, now+lead)
                    else:
                        row.update(state="order_conflict");blocked[channel] = row;save();continue
                effective = dict(target, publish_at=due.isoformat())
                row["effective_publish_at"] = due.isoformat()
                row["request"] = make_payload(effective)
                if not execute:
                    row["state"] = "ready";last_due[channel] = due;continue
                try:
                    verify_media(target)
                    hosted_verifier(target)
                except (ValueError, OSError):
                    row.update(state="media_unverified", next_check_at=(now+timedelta(minutes=1)).isoformat())
                    blocked[channel] = row;save();continue
                if not clock_injected:
                    # Network reads/media verification can consume the original lead window.
                    # Only explicitly capacity-delayed entries may receive a new time.
                    dispatch_now = _now()
                    if row["capacity_delayed"] and dispatch_now + lead > due and row["allow_time_shift"]:
                        due = max(dispatch_now + lead, last_due.get(channel, dispatch_now))
                        row["effective_publish_at"] = due.isoformat()
                        row["request"] = make_payload(dict(target, publish_at=due.isoformat()))
                    elif dispatch_now >= due:
                        row.update(state="expired", detail="Publication time passed during preflight; no submission attempted")
                        save();continue
                # Durable entry before the network call; dispatch also persists pending first.
                row.update(state="dispatching", next_check_at=None)
                save()
                try:
                    receipt = dispatch(campaign, release, target, row["request"], previous, token, sender)
                except Exception:
                    row.update(state="unknown", detail="Interrupted dispatch; reconcile original target before retry")
                    blocked[channel] = row;save();continue
                row.update(state=receipt["state"], receipt=receipt)
                if receipt["state"] == "accepted":
                    last_due[channel] = due
                else:
                    row["next_check_at"] = (now+timedelta(minutes=1)).isoformat()
                    if receipt["state"] == "rejected":
                        if "LimitReachedError" in receipt.get("detail", ""):
                            row["capacity_delayed"] = True
                        else:
                            row.update(state="rejected_permanent", next_check_at=None)
                    if row["state"] != "rejected_permanent":
                        blocked[channel] = row
                save()
        state["last_tick_at"] = now.isoformat()
        save()
        return {"mode": "executed" if execute else "preview", **state}
