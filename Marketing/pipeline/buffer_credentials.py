"""Read a local Buffer credential and verify it with a read-only account query."""

import json
import os
import re
import stat
from http.client import HTTPException
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener

from buffer_publish import BUFFER_ENDPOINT, NoRedirect


TOKEN_NAME = "BUFFER_API_TOKEN"
TOKEN_ASSIGNMENT = re.compile(r"BUFFER_API_TOKEN=([A-Za-z0-9._~+/\-]+={0,2})\Z")
TOKEN_VALUE = re.compile(r"[A-Za-z0-9._~+/\-]+={0,2}\Z")
ACCOUNT_QUERY = "query { account { id } }"
MAX_SECRET_BYTES = 4096
MAX_RESPONSE_BYTES = 65536


def checked_token(value):
    """Accept an opaque Bearer value without interpreting shell syntax."""
    if not isinstance(value, str) or not 1 <= len(value) <= 2048 or not TOKEN_VALUE.fullmatch(value):
        raise ValueError("Buffer token must contain only token-safe characters")
    return value


def load_buffer_token(marketing_root, *, environ=None):
    """Prefer the process environment, then a private Marketing/.env.local file."""
    environment = os.environ if environ is None else environ
    supplied = environment.get(TOKEN_NAME)
    if supplied is not None:
        return checked_token(supplied), "environment"

    path = Path(marketing_root) / ".env.local"
    try:
        descriptor = os.open(
            str(path), os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0))
    except FileNotFoundError:
        return None, "none"
    except OSError:
        raise ValueError("Cannot open private Marketing/.env.local Buffer credential") from None

    with os.fdopen(descriptor, "rb") as stream:
        metadata = os.fstat(stream.fileno())
        if not stat.S_ISREG(metadata.st_mode):
            raise ValueError("Marketing/.env.local must be a regular file")
        if hasattr(os, "getuid") and metadata.st_uid != os.getuid():
            raise ValueError("Marketing/.env.local must belong to the current user")
        if stat.S_IMODE(metadata.st_mode) & 0o077:
            raise ValueError("Marketing/.env.local must be private (chmod 600)")
        raw = stream.read(MAX_SECRET_BYTES + 1)
    if len(raw) > MAX_SECRET_BYTES:
        raise ValueError("Marketing/.env.local is too large")
    try:
        lines = raw.decode("ascii").splitlines()
    except UnicodeDecodeError:
        raise ValueError("Marketing/.env.local must contain one ASCII assignment") from None
    if len(lines) != 1:
        raise ValueError("Marketing/.env.local must contain one BUFFER_API_TOKEN assignment")
    match = TOKEN_ASSIGNMENT.fullmatch(lines[0])
    if not match:
        raise ValueError("Marketing/.env.local must contain one unquoted BUFFER_API_TOKEN assignment")
    return checked_token(match.group(1)), "local_file"


def verify_buffer_account(token, *, opener=None):
    """Authenticate with Buffer's account query; never return account data."""
    token = checked_token(token)
    if opener is None:
        opener = build_opener(NoRedirect()).open
    request = Request(
        BUFFER_ENDPOINT,
        data=json.dumps({"query": ACCOUNT_QUERY}).encode("utf-8"),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json",
                 "Accept": "application/json"},
        method="POST",
    )
    try:
        with opener(request, timeout=15) as response:
            raw = response.read(MAX_RESPONSE_BYTES + 1)
    except HTTPError as error:
        code = error.code
        error.close()
        return {"authenticated": False, "reason": "authorization_failed" if code in (401, 403) else "http_error"}
    except (URLError, OSError, HTTPException):
        return {"authenticated": False, "reason": "network_error"}
    if len(raw) > MAX_RESPONSE_BYTES:
        return {"authenticated": False, "reason": "unexpected_response"}
    try:
        body = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError):
        return {"authenticated": False, "reason": "unexpected_response"}
    if not isinstance(body, dict):
        return {"authenticated": False, "reason": "unexpected_response"}
    if body.get("errors"):
        errors = body["errors"]
        codes = set()
        if isinstance(errors, list):
            for item in errors:
                extensions = item.get("extensions") if isinstance(item, dict) else None
                code = extensions.get("code") if isinstance(extensions, dict) else None
                if isinstance(code, str):
                    codes.add(code)
        reason = "authorization_failed" if codes & {"UNAUTHORIZED", "FORBIDDEN"} else "graphql_error"
        return {"authenticated": False, "reason": reason}
    data = body.get("data")
    account = data.get("account") if isinstance(data, dict) else None
    if isinstance(account, dict) and isinstance(account.get("id"), str) and account["id"]:
        return {"authenticated": True}
    return {"authenticated": False, "reason": "unexpected_response"}
