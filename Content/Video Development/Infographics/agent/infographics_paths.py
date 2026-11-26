#!/usr/bin/env python3
"""Shared path, asset-verification, and FFmpeg helpers for Infographics scripts.

Keeps Content/Video Development/Infographics/ self-contained while reusing the
unmodified parent Content/Video Development/agent/ helpers and verifying the
four immutable character reference binaries in ../assets/characters/.
"""
import os
from pathlib import Path
import shutil
import sys


ROOT = Path(__file__).resolve().parents[1]
VIDEO_DEV_ROOT = ROOT.parent

_PARENT_AGENT_DIR = str(VIDEO_DEV_ROOT / "agent")
if _PARENT_AGENT_DIR not in sys.path:
    sys.path.append(_PARENT_AGENT_DIR)

from prepare_review import NEPAL_TIME, digest, local_path, save_json, verify_assets  # noqa: E402


def verify_character_assets():
    """Verify the 4 immutable original character binaries in parent Video Development."""
    return verify_assets(VIDEO_DEV_ROOT)


def find_ffmpeg():
    """Locate a free local FFmpeg binary from env, PATH, or local/parent tools."""
    candidates = [os.environ.get("IMAGEIO_FFMPEG_EXE"), shutil.which("ffmpeg")]
    candidates += [
        str(path)
        for path in sorted((ROOT / "agent/tools/python/imageio_ffmpeg/binaries").glob("ffmpeg-*"))
    ]
    candidates += [
        str(path)
        for path in sorted((VIDEO_DEV_ROOT / "agent/tools/python/imageio_ffmpeg/binaries").glob("ffmpeg-*"))
    ]
    for candidate in candidates:
        if candidate and Path(candidate).is_file() and os.access(candidate, os.X_OK):
            return str(Path(candidate).resolve())
    raise ValueError(
        "Free FFmpeg binary missing. Install imageio-ffmpeg into agent/tools/python or set IMAGEIO_FFMPEG_EXE."
    )


def resolve_tools_models_dir():
    """Return local Infographics model directory, falling back to parent Video Development if needed."""
    local_dir = ROOT / "agent/tools/models"
    if local_dir.is_dir():
        return local_dir
    parent_dir = VIDEO_DEV_ROOT / "agent/tools/models"
    if parent_dir.is_dir():
        return parent_dir
    return local_dir


__all__ = [
    "NEPAL_TIME",
    "ROOT",
    "VIDEO_DEV_ROOT",
    "digest",
    "find_ffmpeg",
    "local_path",
    "resolve_tools_models_dir",
    "save_json",
    "verify_assets",
    "verify_character_assets",
]
