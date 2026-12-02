"""Render the approved five-shot Skidmore test and assemble the final 30 fps MP4."""

from argparse import ArgumentParser
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from functools import lru_cache
from math import pi, sin
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic
import json
import os
import shutil
import subprocess
import sys
import threading

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent
VIDEO_DEVELOPMENT = ROOT.parent.parent
STORYBOARD = VIDEO_DEVELOPMENT / "drafts/skidmore-storyboard-v001"
if not STORYBOARD.exists():
    STORYBOARD = ROOT.parent / "skidmore-storyboard-v001"
sys.path.insert(0, str(STORYBOARD))

from storyboard import FPS, FRAME_COUNT, SHOTS, archive, captions_from_script, make_main_street, pickup, push
from character_motion import cab_motion, witness_motion

WIDTH = 720
HEIGHT = 1280
WHIP_FRAMES = 5


@dataclass(frozen=True)
class Config:
    width: int
    height: int
    sharp: str
    ffmpeg: str
    jobs: int

    @property
    def size(self):
        return self.width, self.height


class RasterService:
    def __init__(self, config):
        self.config = config
        density = 144 if config.width >= 720 else 72
        self.process = subprocess.Popen(
            ["node", str(ROOT / "raster.js"), config.sharp,
             str(config.width), str(config.height), str(density)],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        )

    def rasterize(self, fragment):
        svg = (
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" '
            f'viewBox="0 0 {WIDTH} {HEIGHT}">{fragment}</svg>'
        )
        try:
            self.process.stdin.write((json.dumps(svg, ensure_ascii=False) + "\n").encode())
            self.process.stdin.flush()
        except BrokenPipeError as error:
            raise RuntimeError("The SVG raster process stopped before reading a frame.") from error
        size = self.config.width * self.config.height * 3
        pixels = self.process.stdout.read(size)
        if len(pixels) != size:
            raise RuntimeError(f"SVG raster process returned {len(pixels)} of {size} bytes.")
        return Image.frombytes("RGB", self.config.size, pixels)

    def close(self):
        self.process.stdin.close()
        self.process.stdout.close()
        self.process.wait(timeout=15)


def pickup_motion(progress):
    # Keep the opening pane intact, then reveal its drawn hairlines as the glare slides away.
    fracture = min(1, max(0, (progress - .465) * 18))
    treatment = "".join(
        f'polygon[fill="{color}"]{{opacity:{fracture:.4f}}}'
        for color in ("#b9a4cd", "#ffdeb0", "#70558e")
    )
    return f"<style>{treatment}</style>" + pickup(progress)


def street_motion(progress):
    return push(make_main_street(progress), progress, rate=.052, drift=-8, tilt=.55)


SCENES = (pickup_motion, street_motion, cab_motion, witness_motion, archive)


def shake_and_smear(image, strength, axis, direction):
    if strength == 0:
        return image
    width, height = image.size
    drift = direction * width * .15 * strength
    midpoint = (width * .5, height * .50)
    result = None
    for index, fraction in enumerate((.18, .44, .72, 1)):
        if axis == "zoom":
            scale = 1 + strength * .23 * fraction
            factor = 1 / scale
            matrix = (factor, 0, midpoint[0] * (1 - factor),
                      0, factor, midpoint[1] * (1 - factor) + drift * .34 * fraction)
        else:
            zoom = 1 + strength * .32
            factor = 1 / zoom
            dx, dy = (drift * fraction, 0) if axis == "x" else (0, drift * fraction)
            matrix = (factor, 0, midpoint[0] * (1 - factor) - dx,
                      0, factor, midpoint[1] * (1 - factor) - dy)
        shifted = image.transform(image.size, Image.Transform.AFFINE, matrix,
                                  resample=Image.Resampling.BILINEAR, fillcolor=(46, 34, 49))
        result = shifted if index == 0 else Image.blend(result, shifted, 1 / (index + 1))
    return result


TRANSITIONS = (("x", 1), ("zoom", -1), ("x", -1), ("y", 1))


@lru_cache(maxsize=2)
def finish_geometry(size):
    width, height = size
    x = (np.arange(width, dtype=np.float32) - width * .48) / width
    y = (np.arange(height, dtype=np.float32) - height * .44) / height
    return 1 - .24 * (y[:, None] ** 2 + x[None, :] ** 2)


@lru_cache(maxsize=12)
def mottling_tile(size, seed):
    rng = np.random.default_rng(seed)
    tile = np.uint8(np.clip(rng.normal(126, 20, (76, 44)), 0, 255))
    image = Image.fromarray(tile).resize(size, Image.Resampling.BICUBIC).filter(ImageFilter.GaussianBlur(2.55))
    return np.asarray(image, dtype=np.float32) - 126


def plane(image):
    return np.asarray(image, dtype=np.float32)


def blur(image, radius):
    return plane(image.filter(ImageFilter.GaussianBlur(radius)))


def film_finish(image, shot, frame_index):
    width, height = image.size
    unit = width / 1080
    brightness, cb, cr = image.convert("YCbCr").split()
    luma = blur(brightness, .85 * unit)
    luma += (luma - blur(brightness, 5 * unit)) * .42
    offset = max(1, round(2 * unit))
    blue = np.pad(blur(cb, 1.65 * unit), ((0, 0), (offset, offset)), mode="edge")[:, :width] - 128
    red = np.pad(blur(cr, 1.65 * unit), ((0, 0), (offset, offset)), mode="edge")[:, 2 * offset:] - 128
    highs = Image.fromarray(np.uint8(np.clip((luma - 155) * 1.62, 0, 255)))
    haze = blur(highs, 14.2 * unit)
    mottle = np.roll(mottling_tile(image.size, 1981 + shot * 79), frame_index // 4, axis=1)
    light = 7 + .975 * luma + haze * .16 + mottle * .12 + .7 * sin(frame_index * .39)
    light *= finish_geometry(image.size)
    grain_rng = np.random.default_rng(7890 + frame_index)
    light += grain_rng.standard_normal((height, width), dtype=np.float32) * 2.2

    rgb = np.empty((height, width, 3), dtype=np.uint8)
    rgb[:, :, 0] = np.clip(light + 1.402 * red + haze * .040 + 1.6, 0, 255)
    rgb[:, :, 1] = np.clip(light - .344136 * blue - .714136 * red + haze * .013, 0, 255)
    rgb[:, :, 2] = np.clip(light + 1.772 * blue - haze * .028 + 1.4, 0, 255)
    return Image.fromarray(rgb)


@lru_cache(maxsize=48)
def lettering(size, words, phase, location):
    width, height = size
    factor = width / WIDTH
    overlay = Image.new("RGBA", size)
    draw = ImageDraw.Draw(overlay)
    font_dir = Path("/System/Library/Fonts/Supplemental")
    cap_font = os.environ.get("SKIDMORE_CAPTION_FONT", str(font_dir / "Arial Rounded Bold.ttf"))
    cap = ImageFont.truetype(cap_font, round(51 * factor))
    center = (width // 2, round(1056 * factor))
    alpha = (124, 165, 210, 255)[phase]
    draw.text((center[0] + round(2 * factor), center[1] + round(4 * factor)), words,
              anchor="mm", font=cap, fill=(31, 17, 36, alpha), stroke_width=max(1, round(5 * factor)),
              stroke_fill=(31, 17, 36, alpha))
    draw.text(center, words, anchor="mm", font=cap, fill=(255, 226, 26, alpha),
              stroke_width=max(1, round(3 * factor)), stroke_fill=(40, 20, 42, alpha))
    if location:
        fields = ((125, "SKIDMORE, MISSOURI", "Arial Bold", 30),
                  (163, "JULY 10, 1981", "Courier New Bold", 24))
        for y, text, font, points in fields:
            draw.text((width // 2, round(y * factor)), text, anchor="mm",
                      font=ImageFont.truetype(str(font_dir / f"{font}.ttf"), round(points * factor)),
                      fill="#f4e0bc", stroke_width=max(1, round(2 * factor)), stroke_fill="#443048")
    return overlay


class FrameRenderer:
    def __init__(self, config, captions):
        self.config = config
        self.captions = captions
        self.local = threading.local()
        self.services = []
        self.lock = threading.Lock()
        self.frame_shots = {
            frame: index for index, shot in enumerate(SHOTS) for frame in range(shot.start, shot.end)
        }

    def get_service(self):
        if not hasattr(self.local, "service"):
            self.local.service = RasterService(self.config)
            with self.lock:
                self.services.append(self.local.service)
        return self.local.service

    def render(self, frame):
        index = self.frame_shots[frame]
        shot = SHOTS[index]
        length = shot.end - shot.start
        progress = (frame - shot.start) / (length - 1)
        raster = self.get_service()
        current = raster.rasterize(SCENES[index](progress))
        into_whip = frame - (shot.end - WHIP_FRAMES)
        if index < len(TRANSITIONS) and into_whip >= 0:
            phase = (into_whip + 1) / (WHIP_FRAMES + 1)
            magnitude = sin(pi * phase)
            axis, direction = TRANSITIONS[index]
            incoming = raster.rasterize(SCENES[index + 1](0))
            outgoing = shake_and_smear(current, magnitude, axis, direction)
            incoming = shake_and_smear(incoming, magnitude, axis, -direction)
            current = Image.blend(outgoing, incoming, phase * phase * (3 - 2 * phase))

        current = film_finish(current, index, frame)
        start, _, text = next(row for row in self.captions if row[0] <= frame < row[1])
        captions = lettering(self.config.size, text, min(3, frame - start), frame < 45)
        return Image.alpha_composite(current.convert("RGBA"), captions).convert("RGB").tobytes()

    def close(self):
        for service in self.services:
            service.close()


def ordered_images(pool, renderer, start, end, jobs):
    frames = iter(range(start, end))
    pending = deque(pool.submit(renderer.render, frame) for frame in list(range(start, min(start + jobs * 2, end))))
    for _ in pending:
        next(frames)
    for frame in frames:
        yield pending.popleft().result()
        pending.append(pool.submit(renderer.render, frame))
    while pending:
        yield pending.popleft().result()


def encode_shot(config, pool, renderer, shot, output):
    args = [
        config.ffmpeg, "-hide_banner", "-v", "error", "-nostdin", "-n",
        "-f", "rawvideo", "-pixel_format", "rgb24", "-video_size", f"{config.width}x{config.height}",
        "-framerate", str(FPS), "-i", "pipe:0", "-an", "-c:v", "libx264", "-preset", "fast",
        "-crf", "17", "-pix_fmt", "yuv420p", "-profile:v", "high", "-threads", "3",
        "-vf", "scale=in_range=full:out_range=tv:out_color_matrix=bt709",
        "-color_range", "tv", "-color_primaries", "bt709", "-colorspace", "bt709", "-color_trc", "bt709",
        "-g", "60", "-movflags", "+faststart", str(output),
    ]
    process = subprocess.Popen(args, stdin=subprocess.PIPE)
    try:
        for pixels in ordered_images(pool, renderer, shot.start, shot.end, config.jobs):
            process.stdin.write(pixels)
        process.stdin.close()
        if process.wait():
            raise RuntimeError(f"FFmpeg failed to encode {shot.name}.")
    finally:
        if process.poll() is None:
            process.kill()
            process.wait()


def validate_story(captions):
    for frame in range(FRAME_COUNT):
        if sum(shot.start <= frame < shot.end for shot in SHOTS) != 1:
            raise ValueError(f"Frame {frame} has no shot or multiple shots.")
        if sum(start <= frame < end for start, end, _ in captions) != 1:
            raise ValueError(f"Frame {frame} has no caption or multiple captions.")
    if any(shot.end - shot.start <= WHIP_FRAMES for shot in SHOTS):
        raise ValueError("Every shot must have more than five frames.")


def render_video(config, output):
    if output.exists():
        raise FileExistsError(f"Preserve existing video: {output}")
    captions = captions_from_script()
    validate_story(captions)
    renderer = FrameRenderer(config, captions)
    try:
        with TemporaryDirectory(prefix="skidmore-shots-") as temp, ThreadPoolExecutor(config.jobs) as pool:
            working = Path(temp)
            manifest = working / "concat.txt"
            names = []
            for index, shot in enumerate(SHOTS, 1):
                start = monotonic()
                name = f"shot-{index:02d}.mp4"
                encode_shot(config, pool, renderer, shot, working / name)
                names.append(f"file '{name}'")
                print(f"Rendered {index:02d}/{len(SHOTS):02d} {shot.name} ({monotonic() - start:.1f} s)", flush=True)
            manifest.write_text("\n".join(names) + "\n", encoding="utf-8")
            subprocess.run(
                [config.ffmpeg, "-hide_banner", "-v", "error", "-nostdin", "-n",
                 "-f", "concat", "-safe", "1", "-i", str(manifest), "-c", "copy",
                 "-metadata", "title=The Broken Window on Main Street", "-movflags", "+faststart", str(output)],
                check=True,
            )
    finally:
        renderer.close()


def ffmpeg_path():
    bundled = VIDEO_DEVELOPMENT / "agent/tools/python/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0"
    return os.environ.get("SKIDMORE_FFMPEG") or shutil.which("ffmpeg") or str(bundled)


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="write a new MP4 at this path")
    parser.add_argument("--jobs", type=int, default=4)
    parser.add_argument("--preview", action="store_true", help="render a faster 432 × 768 review copy")
    args = parser.parse_args()
    if args.jobs < 1:
        parser.error("--jobs must be a positive integer")
    width, height = (432, 768) if args.preview else (1080, 1920)
    sharp = os.environ.get("SKIDMORE_SHARP_MODULE", str(
        Path.home() / ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp"
    ))
    render_video(Config(width, height, sharp, ffmpeg_path(), args.jobs), args.output.absolute())


if __name__ == "__main__":
    main()
