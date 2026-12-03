"""Render standalone set stills and the expanded Skidmore design sheet."""

from pathlib import Path
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
for dependency in ("skidmore-storyboard-v001", "skidmore-design-v002"):
    sys.path.insert(0, str(ROOT.parent / dependency))

from courthouse import courthouse
from grocery import grocery
from letter_desk import letter_desk
from main_street import make_main_street
from render_samples import film_finish, rasterize

FONT_DIR = Path("/System/Library/Fonts/Supplemental")
SETS = (
    ("Main Street", "Approved setting", make_main_street, 190),
    ("Grocery", "Late-afternoon flashback", grocery, 429),
    ("Courthouse", "Hearing and inquiry", courthouse, 781),
    ("Letter desk", "Request for another investigation", letter_desk, 1381),
)


def font(name, size):
    return ImageFont.truetype(str(FONT_DIR / f"{name}.ttf"), size)


def make_sheet(frames):
    sheet = Image.new("RGB", (1428, 850), "#271e26")
    draw = ImageDraw.Draw(sheet)
    draw.line((27, 27, 1401, 27), fill="#a37070", width=2)
    draw.text((27, 43), "How the Skidmore Killing Went Unsolved", fill="#f3debe", font=font("Georgia Bold", 44))
    draw.text((28, 105), "SET DESIGN   /   80–85 SECONDS   /   1981–82",
              fill="#d79d94", font=font("Courier New Bold", 17))
    for index, (frame, (name, detail, _, _)) in enumerate(zip(frames, SETS)):
        x = 27 + 348 * index
        panel = frame.resize((330, 587), Image.Resampling.LANCZOS)
        sheet.paste(panel, (x, 145))
        draw.text((x, 746), name, fill="#f3debe", font=font("Arial Bold", 26))
        draw.text((x, 781), detail, fill="#c9adad", font=font("Arial", 16))
    draw.text((27, 820), "Illustrated sets and props", fill="#bc9693", font=font("Arial", 14))
    for index, color in enumerate(("#45539a", "#df8671", "#b8b4d8", "#f5e6c7", "#c99a52")):
        x = 1262 + index * 28
        draw.rectangle((x, 820, x + 21, 836), fill=color)
    return sheet


def render_frame(builder, seed):
    return film_finish(rasterize(builder(.5)), seed)


if __name__ == "__main__":
    frames = []
    for name, _, builder, seed in SETS:
        frame = render_frame(builder, seed)
        frame.save(ROOT / f"{name.lower().replace(' ', '-')}.png", optimize=True)
        frames.append(frame)
    make_sheet(frames).save(ROOT / "skidmore-full-sets-v001.png", optimize=True)
