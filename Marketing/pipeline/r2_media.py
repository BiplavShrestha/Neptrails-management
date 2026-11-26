"""Upload one human-approved campaign photo to a separate public Cloudflare R2 bucket.

The signed S3 PutObject request uses only the Python standard library. Nothing is
uploaded without an exact approval record and the explicit --execute flag.
"""

import argparse
from datetime import datetime, timezone
import hashlib
import hmac
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
import stat
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import Request, build_opener

from buffer_publish import NoRedirect, public_url
from releases import current_evaluation
from store import Campaign, fields, parse_time, read_json, timestamp, validated_id


MARKETING_ROOT = Path(__file__).resolve().parents[1]
CONFIG_FILE = ".env.r2.local"
CONFIG_KEYS = (
    "R2_MEDIA_ACCOUNT_ID", "R2_MEDIA_ACCESS_KEY_ID", "R2_MEDIA_SECRET_ACCESS_KEY",
    "R2_MEDIA_BUCKET", "R2_MEDIA_PUBLIC_BASE_URL",
)
MAX_CONFIG_BYTES = 4096
MAX_IMAGE_BYTES = 25 * 1024 * 1024
MIME = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}
EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()


def _private_assignments(path):
    try:
        fd = os.open(str(path), os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0))
    except FileNotFoundError:
        return {}
    except OSError:
        raise ValueError("Cannot open private Marketing/.env.r2.local") from None
    with os.fdopen(fd, "rb") as stream:
        metadata = os.fstat(stream.fileno())
        if not stat.S_ISREG(metadata.st_mode):
            raise ValueError("Marketing/.env.r2.local must be a regular file")
        if hasattr(os, "getuid") and metadata.st_uid != os.getuid():
            raise ValueError("Marketing/.env.r2.local must belong to the current user")
        if stat.S_IMODE(metadata.st_mode) & 0o077:
            raise ValueError("Marketing/.env.r2.local must be private (chmod 600)")
        raw = stream.read(MAX_CONFIG_BYTES + 1)
    if len(raw) > MAX_CONFIG_BYTES:
        raise ValueError("Marketing/.env.r2.local is too large")
    try:
        lines = raw.decode("ascii").splitlines()
    except UnicodeDecodeError:
        raise ValueError("Marketing/.env.r2.local must contain ASCII assignments") from None
    values = {}
    for line in lines:
        if not line or line.startswith("#"):
            continue
        if "=" not in line:
            raise ValueError("Marketing/.env.r2.local needs unquoted NAME=value lines")
        name, value = line.split("=", 1)
        if name not in CONFIG_KEYS or name in values or not value or value != value.strip():
            raise ValueError("Marketing/.env.r2.local has an invalid, duplicate, or empty assignment")
        values[name] = value
    return values


def load_config(marketing_root=MARKETING_ROOT, *, environ=None):
    """Read only the dedicated private Marketing R2 configuration; never return it to CLI output."""
    values = _private_assignments(Path(marketing_root) / CONFIG_FILE)
    environment = os.environ if environ is None else environ
    values.update({key: environment[key] for key in CONFIG_KEYS if key in environment})
    missing = [key for key in CONFIG_KEYS if not values.get(key)]
    if missing:
        raise ValueError("Missing R2 media configuration: " + ", ".join(missing))
    account = values["R2_MEDIA_ACCOUNT_ID"]
    bucket = values["R2_MEDIA_BUCKET"]
    if not re.fullmatch(r"[a-fA-F0-9]{32}", account):
        raise ValueError("R2_MEDIA_ACCOUNT_ID must be the 32-character Cloudflare account ID")
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,61}[a-z0-9]", bucket):
        raise ValueError("R2_MEDIA_BUCKET must be a valid R2 bucket name")
    if "marketing" not in bucket or "discovery" in bucket:
        raise ValueError("R2_MEDIA_BUCKET must name a separate marketing bucket, never Discovery storage")
    for key in ("R2_MEDIA_ACCESS_KEY_ID", "R2_MEDIA_SECRET_ACCESS_KEY"):
        if not re.fullmatch(r"[A-Za-z0-9/+=_.-]{8,256}", values[key]):
            raise ValueError(f"{key} contains invalid credential characters")
    base = values["R2_MEDIA_PUBLIC_BASE_URL"].rstrip("/")
    public_url(base + "/sample.png", "R2_MEDIA_PUBLIC_BASE_URL")
    parsed = urlsplit(base)
    if parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        raise ValueError("R2_MEDIA_PUBLIC_BASE_URL must be the root of a public custom domain")
    if parsed.hostname.endswith((".r2.dev", ".r2.cloudflarestorage.com")):
        raise ValueError("R2_MEDIA_PUBLIC_BASE_URL must be a production public custom domain")
    values["R2_MEDIA_PUBLIC_BASE_URL"] = base
    return values


def selected_photo(campaign, asset_id):
    """Require a current, completed, reviewed Instagram Feed or Story photo."""
    evaluation = current_evaluation(campaign)
    assets = {item["asset_id"]: item for item in campaign.current("batch")["data"]["assets"]}
    asset = assets.get(asset_id)
    if asset is None or asset.get("media_type") != "photo":
        raise ValueError("Choose a completed photo from the current batch")
    reviewed = [item for group in evaluation["groups"]
                if group["platform"] == "instagram" and group["post_format"] in {"feed", "story"}
                for item in group["assets"] if item["asset_id"] == asset_id and item["state"] == "reviewed"]
    if len(reviewed) != 1:
        raise ValueError("The selected photo needs one current completed Instagram Feed or Story review")
    return asset


def image_payload(asset):
    path = Path(asset["path"])
    if path.is_symlink() or not path.is_file() or path.suffix.lower() not in MIME:
        raise ValueError("Selected photo must be a regular PNG or JPEG export")
    with path.open("rb") as stream:
        payload = stream.read(MAX_IMAGE_BYTES + 1)
    if not payload or len(payload) > MAX_IMAGE_BYTES:
        raise ValueError("Selected photo must be between 1 byte and 25 MiB")
    mime = MIME[path.suffix.lower()]
    if not ((mime == "image/png" and payload.startswith(b"\x89PNG\r\n\x1a\n")) or
            (mime == "image/jpeg" and payload.startswith(b"\xff\xd8\xff"))):
        raise ValueError("Selected photo bytes do not match its extension")
    checksum = hashlib.sha256(payload).hexdigest()
    if checksum != asset["sha256"]:
        raise ValueError("Selected photo changed after Content attachment; attach and review again")
    return payload, mime


def approval_template(campaign, asset_id):
    asset = selected_photo(campaign, asset_id)
    return {"campaign_id": campaign.index["campaign_id"], "asset_id": asset_id,
            "asset_sha256": asset["sha256"], "decision": "approved_for_public_media_upload",
            "approved_by": "", "approved_at": ""}


def check_approval(campaign, approval):
    fields(approval, "media approval", ("campaign_id", "asset_id", "asset_sha256", "decision",
                                "approved_by", "approved_at"))
    if approval.get("campaign_id") != campaign.index["campaign_id"]:
        raise ValueError("Media approval campaign does not match")
    asset_id = approval.get("asset_id")
    if not isinstance(asset_id, str):
        raise ValueError("Media approval needs an asset ID")
    asset = selected_photo(campaign, asset_id)
    if approval.get("asset_sha256") != asset["sha256"]:
        raise ValueError("Media approval does not match the exact selected photo bytes")
    if approval.get("decision") != "approved_for_public_media_upload":
        raise ValueError("Media approval must explicitly authorize public upload")
    if not isinstance(approval.get("approved_by"), str) or not approval["approved_by"].strip():
        raise ValueError("Media approval needs the named human approver")
    approved_at = parse_time(approval.get("approved_at"), "approved_at")
    if approved_at > datetime.now(timezone.utc):
        raise ValueError("Media approval cannot be in the future")
    return asset


def object_key(campaign_id, asset):
    validated_id(campaign_id, "campaign ID")
    return f"campaigns/{campaign_id}/{asset['sha256']}{Path(asset['path']).suffix.lower()}"


def public_media_url(config, key):
    return config["R2_MEDIA_PUBLIC_BASE_URL"] + "/" + quote(key, safe="/")


def sigv4_authorization(access_key, secret_key, host, uri, headers, payload_sha256, when, *, region="auto"):
    """AWS S3 SigV4 header signing for one request with a single signed payload."""
    amz_date = when.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    date = amz_date[:8]
    signed = {name.lower(): " ".join(value.strip().split()) for name, value in headers.items()}
    signed.update({"host": host, "x-amz-content-sha256": payload_sha256, "x-amz-date": amz_date})
    names = sorted(signed)
    canonical_headers = "".join(f"{name}:{signed[name]}\n" for name in names)
    signed_names = ";".join(names)
    canonical_request = "\n".join(("PUT", uri, "", canonical_headers, signed_names, payload_sha256))
    scope = f"{date}/{region}/s3/aws4_request"
    to_sign = "\n".join(("AWS4-HMAC-SHA256", amz_date, scope,
                           hashlib.sha256(canonical_request.encode("utf-8")).hexdigest()))
    key = ("AWS4" + secret_key).encode("utf-8")
    for part in (date, region, "s3", "aws4_request"):
        key = hmac.new(key, part.encode("ascii"), hashlib.sha256).digest()
    signature = hmac.new(key, to_sign.encode("utf-8"), hashlib.sha256).hexdigest()
    authorization = (f"AWS4-HMAC-SHA256 Credential={access_key}/{scope},"
                     f"SignedHeaders={signed_names},Signature={signature}")
    return authorization, signed


def put_object(config, key, payload, mime, *, opener=None, when=None):
    """Create once. An existing object is verified by URL instead of overwritten."""
    if opener is None:
        opener = build_opener(NoRedirect()).open
    now = datetime.now(timezone.utc) if when is None else when
    host = config["R2_MEDIA_ACCOUNT_ID"].lower() + ".r2.cloudflarestorage.com"
    uri = "/" + quote(config["R2_MEDIA_BUCKET"], safe="") + "/" + quote(key, safe="/")
    sha = hashlib.sha256(payload).hexdigest()
    authorization, signed = sigv4_authorization(
        config["R2_MEDIA_ACCESS_KEY_ID"], config["R2_MEDIA_SECRET_ACCESS_KEY"], host, uri,
        {"content-type": mime, "if-none-match": "*"}, sha, now)
    request = Request("https://" + host + uri, data=payload,
                      headers={**signed, "Authorization": authorization}, method="PUT")
    try:
        with opener(request, timeout=30) as response:
            status = getattr(response, "status", 200)
            if status not in (200, 201, 204):
                raise ValueError(f"R2 upload returned unexpected HTTP {status}")
            return "created"
    except HTTPError as error:
        code = error.code
        if error.fp is not None:
            error.close()
        if code == 412:
            return "preexisting"
        raise ValueError(f"R2 upload returned HTTP {code}; no public media verification was recorded") from None
    except (URLError, OSError):
        raise ValueError("R2 upload outcome is uncertain; retry the same approved hash-named key") from None


def verify_public_image(url, expected_sha, expected_size, mime, *, opener=None, resolver=socket.getaddrinfo):
    """Fetch the direct public URL without redirects and check type, length, and exact bytes."""
    public_url(url, "public media URL")
    hostname = urlsplit(url).hostname
    try:
        addresses = resolver(hostname, 443, type=socket.SOCK_STREAM)
        if not addresses or any(not ipaddress.ip_address(item[4][0]).is_global for item in addresses):
            raise ValueError("Public media URL must resolve only to public addresses")
        if opener is None:
            opener = build_opener(NoRedirect()).open
        with opener(Request(url, headers={"Accept-Encoding": "identity", "User-Agent": "NepTrailsMediaVerifier/1.0"}, method="GET"), timeout=15) as response:
            content_type = response.headers.get("Content-Type", "").split(";", 1)[0].strip().lower()
            if content_type != mime:
                raise ValueError("Public media Content-Type does not match the selected photo")
            length = response.headers.get("Content-Length")
            if length is not None and int(length) != expected_size:
                raise ValueError("Public media length does not match the selected photo")
            sha = hashlib.sha256()
            remaining = expected_size
            while remaining:
                chunk = response.read(min(256 * 1024, remaining))
                if not chunk:
                    break
                sha.update(chunk)
                remaining -= len(chunk)
            if remaining or response.read(1) or sha.hexdigest() != expected_sha:
                raise ValueError("Public media bytes do not match the selected photo")
    except HTTPError as error:
        code = error.code
        if error.fp is not None:
            error.close()
        raise ValueError(f"Public media URL returned HTTP {code}") from None
    except (URLError, OSError):
        raise ValueError("Public media URL could not be verified") from None
    return True


def upload_approved(campaign, approval, config, *, upload_opener=None, public_opener=None,
                    resolver=socket.getaddrinfo, execute=False):
    asset = check_approval(campaign, approval)
    payload, mime = image_payload(asset)
    key = object_key(campaign.index["campaign_id"], asset)
    url = public_media_url(config, key)
    result = {"campaign_id": campaign.index["campaign_id"], "asset_id": asset["asset_id"],
              "asset_sha256": asset["sha256"], "bucket": config["R2_MEDIA_BUCKET"],
              "key": key, "public_url": url, "content_type": mime,
              "approved_by": approval["approved_by"], "approved_at": approval["approved_at"]}
    if not execute:
        return {**result, "state": "ready_for_explicit_upload", "uploaded": False}
    disposition = put_object(config, key, payload, mime, opener=upload_opener)
    verify_public_image(url, asset["sha256"], len(payload), mime,
                        opener=public_opener, resolver=resolver)
    verified = {**result, "state": "verified_public_media", "upload_disposition": disposition,
                "verified_at": timestamp(), "batch_ref": campaign.current_ref("batch")}
    campaign.record("hosted-media-" + asset["sha256"][:16], verified)
    return verified


def parser():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--campaigns-root", type=Path, default=MARKETING_ROOT / "campaigns")
    cli.add_argument("--marketing-root", type=Path, default=MARKETING_ROOT)
    commands = cli.add_subparsers(dest="command", required=True)
    plan = commands.add_parser("plan", help="print exact-photo approval template; no network")
    plan.add_argument("campaign_id")
    plan.add_argument("asset_id")
    upload = commands.add_parser("upload", help="preview or explicitly upload a human-approved photo")
    upload.add_argument("campaign_id")
    upload.add_argument("--approval-file", type=Path, required=True)
    upload.add_argument("--execute", action="store_true", help="send the approved photo to public R2")
    return cli


def main(argv=None):
    args = parser().parse_args(argv)
    try:
        with Campaign.open(args.campaigns_root, args.campaign_id) as campaign:
            if args.command == "plan":
                result = approval_template(campaign, args.asset_id)
            else:
                approval = read_json(args.approval_file)
                config = load_config(args.marketing_root)
                result = upload_approved(campaign, approval, config, execute=args.execute)
    except (ValueError, FileNotFoundError) as error:
        print(f"R2 media: {error}", file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
