"""Local campaign storage. Writers hold a campaign lock and replace the index atomically."""

from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import math
import os
from pathlib import Path
import re
import tempfile
import unicodedata
from uuid import uuid4


SAFE_ID = re.compile(r"[a-z0-9][a-z0-9-]{0,95}\Z")


def timestamp():
    return datetime.now(timezone.utc).isoformat()


def parse_time(value, label):
    if not isinstance(value, str) or "T" not in value or value.endswith("-00:00"):
        raise ValueError(f"{label} requires an ISO 8601 date and time with timezone")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if parsed.utcoffset() is not None:
            return parsed.astimezone(timezone.utc)
    except (ValueError, OverflowError):
        pass
    raise ValueError(f"{label} requires an ISO 8601 date and time with timezone")


def text(value, label):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{label} requires nonempty text")
    return value


def objects(value, label, *, empty=False):
    if not isinstance(value, list) or (not empty and not value) or not all(isinstance(item, dict) for item in value):
        raise ValueError(f"{label} requires {'an' if empty else 'a nonempty'} array of objects")
    return value


def fields(value, label, allowed):
    if not isinstance(value, dict):
        raise ValueError(f"{label} requires an object")
    unknown = value.keys() - set(allowed)
    if unknown:
        raise ValueError(f"{label} contains unknown fields: {', '.join(sorted(unknown))}")
    return value


def number(value, label):
    if type(value) not in (int, float):
        raise ValueError(f"{label} requires a finite number")
    try:
        if math.isfinite(value):
            return value
    except OverflowError:
        pass
    raise ValueError(f"{label} requires a finite number")


def validated_id(value, label):
    if not isinstance(value, str) or not SAFE_ID.fullmatch(value):
        raise ValueError(f"{label} must use lowercase letters, digits, and hyphens")
    return value


def unique_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate JSON field {key!r}")
        result[key] = value
    return result


def invalid_constant(value):
    raise ValueError(f"invalid JSON constant {value}")


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"), object_pairs_hook=unique_keys,
                      parse_constant=invalid_constant)


def digest(value):
    raw = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def file_digest(path):
    with Path(path).open("rb") as file:
        sha = hashlib.sha256()
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            sha.update(chunk)
        return sha.hexdigest()


def atomic_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as scratch:
        temp = Path(scratch.name)
        try:
            json.dump(value, scratch, ensure_ascii=False, indent=2, allow_nan=False)
            scratch.write("\n")
            scratch.flush()
            os.fsync(scratch.fileno())
            scratch.close()
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)


@contextmanager
def lock(path):
    with path.open("a+b") as file:
        fcntl.flock(file.fileno(), fcntl.LOCK_EX)
        yield


def new_id(topic):
    ascii_topic = unicodedata.normalize("NFKD", topic).encode("ascii", "ignore").decode("ascii").lower()
    stem = re.sub(r"[^a-z0-9]+", "-", ascii_topic).strip("-")[:45].strip("-")
    return f"{stem or 'campaign'}-{uuid4().hex[:12]}"


class Campaign:
    def __init__(self, path):
        self.path = path
        self.index = read_json(path / "index.json")

    @classmethod
    def create(cls, root, campaign_id, origin, source, brief):
        root.mkdir(parents=True, exist_ok=True)
        validated_id(campaign_id, "campaign ID")
        path = root / campaign_id
        with lock(root / ".lock"):
            if path.exists():
                raise ValueError(f"campaign already exists: {campaign_id}")
            with tempfile.TemporaryDirectory(prefix=".new-", dir=root) as temp:
                draft = Path(temp)
                (draft / ".lock").touch()
                index = {
                    "schema_version": 1, "campaign_id": campaign_id, "origin": origin,
                    "created_at": timestamp(), "records": {},
                }
                atomic_json(draft / "index.json", index)
                campaign = cls(draft)
                campaign.record("intake", source)
                campaign.record("brief", brief)
                draft.rename(path)
        return cls(path)

    @classmethod
    @contextmanager
    def open(cls, root, campaign_id):
        path = root / validated_id(campaign_id, "campaign ID")
        if not (path / "index.json").is_file():
            raise ValueError(f"campaign not found: {campaign_id}")
        with lock(path / ".lock"):
            yield cls(path)

    def current_ref(self, kind):
        return self.index["records"].get(kind)

    def current(self, kind, *, required=True):
        ref = self.current_ref(kind)
        if ref:
            return read_json(self.path / ref)
        if required:
            raise ValueError(f"campaign does not have a {kind} record yet")
        return None

    def record(self, kind, data):
        history = self.path / "history"
        history.mkdir(exist_ok=True)
        previous = sorted(history.glob(f"{kind}.v*.json"))
        number = int(previous[-1].stem.rsplit(".v", 1)[1]) + 1 if previous else 1
        path = history / f"{kind}.v{number:06d}.json"
        record = {"revision": number, "recorded_at": timestamp(), "data": data}
        atomic_json(path, record)
        self.index["records"][kind] = str(path.relative_to(self.path))
        self.index["updated_at"] = record["recorded_at"]
        atomic_json(self.path / "index.json", self.index)
        return record
