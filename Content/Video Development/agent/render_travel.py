#!/usr/bin/env python3
"""Render a free local travel montage on macOS; no network or paid services."""

import argparse
from array import array
from datetime import datetime
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import wave

from prepare_review import ROOT, NEPAL_TIME, digest, local_path, prepare, read_json, save_json, verify_assets


def find_ffmpeg():
    candidates = [os.environ.get("IMAGEIO_FFMPEG_EXE"), shutil.which("ffmpeg")]
    candidates += [str(path) for path in sorted((ROOT / "agent/tools/python/imageio_ffmpeg/binaries").glob("ffmpeg-*"))]
    for candidate in candidates:
        if candidate and Path(candidate).is_file() and os.access(candidate, os.X_OK):
            return str(Path(candidate).resolve())
    raise ValueError("Free FFmpeg binary missing. Install imageio-ffmpeg into agent/tools/python or set IMAGEIO_FFMPEG_EXE.")


def inspect_video(ffmpeg, final, output):
    probe = subprocess.run([ffmpeg, "-hide_banner", "-i", str(final)], capture_output=True, text=True)
    (output / "media-info.txt").write_text(probe.stderr, encoding="utf-8")
    match = re.search(r"Duration: (\d+):(\d+):([\d.]+)", probe.stderr)
    if not match:
        raise ValueError("Could not read the MP4 duration.")
    duration = int(match[1]) * 3600 + int(match[2]) * 60 + float(match[3])
    video_line = next(line for line in probe.stderr.splitlines() if "Video:" in line)
    size = re.search(r"\b(\d{3,5})x(\d{3,5})\b", video_line)
    fps = re.search(r"([\d.]+) fps", video_line)
    if not size or not fps:
        raise ValueError("Could not read video dimensions and frame rate.")
    metadata = {"duration_seconds": duration, "width": int(size[1]), "height": int(size[2]),
                "fps": float(fps[1]), "video_codec": re.search(r"Video: (\w+)", video_line)[1],
                "audio_tracks": probe.stderr.count("Audio:"), "video_tracks": probe.stderr.count("Video:")}
    if abs(duration - 15) > 0.034 or metadata["width"] != 1080 or metadata["height"] != 1920 or not metadata["audio_tracks"]:
        raise ValueError("Video dimensions, duration or audio differ from the requested output.")
    print("Verifying decoded video frames and audio...", flush=True)
    decoded = subprocess.run([ffmpeg, "-v", "error", "-i", str(final), "-map", "0:v:0", "-f", "framemd5", "-"], check=True, capture_output=True, text=True)
    frames = [line for line in decoded.stdout.splitlines() if line.strip() and not line.startswith("#")]
    if len(frames) != 450:
        raise ValueError("Expected 450 decoded frames; got " + str(len(frames)))
    metadata["frames_decoded"] = len(frames)
    (output / "decoded-frame-checksums.txt").write_text(decoded.stdout, encoding="utf-8")
    subprocess.run([ffmpeg, "-v", "error", "-i", str(final), "-map", "0:a:0", "-f", "null", "-"], check=True, capture_output=True)
    for index, seconds in enumerate((1.5, 5.5, 9.5, 13.5), 1):
        subprocess.run([ffmpeg, "-v", "error", "-y", "-ss", str(seconds), "-i", str(final), "-frames:v", "1", str(output / ("preview-" + str(index) + ".png"))], check=True, capture_output=True)
    save_json(output / "video-info.json", metadata)
    return metadata


def make_music(path, duration=15, sample_rate=44100):
    """Original 24-note plucked pattern and soft chords, synthesized from sinusoids."""
    frames = int(duration * sample_rate)
    left = array("d", [0.0]) * frames
    right = array("d", [0.0]) * frames
    notes = [62, 66, 69, 74, 69, 66, 59, 62, 66, 71, 66, 62,
             55, 59, 62, 67, 71, 69, 57, 61, 64, 69, 74, 62]
    for index, midi in enumerate(notes):
        frequency = 440 * 2 ** ((midi - 69) / 12)
        start = int(index * 0.625 * sample_rate)
        length = min(int(1.9 * sample_rate), frames - start)
        pan = (-0.18 if index % 2 == 0 else 0.18)
        gain_left = math.sqrt((1 - pan) / 2)
        gain_right = math.sqrt((1 + pan) / 2)
        for offset in range(length):
            age = offset / sample_rate
            phase = 2 * math.pi * frequency * age
            envelope = (1 - math.exp(-age / 0.005)) * math.exp(-age / 0.58)
            note = 0.20 * envelope * (math.sin(phase) + 0.25 * math.sin(2 * phase) + 0.08 * math.sin(3 * phase))
            left[start + offset] += note * gain_left
            right[start + offset] += note * gain_right
    chords = [(50, 57, 66), (47, 54, 62), (43, 50, 59), (45, 52, 61)]
    for chord_index, chord in enumerate(chords):
        start = int(chord_index * 3.75 * sample_rate)
        length = min(int(4.0 * sample_rate), frames - start)
        for offset in range(length):
            age = offset / sample_rate
            envelope = min(1, age / 0.7) * min(1, (length / sample_rate - age) / 0.8)
            value = sum(math.sin(2 * math.pi * (440 * 2 ** ((note - 69) / 12)) * age) for note in chord)
            value *= 0.018 * envelope
            left[start + offset] += value
            right[start + offset] += value
    peak = max(max(abs(value) for value in left), max(abs(value) for value in right))
    scale = min(2.8, 0.65 / peak)
    pcm = array("h")
    peak_final = 0
    square_sum = 0.0
    for frame in range(frames):
        time = frame / sample_rate
        fade = min(1.0, time / 0.3, max(0.0, (duration - time) / 1.2))
        for value in (left[frame], right[frame]):
            sample = max(-32767, min(32767, round(value * scale * fade * 32767)))
            pcm.append(sample)
            peak_final = max(peak_final, abs(sample))
            square_sum += (sample / 32768) ** 2
    if sys.byteorder != "little":
        pcm.byteswap()
    with wave.open(str(path), "wb") as output:
        output.setnchannels(2)
        output.setsampwidth(2)
        output.setframerate(sample_rate)
        output.writeframes(pcm.tobytes())
    return {"duration_seconds": duration, "sample_rate": sample_rate, "channels": 2,
            "peak": peak_final / 32768, "rms": math.sqrt(square_sum / (frames * 2)),
            "source": "Original local sine-wave/plucked-note synthesis; no external samples",
            "midi_notes": notes, "tempo_bpm": 96}


def run(output_name):
    if sys.platform != "darwin" or not shutil.which("swiftc"):
        raise ValueError("This free renderer needs macOS and the Swift compiler (Xcode Command Line Tools).")
    ffmpeg = find_ffmpeg()
    output = local_path(ROOT, output_name)
    if not output.is_relative_to(local_path(ROOT, "outputs")):
        raise ValueError("Video exports must be inside outputs/.")
    final = output / "neptrails-travel-15s.mp4"
    if final.exists():
        raise ValueError("Video already exists; choose a new --output-dir to preserve it.")
    manifest = verify_assets(ROOT)
    plan = read_json(ROOT / "agent/travel-15s-render.json")
    registry = {item["id"]: item for item in manifest["assets"]}
    for scene in plan["scenes"]:
        scene["path"] = str(local_path(ROOT, registry[scene["asset_id"]]["path"]))
    output.mkdir(parents=True, exist_ok=True)
    build = local_path(ROOT, "drafts/" + output.name + "/build")
    build.mkdir(parents=True, exist_ok=True)
    save_json(build / "render-plan.json", plan)
    review, review_state = prepare(ROOT, "agent/travel-15s-brief.json")
    if review_state["status"] != "Ready for user review":
        raise ValueError("Input checks require attention: " + review_state["status"])
    print("Verified originals and prepared " + review.name, flush=True)
    print("Synthesizing original instrumental locally...", flush=True)
    music = output / "original-instrumental.wav"
    music_info = make_music(music)
    print("Compiling local video renderer...", flush=True)
    executable = build / "render-travel"
    compiled = subprocess.run([
        shutil.which("swiftc"), "-parse-as-library", "-swift-version", "5", "-O",
        "-module-cache-path", str(build / "module-cache"),
        str(ROOT / "agent/render_travel.swift"), "-o", str(executable)
    ], capture_output=True, text=True)
    (build / "compile.log").write_text(compiled.stdout + compiled.stderr, encoding="utf-8")
    if compiled.returncode:
        raise ValueError("Renderer compile failed:\n" + compiled.stderr[-7000:])
    print("Rendering 450 frames and encoding MP4...", flush=True)
    subprocess.run([str(executable), str(build / "render-plan.json"), str(music), str(output), ffmpeg], check=True)
    metadata = inspect_video(ffmpeg, final, output)
    production = {
        "timestamp_nst": datetime.now(NEPAL_TIME).isoformat(timespec="seconds"),
        "status": "Rendered for user review",
        "render_authorization": "User requested a 15-second travel video, with free/open-source tools only.",
        "method": "Local macOS CoreGraphics camera montage; free FFmpeg/libx264 H.264 and AAC export",
        "encoder": {"path": ffmpeg, "version": subprocess.check_output([ffmpeg, "-version"], text=True).splitlines()[0], "sha256": digest(Path(ffmpeg))},
        "paid_services_used": False, "network_generation_used": False,
        "source_assets": manifest["assets"],
        "source_asset_manifest_sha256": digest(ROOT / "assets/manifest.json"),
        "render_plan": read_json(ROOT / "agent/travel-15s-render.json"),
        "renderer_sha256": digest(ROOT / "agent/render_travel.swift"),
        "music": {**music_info, "path": music.relative_to(ROOT).as_posix(), "sha256": digest(music)},
        "video": {**metadata, "path": final.relative_to(ROOT).as_posix(), "sha256": digest(final), "bytes": final.stat().st_size},
        "written_review": review.relative_to(ROOT).as_posix(),
        "visual_review": "pending inspection of decoded preview frames",
        "character_motion": "camera animation over original pictures; no newly generated character actions",
        "publication_authorized": False, "publication_record": None,
    }
    save_json(output / "render-manifest.json", production)
    save_json(review / "production.json", production)
    print("Saved " + str(final), flush=True)
    print("Free local production only. No paid generation, accounts or publishing.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", default="outputs/travel-15s-v001", help="new version directory under outputs/")
    args = parser.parse_args()
    try:
        run(args.output_dir)
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(2)
