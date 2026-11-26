"""Create only the public marketing R2 bucket and optional custom domain.

Run after putting Cloudflare API credentials in Marketing/.env.cloudflare.local.
No token or private response body is printed.
"""
import json
import os
from pathlib import Path
import re
import stat
import sys
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
NAME = "neptrails-marketing-media"
DOMAIN = "media.neptrails.com"
KEYS = {"CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ZONE_ID"}


def config():
    path = ROOT / ".env.cloudflare.local"
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    with os.fdopen(fd, "r", encoding="ascii") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or stat.S_IMODE(info.st_mode) & 0o077:
            raise ValueError("Cloudflare config must be a private regular file (chmod 600)")
        lines = stream.read(4097)
    if len(lines) > 4096:
        raise ValueError("Cloudflare config is too large")
    values = {}
    for line in lines.splitlines():
        if not line or line.startswith("#"):
            continue
        key, separator, value = line.partition("=")
        if not separator or key not in KEYS or key in values or not value or value != value.strip():
            raise ValueError("Invalid Cloudflare config assignment")
        values[key] = value
    if not re.fullmatch(r"[a-fA-F0-9]{32}", values.get("CLOUDFLARE_ACCOUNT_ID", "")):
        raise ValueError("CLOUDFLARE_ACCOUNT_ID must be 32 hex characters")
    if not re.fullmatch(r"[a-fA-F0-9]{32}", values.get("CLOUDFLARE_ZONE_ID", "")):
        raise ValueError("CLOUDFLARE_ZONE_ID must be 32 hex characters")
    if not values.get("CLOUDFLARE_API_TOKEN"):
        raise ValueError("CLOUDFLARE_API_TOKEN is required")
    return values


def call(method, path, token, body=None):
    data = json.dumps(body).encode() if body is not None else None
    request = Request("https://api.cloudflare.com/client/v4" + path, data=data,
                      headers={"Authorization": "Bearer " + token,
                               "Content-Type": "application/json"}, method=method)
    try:
        with urlopen(request, timeout=20) as response:
            status = response.status
            result = json.load(response)
    except HTTPError as error:
        status = error.code
        error.close()
        return status, None
    if not isinstance(result, dict) or result.get("success") is not True:
        raise ValueError("Cloudflare API did not confirm success")
    return status, result.get("result")


def main():
    values = config()
    account = values["CLOUDFLARE_ACCOUNT_ID"]
    zone = values["CLOUDFLARE_ZONE_ID"]
    token = values["CLOUDFLARE_API_TOKEN"]
    base = f"/accounts/{account}/r2/buckets"
    status, bucket = call("GET", base + "/" + NAME, token)
    if status == 404:
        status, bucket = call("POST", base, token, {"name": NAME})
        if status not in (200, 201):
            raise ValueError(f"Bucket creation failed (HTTP {status}); check R2 Storage Write permission")
        print("Created R2 bucket:", NAME)
    elif status == 200:
        print("R2 bucket already exists:", NAME)
    else:
        raise ValueError(f"Cannot inspect R2 bucket (HTTP {status})")
    path = base + "/" + NAME + "/domains/custom"
    status, domains = call("GET", path, token)
    if status != 200:
        raise ValueError(f"Cannot inspect R2 custom domains (HTTP {status})")
    rows = domains if isinstance(domains, list) else domains.get("domains", []) if isinstance(domains, dict) else []
    if any(isinstance(item, dict) and item.get("domain") == DOMAIN and item.get("enabled") for item in rows):
        print("Public domain already attached:", DOMAIN)
        return
    status, _ = call("POST", path, token, {"domain": DOMAIN, "enabled": True, "zoneId": zone})
    if status not in (200, 201):
        raise ValueError(f"Bucket created, but custom domain attachment failed (HTTP {status})")
    print("Attached public domain:", DOMAIN)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, URLError) as error:
        print("R2 setup:", error, file=sys.stderr)
        raise SystemExit(1)
