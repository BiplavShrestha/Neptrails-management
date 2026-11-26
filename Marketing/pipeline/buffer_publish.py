"""Pure Buffer GraphQL payload construction and single-attempt transport."""

import hashlib
import ipaddress
import json
from http.client import HTTPException
from pathlib import Path
import socket
from time import monotonic
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from store import fields, parse_time, text


BUFFER_ENDPOINT = "https://api.buffer.com"
MUTATION = """
mutation CreatePost($input: CreatePostInput!) {
  createPost(input: $input) {
    __typename
    ... on PostActionSuccess { post { id status dueAt } }
    ... on MutationError { message }
  }
}
""".strip()
MODES = {"now": "shareNow", "schedule": "customScheduled"}
SERVICES = {
    "bluesky", "facebook", "google", "instagram", "linkedin", "mastodon",
    "pinterest", "substack", "threads", "tiktok", "twitter", "youtube",
}
RESPONSE_LIMIT = 1_048_576


class BufferError(Exception):
    """The API result requires operator review."""

    def __init__(self, message, *, ambiguous=True):
        super().__init__(message)
        self.ambiguous = ambiguous


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def public_url(value, label):
    """Check the URL syntax offline. Buffer must still be able to fetch it."""
    value = text(value, label)
    if any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 or ch == "\\" for ch in value):
        raise ValueError(f"{label} contains whitespace or an invalid character.")
    try:
        parsed = urlsplit(value)
        host = parsed.hostname
        port = parsed.port
    except ValueError:
        raise ValueError(f"{label} is malformed.") from None
    if (parsed.scheme != "https" or not host or port not in (None, 443)
            or parsed.username is not None or parsed.password is not None or parsed.fragment
            or not parsed.path.strip("/")):
        raise ValueError(f"{label} must be a direct public HTTPS file URL without credentials or fragments.")
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        normalized = host.rstrip(".").lower()
        if "." not in normalized or normalized.endswith((".localhost", ".local", ".internal")):
            raise ValueError(f"{label} needs a public hostname.") from None
    else:
        if not ip.is_global:
            raise ValueError(f"{label} needs a public address.")
    return value


def verify_hosted_media(target, *, opener=None, resolver=socket.getaddrinfo):
    """Check the approved URL serves the same bytes as the locally approved file."""
    url = public_url(target["media_url"], "media_url")
    expected_size = Path(target["asset_path"]).stat().st_size
    try:
        addresses = resolver(urlsplit(url).hostname, 443, type=socket.SOCK_STREAM)
        if not addresses or any(not ipaddress.ip_address(item[4][0]).is_global for item in addresses):
            raise ValueError("media_url must resolve only to public addresses")
        if opener is None:
            opener = build_opener(NoRedirect()).open
        request = Request(url, headers={"Accept-Encoding": "identity", "User-Agent": "NepTrailsMediaVerifier/1.0"}, method="GET")
        sha = hashlib.sha256()
        remaining = expected_size
        deadline = monotonic() + 60
        with opener(request, timeout=15) as response:
            while remaining:
                if monotonic() >= deadline:
                    raise ValueError("hosted media verification timed out")
                chunk = response.read1(min(256 * 1024, remaining))
                if not chunk:
                    break
                sha.update(chunk)
                remaining -= len(chunk)
            if remaining or response.read(1) or sha.hexdigest() != target["asset_sha256"]:
                raise ValueError("hosted media bytes do not match the approved asset")
    except HTTPError as error:
        error.close()
        raise ValueError(f"hosted media returned HTTP {error.code}; use a direct public URL") from None
    except (URLError, OSError, HTTPException):
        raise ValueError("hosted media could not be verified; check the direct public URL") from None


def make_payload(target):
    action = target["action"]
    if action not in MODES:
        raise ValueError("action must be now or schedule")
    post = {
        "text": target["caption"], "channelId": target["channel_id"],
        "schedulingType": "automatic", "mode": MODES[action], "needsApproval": False,
    }
    if action == "schedule":
        due = parse_time(target.get("publish_at"), "publish_at")
        post["dueAt"] = due.isoformat(timespec="milliseconds").replace("+00:00", "Z")
    kind = "image" if target["media_type"] == "photo" else "video"
    post["assets"] = [{kind: {"url": public_url(target["media_url"], "media_url")}}]
    if target["platform"] == "instagram":
        service_metadata = target.get("metadata")
        instagram = service_metadata.get("instagram") if isinstance(service_metadata, dict) else None
        expected = {"feed": "post", "story": "story", "reel": "reel"}.get(target["post_format"])
        if (expected is None or not isinstance(instagram, dict)
                or instagram.get("type") != expected
                or type(instagram.get("shouldShareToFeed")) is not bool):
            raise ValueError("Instagram requires matching post type and shouldShareToFeed metadata")
    if "metadata" in target:
        metadata = fields(target["metadata"], "Buffer metadata", SERVICES)
        if len(metadata) != 1:
            raise ValueError("metadata requires exactly one Buffer channel service")
        for name, value in metadata.items():
            platform = {"x": "twitter"}.get(target["platform"], target["platform"])
            if name != platform or not isinstance(value, dict) or "linkAttachment" in value:
                raise ValueError("metadata must match the target platform and omit linkAttachment")
        post["metadata"] = metadata
    if "ai_assisted" in target:
        if type(target["ai_assisted"]) is not bool:
            raise ValueError("ai_assisted must be true or false")
        post["aiAssisted"] = target["ai_assisted"]
    return {"query": MUTATION, "variables": {"input": post}}


def clean_message(value, token):
    if not isinstance(value, str):
        return "No detail returned."
    return " ".join(value.replace(token, "[redacted]").split())[:400]


def send_to_buffer(payload, token, *, opener=None):
    """Submit one POST without redirects or retries, and check its union response."""
    if opener is None:
        opener = build_opener(NoRedirect()).open
    request = Request(
        BUFFER_ENDPOINT,
        data=json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8"),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )
    try:
        with opener(request, timeout=20) as response:
            data = response.read(RESPONSE_LIMIT + 1)
    except HTTPError as error:
        error.close()
        raise BufferError(f"Buffer returned HTTP {error.code}.") from None
    except (URLError, OSError, HTTPException):
        raise BufferError("Buffer did not return a complete response.") from None
    if len(data) > RESPONSE_LIMIT:
        raise BufferError("Buffer returned an oversized response.")
    try:
        body = json.loads(data)
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise BufferError("Buffer returned an unreadable response.") from None
    if not isinstance(body, dict):
        raise BufferError("Buffer returned an unexpected response.")
    if body.get("errors"):
        errors = body["errors"]
        first = errors[0] if isinstance(errors, list) and errors else {}
        detail = clean_message(first.get("message") if isinstance(first, dict) else None, token)
        raise BufferError(f"Buffer GraphQL error: {detail}")
    data = body.get("data")
    result = data.get("createPost") if isinstance(data, dict) else None
    if not isinstance(result, dict):
        raise BufferError("Buffer returned no createPost result.")
    status = result.get("__typename")
    if status == "PostActionSuccess":
        post = result.get("post")
        if isinstance(post, dict) and isinstance(post.get("id"), str) and post["id"]:
            return {key: post.get(key) for key in ("id", "status", "dueAt")}
        raise BufferError("Buffer reported success without a post ID.")
    if isinstance(result.get("message"), str):
        detail = clean_message(result["message"], token)
        definitive = status in {"InvalidInputError", "LimitReachedError", "UnauthorizedError", "NotFoundError"}
        raise BufferError(f"Buffer {status or 'error'}: {detail}", ambiguous=not definitive)
    raise BufferError("Buffer returned an unexpected createPost result.")


