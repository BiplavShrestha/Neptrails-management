"""Render the revised Skidmore art-direction stills with a deterministic cel finish."""

from io import BytesIO
from pathlib import Path
import os
import shutil
import subprocess

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from mcelroy_frame import mcelroy_frame
from street_frame import street_frame
from witness_frame import witness_frame

SIZE = (720, 1280)
ROOT = Path(__file__).resolve().parent
SAMPLES = (
    ("pickup", street_frame, "A pickup window", 1981),
    ("mcelroy", mcelroy_frame, "Ken Rex McElroy", 1083),
    ("witness", witness_frame, "Dozens are nearby.", 710),
)


def rasterize(fragment):
    width, height = SIZE
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
           f'viewBox="0 0 {width} {height}">{fragment}</svg>').encode()
    librsvg = shutil.which("rsvg-convert")
    if librsvg:
        command = [librsvg, "-w", str(width * 2), "-h", str(height * 2)]
    else:
        sharp = os.environ.get("SKIDMORE_SHARP_MODULE", str(
            Path.home() / ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/sharp"
        ))
        command = ["node", "-e",
                   "const sharp=require(process.argv[1]); const chunks=[]; "
                   "process.stdin.on('data', x=>chunks.push(x)); "
                   "process.stdin.on('end', ()=>sharp(Buffer.concat(chunks), {density:144}).png()"
                   ".toBuffer().then(x=>process.stdout.write(x)).catch(e=>{console.error(e); process.exit(1)}));",
                   sharp]
    with Image.open(BytesIO(subprocess.run(command, input=svg, check=True, capture_output=True).stdout)) as raster:
        return raster.convert("RGB").resize(SIZE, Image.Resampling.LANCZOS)


def plane(channel):
    return np.asarray(channel, dtype=np.float32)


def soft_plane(channel, radius):
    return plane(channel.filter(ImageFilter.GaussianBlur(radius)))


def film_finish(image, seed):
    y, cb, cr = image.convert("YCbCr").split()
    luma = soft_plane(y, .49)
    luma += (luma - soft_plane(y, 3.0)) * .42
    # A small registration drift separates chroma from the luminance ink.
    blue = np.pad(soft_plane(cb, 1.1), 2, mode="edge")[2:-2, 1:-3] - 128
    red = np.pad(soft_plane(cr, 1.1), 2, mode="edge")[2:-2, 3:-1] - 128

    width, height = image.size
    yy, xx = np.mgrid[0:height, 0:width]
    radial = ((xx - width * .48) / width) ** 2 + ((yy - height * .44) / height) ** 2
    rng = np.random.default_rng(seed)
    small = Image.fromarray(np.uint8(np.clip(rng.normal(126, 20, (76, 44)), 0, 255)))
    mottling = plane(small.resize(image.size, Image.Resampling.BICUBIC).filter(ImageFilter.GaussianBlur(1.7))) - 126

    high = Image.fromarray(np.uint8(np.clip((luma - 155) * 1.62, 0, 255)))
    haze = soft_plane(high, 9.5)
    tinted_luma = 7 + .975 * luma + haze * .16 + mottling * .12
    tinted_luma *= 1 - .24 * radial
    tinted_luma += rng.normal(0, 2.15, luma.shape)
    rgb = np.dstack([
        tinted_luma + 1.402 * red + haze * .040 + 1.6,
        tinted_luma - .344136 * blue - .714136 * red + haze * .013,
        tinted_luma + 1.772 * blue - haze * .028 + 1.4,
    ])
    return Image.fromarray(np.uint8(np.clip(rgb, 0, 255)))


def caption(image, words):
    font_path = os.environ.get("SKIDMORE_CAPTION_FONT", "/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf")
    font = ImageFont.truetype(font_path, 51)
    overlay = Image.new("RGBA", SIZE)
    draw = ImageDraw.Draw(overlay)
    x, y = SIZE[0] // 2, 1056
    draw.text((x + 2, y + 4), words, anchor="mm", font=font,
              fill="#1f1124", stroke_width=5, stroke_fill="#1f1124")
    draw.text((x, y), words, anchor="mm", font=font,
              fill="#ffe21a", stroke_width=3, stroke_fill="#28142a")
    return Image.alpha_composite(image.convert("RGBA"), overlay).convert("RGB")


def contact_sheet(frames):
    view = (340, 604)
    sheet = Image.new("RGB", (1080, 632), "#221a20")
    for x, frame in zip((14, 370, 726), frames):
        sheet.paste(frame.resize(view, Image.Resampling.LANCZOS), (x, 14))
    return sheet


if __name__ == "__main__":
    frames = []
    for name, art, words, seed in SAMPLES:
        frame = caption(film_finish(rasterize(art()), seed), words)
        frame.save(ROOT / f"skidmore-{name}-v002.png", optimize=True)
        frames.append(frame)
    contact_sheet(frames).save(ROOT / "skidmore-style-v002.png", optimize=True)
