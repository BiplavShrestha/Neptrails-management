"""Render and mux the approved 36-shot Skidmore short."""

from argparse import ArgumentParser
from bisect import bisect_right
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from hashlib import sha256
from math import pi, sin
from pathlib import Path
from threading import Lock, local
from time import monotonic
from types import SimpleNamespace
import json
import os
import shutil
import subprocess
import sys

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent
PROJECT = Path(os.environ.get("SKIDMORE_PROJECT", ROOT.parent.parent))
STORYBOARD = PROJECT / "drafts/skidmore-full-storyboard-v001"
TEST = PROJECT / "outputs/skidmore-test-v001"
sys.path[:0] = [str(STORYBOARD), str(TEST)]

from full_scenes import SCENES, with_lens
from render_test import (
    Config, RasterService, encode_shot, film_finish, lettering, pickup_motion, shake_and_smear,
)
from character_motion import cab_motion, ease, witness_motion
from ink import mark, oval
from mcelroy_frame import cap, head, interior, shirt
from set_details import flat, group
from storyboard import original_cab_foreground

FPS = 30
FRAMES = 2496
WIDTH = 1080
HEIGHT = 1920

EYES = (
    ("M341 431Q366 410 387 411Q407 412 418 427Q384 454 349 441Z", 341, 418, 379, 413, 441, "#e39985"),
    ("M471 425Q494 408 515 420Q529 430 526 438Q503 453 475 438Z", 471, 529, 508, 413, 444, "#d99180"),
)


@lru_cache(maxsize=1)
def portrait_layers():
    return interior(), shirt(), head(), cap(), original_cab_foreground()


def eyelids(progress):
    blink = ease(.36, .427, progress) * (1 - ease(.457, .548, progress))
    if blink <= .014:
        return ""
    clip_defs, lids = [], []
    for index, (shape, left, right, middle, upper, bottom, skin) in enumerate(EYES):
        name = f"full-eyelid-{index}"
        y = upper + (bottom - upper + 7) * blink
        arc = f"M{left-5} {y+.9:.1f}Q{middle} {y-13:.1f} {right+4} {y+4:.1f}"
        top = flat(arc + f"V400H{left-5}Z", skin)
        low = flat(f"M{left-5} {bottom + 8 - 13 * blink:.1f}"
                   f"Q{middle} {bottom+12-16*blink:.1f} {right+5} {bottom + 8-13*blink:.1f}"
                   f"V470H{left-5}Z", skin)
        clip_defs.append(f'<clipPath id="{name}"><path d="{shape}"/></clipPath>')
        lids.append(group(top + low + mark(arc, "#663946", 2.07), attrs=f'clip-path="url(#{name})"'))
    return "<defs>" + "".join(clip_defs) + "</defs>" + "".join(lids)


def portrait_motion(progress):
    cabin, body, face, hat, rim = portrait_layers()
    drift = ease(.17, .64, progress)
    gaze = 3.5 * drift - 2.4 * ease(.69, 1, progress)
    for x, y, rx, ry in ((395, 428, 8, 9), (511, 431, 7, 8.3)):
        face = face.replace(oval(x, y, rx, ry, "#302333"),
                            oval(round(x + gaze, 2), round(y - .8 * drift, 2), rx, ry, "#302333"), 1)
    for x, y, rx, ry in ((397, 425, 1.5, 1.6), (512, 428, 1.3, 1.5)):
        face = face.replace(oval(x, y, rx, ry, "#ecd5ba"),
                            oval(round(x + gaze, 2), round(y - .8 * drift, 2), rx, ry, "#ecd5ba"), 1)
    breathing = sin(progress * pi * 1.65)
    chin = group(face + eyelids(progress) + hat,
                 f"translate({3.0 * drift:.2f} {-2.7 * breathing:.2f}) "
                 f"rotate({.78 * drift:.2f} 405 724)")
    shoulders = group(body, f"translate(0 {-1.9 * breathing:.2f})")
    return cabin + shoulders + chin + rim


def picture(shot, progress):
    key = shot["scene"]
    if key == "pickup":
        art = pickup_motion(progress)
    elif key == "mcelroy":
        art = portrait_motion(progress)
    elif key == "witness":
        art = witness_motion(progress)
    elif key == "cab":
        art = cab_motion(progress)
    else:
        art = SCENES[key](progress)
    return with_lens(art, *shot["lens"], progress, shot["direction"])


def input_paths(config):
    return [Path(__file__), STORYBOARD / "edit-plan.json", STORYBOARD / "full_scenes.py",
            STORYBOARD / "case_inserts.py", TEST / "render_test.py", TEST / "raster.js",
            TEST / "character_motion.py"]


def segment_key(config):
    digest = sha256()
    digest.update(f"{config.width}x{config.height}".encode())
    for path in input_paths(config):
        digest.update(path.read_bytes())
    return digest.hexdigest()[:16]


def ffmpeg_path():
    packed = PROJECT / "agent/tools/python/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0"
    return os.environ.get("SKIDMORE_FFMPEG") or shutil.which("ffmpeg") or str(packed)


def run_ffmpeg(config, *args):
    subprocess.run([config.ffmpeg, "-hide_banner", "-v", "error", "-nostdin", *args], check=True)


def read_plan():
    info = json.loads((STORYBOARD / "edit-plan.json").read_text(encoding="utf-8"))
    shots, captions = info["shots"], info["captions"]
    if ((info["fps"], info["frames"]) != (FPS, FRAMES) or len(shots) != 36 or shots[0]["start"] != 0
            or shots[-1]["end"] != FRAMES or any(a["end"] != b["start"] for a, b in zip(shots, shots[1:]))
            or any(not 0 <= item["start"] < item["end"] <= FRAMES for item in captions)
            or any(a["end"] > b["start"] for a, b in zip(captions, captions[1:]))):
        raise ValueError("The approved short does not contain contiguous shot and caption timing.")
    return info


class FullRenderer:
    def __init__(self, config, plan):
        self.config = config
        self.shots = plan["shots"]
        self.captions = plan["captions"]
        self.shot_starts = [shot["start"] for shot in self.shots]
        self.caption_starts = [caption["start"] for caption in self.captions]
        self.thread = local()
        self.services = []
        self.lock = Lock()

    def service(self):
        if not hasattr(self.thread, "raster"):
            self.thread.raster = RasterService(self.config)
            with self.lock:
                self.services.append(self.thread.raster)
        return self.thread.raster

    @lru_cache(maxsize=6)
    def first_picture(self, index):
        return self.service().rasterize(picture(self.shots[index], 0))

    def blend_transition(self, current, index, phase):
        transition = self.shots[index]["transition"]
        direction = self.shots[index]["direction"]
        incoming = self.first_picture(index + 1)
        strength = sin(pi * phase)
        if transition == "match":
            outgoing = current.filter(ImageFilter.GaussianBlur(self.config.width * .004 * strength))
            incoming = incoming.filter(ImageFilter.GaussianBlur(self.config.width * .003 * strength))
        else:
            outgoing = shake_and_smear(current, .78 * strength, transition, direction)
            incoming = shake_and_smear(incoming, .78 * strength, transition, -direction)
        return Image.blend(outgoing, incoming, phase * phase * (3 - 2 * phase))

    def render(self, frame):
        index = bisect_right(self.shot_starts, frame) - 1
        shot = self.shots[index]
        progress = (frame - shot["start"]) / (shot["end"] - shot["start"] - 1)
        current = self.service().rasterize(picture(shot, progress))
        transition_frames = shot["transition_frames"]
        into_transition = frame - (shot["end"] - transition_frames)
        if transition_frames and into_transition >= 0:
            current = self.blend_transition(current, index, (into_transition + 1) / (transition_frames + 1))

        current = film_finish(current, index, frame)
        caption_index = bisect_right(self.caption_starts, frame) - 1
        if caption_index >= 0:
            caption = self.captions[caption_index]
            if frame < caption["end"]:
                overlay = lettering(self.config.size, caption["text"], min(3, frame - caption["start"]), False)
                current = Image.alpha_composite(current.convert("RGBA"), overlay).convert("RGB")
        return current.tobytes()

    def close(self):
        self.first_picture.cache_clear()
        for service in self.services:
            service.close()


def video(config, plan, output, staging):
    if output.exists():
        raise FileExistsError(f"Preserve existing video: {output}")
    workspace = staging / segment_key(config)
    workspace.mkdir(parents=True, exist_ok=True)
    manifest = workspace / "concat.txt"
    renderer = FullRenderer(config, plan)
    started = monotonic()
    entries = []
    try:
        with ThreadPoolExecutor(config.jobs) as pool:
            for shot in plan["shots"]:
                number = shot["number"]
                name = f"shot-{number:02d}.mp4"
                finished = workspace / name
                if not finished.exists():
                    partial = workspace / f"shot-{number:02d}.partial.mp4"
                    if partial.exists():
                        partial.unlink()
                    moving_shot = SimpleNamespace(start=shot["start"], end=shot["end"], name=shot["title"])
                    encode_shot(config, pool, renderer, moving_shot, partial)
                    partial.rename(finished)
                entries.extend([f"file '{name}'", f"duration {(shot['end'] - shot['start'])/FPS:.8f}"])
                elapsed = monotonic() - started
                print(f"{number:02d}/{len(plan['shots']):02d}  {shot['title']}  ({elapsed:.0f}s)", flush=True)
        manifest.write_text("\n".join(entries) + "\n", encoding="utf-8")
        run_ffmpeg(config, "-n", "-f", "concat", "-safe", "1", "-i", str(manifest),
                   "-map", "0:v:0", "-an", "-c:v", "copy", "-video_track_timescale", "30000",
                   "-movflags", "+faststart", str(output))
    finally:
        renderer.close()


def mux(config, plan, image, audio, output):
    if output.exists():
        raise FileExistsError(f"Preserve existing video: {output}")
    run_ffmpeg(config, "-n", "-i", str(image), "-i", str(audio),
               "-map", "0:v:0", "-map", "1:a:0", "-c", "copy",
               "-video_track_timescale", "30000", "-metadata", f"title={plan['title']}",
               "-metadata:s:a:0", "language=eng",
               "-t", f"{FRAMES / FPS:.6f}", "-movflags", "+faststart", str(output))


def main():
    parser = ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    rendering = sub.add_parser("video")
    rendering.add_argument("output", type=Path)
    rendering.add_argument("--staging", type=Path, required=True)
    rendering.add_argument("--jobs", type=int, default=4)
    mixing = sub.add_parser("mux")
    for key in ("image", "audio", "output"):
        mixing.add_argument(key, type=Path)
    args = parser.parse_args()
    jobs = getattr(args, "jobs", 4)
    if jobs < 1:
        parser.error("--jobs must be positive")
    sharp = os.environ.get("SKIDMORE_SHARP_MODULE", str(
        Path.home() / ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp"
    ))
    config = Config(WIDTH, HEIGHT, sharp, ffmpeg_path(), jobs)
    plan = read_plan()
    if args.command == "video":
        video(config, plan, args.output.absolute(), args.staging.absolute())
    else:
        mux(config, plan, args.image.absolute(), args.audio.absolute(), args.output.absolute())


if __name__ == "__main__":
    main()
