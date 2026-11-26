"""Local, review-aware intake for user-provided Discovery analytics snapshots.

This module reads only local files. It does not connect to Discovery or any
external service. Screenshot/PDF transcriptions are accepted only when a human
reviewer binds them to the exact source bytes with SHA-256.
"""

from __future__ import annotations

import csv
import hashlib
import json
import math
import re
import shutil
import subprocess
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

METRIC_FIELDS = ("section", "key", "label", "value", "period")
DASHBOARD_COLUMNS = METRIC_FIELDS
IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp", ".heic", ".tif", ".tiff"}
MAX_SOURCE_BYTES = 25 * 1024 * 1024
MAX_TRANSCRIPTION_BYTES = 2 * 1024 * 1024
MAX_PDF_TEXT_BYTES = 2 * 1024 * 1024
PDF_TIMEOUT_SECONDS = 15

MISSING_SOURCE_CONTEXT = ("capture_time", "filters", "metric_definitions", "units")
UNKNOWN_AREA = [
    "the snapshot capture time when it is not embedded in the source",
    "audience demand, consent, and campaign objective",
    "content performance, reach, or conversion outcomes",
    "the cause of any operational count",
    "which publishing channel or time will perform best",
]


def _utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _source_type(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix == ".csv":
        return "csv"
    if suffix == ".json":
        return "json"
    if suffix == ".pdf":
        return "pdf"
    if suffix in IMAGE_SUFFIXES:
        return "screenshot"
    return "unknown"


def _unique_object(pairs: Sequence[Tuple[str, Any]]) -> Dict[str, Any]:
    result: Dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate_json_key")
        result[key] = value
    return result


def _reject_constant(_value: str) -> None:
    raise ValueError("nonfinite_json_number")


def _load_json(path: Path, maximum: int) -> Any:
    size = path.stat().st_size
    if size > maximum:
        raise ValueError("json_too_large")
    return json.loads(
        path.read_text(encoding="utf-8-sig"),
        object_pairs_hook=_unique_object,
        parse_constant=_reject_constant,
    )


def _as_number(value: Any) -> Optional[Any]:
    """Return a finite int/float, or None for unsupported numeric input."""
    if type(value) is bool or value is None:
        return None
    if type(value) is int:
        return value
    if type(value) is float:
        return value if math.isfinite(value) else None
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return None
        try:
            decimal = Decimal(text)
        except InvalidOperation:
            return None
        if not decimal.is_finite():
            return None
        if decimal == decimal.to_integral_value():
            return int(decimal)
        number = float(decimal)
        return number if math.isfinite(number) else None
    return None


def _add_missing(result: Dict[str, Any], field: str) -> None:
    if field not in result["missing_context"]:
        result["missing_context"].append(field)


def _mark_review(result: Dict[str, Any], reason: Optional[str] = None) -> None:
    result["needs_review"] = True
    result["status"] = "needs_review"
    if reason and reason not in result["warnings"]:
        result["warnings"].append(reason)


def _base_result(path: Path, source_type: str, digest: str) -> Dict[str, Any]:
    return {
        "status": "ready",
        "needs_review": False,
        "source_path": str(path),
        "source_sha256": digest,
        "received_at": _utc_now(),
        "source_type": source_type,
        "metrics": [],
        "missing_context": list(MISSING_SOURCE_CONTEXT),
        "warnings": [],
        "review": None,
        "context": {"capture_time": None, "timezone": None, "filters_supplied": False},
    }


def _capture_context(payload: Any, result: Dict[str, Any]) -> None:
    if not isinstance(payload, dict):
        return
    context = payload.get("context")
    if not isinstance(context, dict):
        context = payload
    captured_at = context.get("captured_at")
    if isinstance(captured_at, str) and captured_at.strip():
        try:
            parsed = datetime.fromisoformat(captured_at.strip().replace("Z", "+00:00"))
        except ValueError:
            _add_missing(result, "capture_time")
            if "capture_time_invalid" not in result["warnings"]:
                result["warnings"].append("capture_time_invalid")
        else:
            if parsed.utcoffset() is None:
                _add_missing(result, "capture_time")
                if "capture_time_timezone_missing" not in result["warnings"]:
                    result["warnings"].append("capture_time_timezone_missing")
            else:
                result["context"]["capture_time"] = parsed.isoformat()
                result["missing_context"] = [field for field in result["missing_context"] if field != "capture_time"]
    timezone_name = context.get("timezone")
    if isinstance(timezone_name, str) and timezone_name.strip() and len(timezone_name.strip()) <= 80:
        result["context"]["timezone"] = timezone_name.strip()
    # Do not copy arbitrary filter contents into the handoff; only indicate that
    # reviewed filter context was supplied so Marketing can ask for a safe summary.
    if "filters" in context:
        result["context"]["filters_supplied"] = True
        # Filter values are not copied because they may identify records; their
        # reviewable summary must be supplied separately if analysis depends on it.
        if "filter_details_not_copied" not in result["warnings"]:
            result["warnings"].append("filter_details_not_copied")


def _normalize_metrics(raw_metrics: Any, result: Dict[str, Any]) -> List[Dict[str, Any]]:
    if not isinstance(raw_metrics, list):
        _add_missing(result, "metrics")
        _mark_review(result, "metrics_not_a_list")
        return []

    normalized: List[Dict[str, Any]] = []
    for index, raw in enumerate(raw_metrics):
        if not isinstance(raw, dict):
            _add_missing(result, "metrics[{}]".format(index))
            _mark_review(result, "metric_row_invalid")
            continue

        metric: Dict[str, Any] = {}
        invalid = False
        for field in ("section", "key", "label", "period"):
            value = raw.get(field)
            if not isinstance(value, str) or not value.strip() or len(value.strip()) > 200:
                _add_missing(result, "metrics[{}].{}".format(index, field))
                invalid = True
            else:
                metric[field] = value.strip()
        value = _as_number(raw.get("value"))
        if value is None:
            _add_missing(result, "metrics[{}].value".format(index))
            invalid = True
        else:
            metric["value"] = value
        # This exact projection deliberately drops IDs, contact details, and
        # any unexpected source/transcript fields from normalized metrics.
        if invalid:
            _mark_review(result, "metric_row_incomplete")
            continue
        normalized.append({field: metric[field] for field in METRIC_FIELDS})

    if not normalized:
        _add_missing(result, "metrics")
        _mark_review(result, "no_valid_metrics")
    return normalized


def _metric_payload(payload: Any) -> Tuple[Any, Any]:
    if isinstance(payload, list):
        return payload, None
    if isinstance(payload, dict):
        return payload.get("metrics"), payload
    return None, None


def _read_csv(path: Path, result: Dict[str, Any]) -> None:
    try:
        with path.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            columns = reader.fieldnames or []
            normalized_columns = [column.strip() if isinstance(column, str) else "" for column in columns]
            if len(set(normalized_columns)) != len(normalized_columns):
                _mark_review(result, "duplicate_csv_columns")
                _add_missing(result, "csv.columns_unique")
                return
            for field in DASHBOARD_COLUMNS:
                if field not in normalized_columns:
                    _add_missing(result, "csv.columns.{}".format(field))
            if any(field not in normalized_columns for field in DASHBOARD_COLUMNS):
                _mark_review(result, "dashboard_columns_missing")
                return

            if any(column not in DASHBOARD_COLUMNS for column in normalized_columns):
                # Unknown columns (including any record-level data) are ignored.
                result["warnings"].append("unrecognized_csv_columns_ignored")
            raw_metrics = []
            for row in reader:
                # Read only the five approved aggregate columns; never copy extras.
                raw_metrics.append({field: row.get(field) for field in DASHBOARD_COLUMNS})
    except (OSError, UnicodeError, csv.Error):
        _add_missing(result, "csv.readable_dashboard_rows")
        _mark_review(result, "csv_read_failed")
        return
    result["metrics"] = _normalize_metrics(raw_metrics, result)


def _read_json_source(path: Path, result: Dict[str, Any]) -> None:
    try:
        payload = _load_json(path, MAX_SOURCE_BYTES)
    except (OSError, UnicodeError, ValueError, json.JSONDecodeError):
        _add_missing(result, "json.metrics")
        _mark_review(result, "json_read_failed")
        return
    raw_metrics, metadata = _metric_payload(payload)
    _capture_context(metadata, result)
    result["metrics"] = _normalize_metrics(raw_metrics, result)
    if isinstance(payload, dict) and isinstance(raw_metrics, list):
        if any(isinstance(row, dict) and set(row) - set(METRIC_FIELDS) for row in raw_metrics):
            result["warnings"].append("unrecognized_metric_fields_ignored")


def _valid_reviewed_at(value: Any) -> Optional[str]:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.utcoffset() is None:
        return None
    return parsed.isoformat()


def _read_transcription(transcription: Optional[Path], source_hash: str, result: Dict[str, Any]) -> bool:
    if transcription is None:
        for field in ("transcription", "transcription.source_sha256", "transcription.reviewer", "transcription.reviewed_at", "transcription.metrics"):
            _add_missing(result, field)
        _mark_review(result, "reviewed_transcription_required")
        return False

    transcription = Path(transcription)
    try:
        payload = _load_json(transcription, MAX_TRANSCRIPTION_BYTES)
    except (OSError, UnicodeError, ValueError, json.JSONDecodeError):
        _add_missing(result, "transcription.readable_json")
        _mark_review(result, "transcription_read_failed")
        return False
    if not isinstance(payload, dict):
        _add_missing(result, "transcription.object")
        _mark_review(result, "transcription_invalid")
        return False

    bound_hash = payload.get("source_sha256")
    if not isinstance(bound_hash, str) or bound_hash.lower() != source_hash:
        _add_missing(result, "transcription.source_sha256")
        _mark_review(result, "transcription_source_hash_mismatch")
        return False

    reviewer = payload.get("reviewer")
    reviewed_at = _valid_reviewed_at(payload.get("reviewed_at"))
    if not isinstance(reviewer, str) or not reviewer.strip():
        _add_missing(result, "transcription.reviewer")
    if reviewed_at is None:
        _add_missing(result, "transcription.reviewed_at")
    if not isinstance(reviewer, str) or not reviewer.strip() or reviewed_at is None:
        _mark_review(result, "transcription_review_metadata_missing")
        return False

    _capture_context(payload, result)
    result["review"] = {
        "reviewer": reviewer.strip()[:120],
        "reviewed_at": reviewed_at,
        "source_sha256": source_hash,
    }
    result["metrics"] = _normalize_metrics(payload.get("metrics"), result)
    return not result["needs_review"]


def _pdf_text(path: Path) -> Optional[str]:
    executable = shutil.which("pdftotext")
    if not executable:
        return None
    completed = subprocess.run(
        [executable, "-layout", str(path.resolve()), "-"],
        check=False,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=PDF_TIMEOUT_SECONDS,
    )
    if completed.returncode != 0:
        raise ValueError("pdftotext_failed")
    if len(completed.stdout.encode("utf-8")) > MAX_PDF_TEXT_BYTES:
        raise ValueError("pdf_text_too_large")
    return completed.stdout


def _pdf_key(label: str) -> str:
    key = re.sub(r"[^a-z0-9]+", "_", label.casefold()).strip("_")
    return key[:120] or "unknown_metric"


def _read_pdf_without_transcript(path: Path, result: Dict[str, Any]) -> None:
    try:
        text = _pdf_text(path)
    except (OSError, subprocess.SubprocessError, ValueError):
        text = None
    if text is None:
        _add_missing(result, "pdftotext_or_reviewed_transcription")
        _mark_review(result, "pdf_text_unavailable")
        return

    raw_metrics = []
    for index, line in enumerate(text.replace("\f", "\n").splitlines()):
        if "|" not in line:
            continue
        fields = [part.strip() for part in line.split("|")]
        if len(fields) != 4:
            continue
        section, label, raw_value, period = fields
        value = _as_number(raw_value)
        if not section or not label or not period or value is None:
            continue
        raw_metrics.append({
            "section": section,
            "key": _pdf_key(label),
            "label": label,
            "value": value,
            "period": period,
        })
    if raw_metrics:
        result["metrics"] = _normalize_metrics(raw_metrics, result)
        _add_missing(result, "metric_keys")
        result["warnings"].append("pdf_metric_keys_derived_from_labels")
        _mark_review(result, "pdf_metrics_require_key_confirmation")
    else:
        _add_missing(result, "pdf.metrics")
        _mark_review(result, "pdf_metrics_not_found")


def load_source(path: Path, transcription: Optional[Path] = None) -> Dict[str, Any]:
    """Parse a local aggregate export, or a reviewed transcript bound to a source.

    CSV is limited to the Discovery dashboard's aggregate columns. JSON accepts
    either a list of metric objects or an object containing ``metrics``. A PDF
    uses a human-reviewed JSON transcript when supplied; otherwise local
    ``pdftotext`` may extract rows, but derived metric keys remain review-bound.
    Screenshots require a reviewed transcript JSON and never invoke OCR here.
    """
    source_path = Path(path)
    if not source_path.is_file():
        raise ValueError("source_path_must_be_a_readable_file")
    try:
        source_size = source_path.stat().st_size
        digest = _sha256(source_path)
    except OSError:
        raise ValueError("source_path_must_be_a_readable_file") from None

    source_type = _source_type(source_path)
    result = _base_result(source_path, source_type, digest)
    if source_size > MAX_SOURCE_BYTES:
        _add_missing(result, "source.size_within_limit")
        _mark_review(result, "source_too_large")
        return result

    if source_type == "csv":
        _read_csv(source_path, result)
    elif source_type == "json":
        _read_json_source(source_path, result)
    elif source_type == "screenshot":
        _read_transcription(transcription, digest, result)
    elif source_type == "pdf":
        if transcription is not None:
            _read_transcription(transcription, digest, result)
        else:
            _read_pdf_without_transcript(source_path, result)
    else:
        _add_missing(result, "supported_source_type")
        _mark_review(result, "unsupported_source_type")

    return result


def _normalized_key(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    return re.sub(r"[^a-z0-9]+", "", value.casefold())


def _valid_summary_metrics(summary: Any) -> List[Dict[str, Any]]:
    if isinstance(summary, list):
        raw_metrics = summary
    elif isinstance(summary, dict):
        raw_metrics = summary.get("metrics", [])
    else:
        return []
    if not isinstance(raw_metrics, list):
        return []
    valid = []
    for item in raw_metrics:
        if not isinstance(item, dict):
            continue
        value = _as_number(item.get("value"))
        if value is None:
            continue
        metric = {}
        for field in METRIC_FIELDS:
            if field == "value":
                metric[field] = value
            else:
                field_value = item.get(field)
                if not isinstance(field_value, str):
                    break
                metric[field] = field_value.strip()
        if len(metric) == len(METRIC_FIELDS) and all(metric[field] for field in ("section", "key", "label", "period")):
            valid.append(metric)
    return valid


def _broad_fallback(summary: Any, metrics: List[Dict[str, Any]]) -> Dict[str, Any]:
    review_required = not isinstance(summary, dict) or bool(summary.get("needs_review"))
    if review_required:
        rationale = "The supplied snapshot is incomplete or still needs review, so no metric is used to narrow a content recommendation."
        status = "needs_review"
    else:
        rationale = (
            "The available Discovery data describes operational sales activity, not audience demand or content performance. "
            "Use a broad, fact-checked topic only if the user confirms it fits the campaign."
        )
        status = "insufficient_evidence"
    unknown = list(UNKNOWN_AREA)
    if isinstance(summary, dict):
        missing = summary.get("missing_context")
        if isinstance(missing, list):
            unknown.extend("missing source context: {}".format(field) for field in missing if isinstance(field, str))
    return {
        "status": status,
        "focus": "broad_evergreen_content",
        "topic": "Practical trail preparation",
        "title": "Plan your next trail day",
        "action": "needs_review",
        "suggested_action": "Draft a broad, fact-checked planning post from approved Content references; ask the human to confirm its audience, objective, channel, and timing.",
        "rationale": rationale,
        "basis_metrics": [],
        "unknown_area": unknown,
        "confidence": "insufficient_evidence",
        "requires_human_review": True,
    }


def recommend(summary: Any) -> Dict[str, Any]:
    """Suggest a cautious focus from supported metrics, never a success forecast."""
    metrics = _valid_summary_metrics(summary)
    if (
        not isinstance(summary, dict)
        or summary.get("needs_review")
        or summary.get("status") == "needs_review"
        or not metrics
    ):
        return _broad_fallback(summary, metrics)

    overdue = next((
        metric for metric in metrics
        if _normalized_key(metric["key"]) in {"overduetasks", "overdue"}
        or _normalized_key(metric["label"]) in {"overduetasks", "overduefollowuptasks"}
    ), None)
    if overdue is None or overdue["value"] <= 0:
        return _broad_fallback(summary, metrics)

    missing_context = summary.get("missing_context", [])
    unknown = list(UNKNOWN_AREA)
    if isinstance(missing_context, list):
        unknown.extend("missing source context: {}".format(field) for field in missing_context if isinstance(field, str))
    return {
        "status": "proposed",
        "focus": "partner_follow_up_workload",
        "topic": "Clear next steps after a partner conversation",
        "title": "Give every partner conversation a clear next step",
        "action": "internal_review",
        "suggested_action": "Ask Sales to review the overdue follow-up workload before increasing outreach; treat any related public post as a hypothesis for Marketing review.",
        "rationale": (
            "The supplied snapshot reports {} overdue follow-up tasks for period '{}'. "
            "This supports an internal workload review, not a claim about audience interest or post success."
        ).format(overdue["value"], overdue["period"]),
        "basis_metrics": [{field: overdue[field] for field in METRIC_FIELDS}],
        "unknown_area": unknown,
        "confidence": "directional_operational_signal",
        "requires_human_review": True,
    }
