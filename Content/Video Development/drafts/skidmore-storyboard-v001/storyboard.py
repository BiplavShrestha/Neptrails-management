"""Draw and document the five Skidmore storyboard panels from the approved design."""

from dataclasses import dataclass
from functools import lru_cache
from math import sin, pi
from pathlib import Path
from random import Random
import os
import re
import sys

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
DESIGN = ROOT.parent / "skidmore-design-v002"
sys.path.insert(0, str(DESIGN))

from case_file import case_file
from ink import mark, oval, path
from main_street import make_main_street
from mcelroy_frame import cap, head as mcelroy_head, interior, shirt
from render_samples import SIZE, caption, film_finish, rasterize
from street_frame import street_frame
from witness_frame import clothes, foreground_neck, hand, head as witness_head, room

FPS = 30
FRAME_COUNT = 300
SCRIPT = Path(os.environ.get("SKIDMORE_SCRIPT", ROOT.parent.parent / "scripts/skidmore-test-v001.md"))
FONT_DIR = Path("/System/Library/Fonts/Supplemental")


@dataclass(frozen=True)
class Shot:
    name: str
    start: int
    end: int
    keyframe: int
    subject: str
    expression: str
    action: str
    camera: str


SHOTS = (
    Shot("Pickup window", 0, 60, 39, "A close insert of the parked pickup’s window.",
         "The bright reflection gives way to dark, fractured glass.",
         "The reflection slips and a few bright fragments drift out of view.",
         "Push along the window trim, jolt once, then whip sideways into the street."),
    Shot("Main Street", 60, 93, 76, "Wide view of the pickup, storefronts, and several composite bystanders.",
         "The figures stiffen and turn toward the truck.",
         "One bystander leans back while another turns. An awning or pennant moves in the distance.",
         "Drift past the foreground edge of the street, then whip toward the cab."),
    Shot("Inside the cab", 93, 159, 142, "McElroy, slumped in the cab.",
         "Head lowered, lids closed and jaw slack.",
         "McElroy stays still. A streak of reflected daylight moves across the cab.",
         "Creep inward through the cabin shadow, then whip from the warm reflection to the doorway."),
    Shot("Window witness", 159, 198, 177, "A composite witness peeks around a doorway. Another bystander is visible in soft focus.",
         "The witness’s eyes widen. The second figure holds back.",
         "The witness leans out and braces one hand against the jamb as the distant figure turns.",
         "Slide a short distance past the jamb, then whip into the slanted light on the file."),
    Shot("Case file", 198, 300, 271, "An illustrated folder with the town, date, and case status.",
         "The stamped words CASE UNSOLVED come into the brightest part of the frame.",
         "The folder slides into the lamp light and settles as the camera continues forward.",
         "Glide down to the stamp and hold a slow push through the last caption."),
)


def captions_from_script():
    pattern = r"^\|\s*([0-9.]+)\s*[–-]\s*([0-9.]+)\s*\|\s*([^|]+?)\s*\|"
    matches = re.findall(pattern, SCRIPT.read_text(encoding="utf-8"), re.MULTILINE)
    result = [(round(float(start) * FPS), round(float(end) * FPS), words) for start, end, words in matches]
    if (not result or result[0][0] != 0 or result[-1][1] != FRAME_COUNT or
            any(start >= end for start, end, _ in result) or
            any(left[1] != right[0] for left, right in zip(result, result[1:]))):
        raise ValueError("Caption ranges must cover the 300-frame test contiguously.")
    return result


@lru_cache(maxsize=None)
def font(name, size):
    return ImageFont.truetype(str(FONT_DIR / f"{name}.ttf"), size)


def transform(art, value, attrs=""):
    return f'<g transform="{value}" {attrs}>{art}</g>'


def fill(d, color):
    return path(d, color, None)


def push(art, progress, rate=.045, drift=0, tilt=0):
    zoom = 1.03 + rate * progress
    return transform(art, f"translate({360 + drift * progress:.3f} 640) rotate({tilt * progress:.3f}) "
                          f"scale({zoom:.5f}) translate(-360 -640)")


@lru_cache(maxsize=1)
def pickup_base():
    return street_frame()


def pickup(progress):
    # A moving reflection conceals the hairlines before the caption changes.
    reflection = fill("M300 229L851 581L598 902L260 678Z", "#d4b4d1")
    if progress < .61:
        amount = max(0, min(.86, 2 * (.60 - progress)))
        reflection = (f'<g clip-path="url(#sf-glass)" opacity="{amount:.3f}">'
                      + transform(reflection, f"translate({1000 * max(0, progress - .32):.2f} 0)") + '</g>')
    else:
        reflection = ""

    t = progress - .47
    flecks = []
    if 0 < t < .39:
        rng = Random(129)
        for index in range(12):
            x = rng.uniform(372, 572) + rng.uniform(-124, 103) * t * 2
            y = rng.uniform(596, 687) + rng.uniform(-60, 130) * t * 2 + 440 * t * t
            w = rng.uniform(1.5, 5)
            tint = ("#dfbccc", "#f5d5a5", "#aba1d3")[index % 3]
            flecks.append(fill(f"M{x-w:.1f} {y+.5*w:.1f}L{x:.1f} {y-w:.1f}l{w:.1f} {2*w:.1f}Z", tint))
    settle = 7 * max(0, 1 - abs(progress - .49) * 24)
    art = transform(pickup_base() + reflection + "".join(flecks), f"translate({settle:.2f} {-settle * .4:.2f})")
    return push(art, progress, .044, -5)


def original_cab_foreground():
    return "".join([
        fill("M0 842Q46 917 61 1057L32 1280H0Z", "#38334e"),
        fill("M720 0V1280H676C680 1013 669 745 694 427Q710 224 700 0Z", "#3e3048"),
        fill("M695 206Q695 317 681 453Q663 713 671 957L688 942C681 754 690 535 705 384L716 213Z", "#856279"),
        mark("M61 0Q231 15 379 53 M654 1139L684 1127 M694 288Q686 369 681 427", "#ad7e7e", 1.4),
    ])


@lru_cache(maxsize=1)
def lowered_head():
    return "".join([
        mcelroy_head(),
        fill("M334 428Q359 400 390 405Q413 405 423 426Q417 444 395 453"
             "Q362 462 340 451Z", "#d89180"),
        fill("M467 420Q491 404 517 413Q532 418 531 435Q522 450 503 454"
             "Q484 456 470 440Z", "#df9582"),
        mark("M338 435Q357 434 376 440Q396 444 415 432 M472 432Q494 439 509 439Q520 438 525 433",
             "#5c3444", 2.9),
        mark("M344 446Q373 456 395 450 M479 446Q497 453 520 446", "#8d515c", 1.5),
        cap(),
    ])


def cab(progress):
    cast = transform(lowered_head(), "translate(-24 53) rotate(-14 376 711)")
    reflection = fill("M440 826L476 814L681 651L684 704L514 880L465 890Z", "#d6938b")
    reflection = transform(reflection, f"translate({22 * progress:.1f} 0)", 'opacity=".24"')
    art = interior() + shirt() + cast + reflection + original_cab_foreground()
    return push(art, progress, .067, 6)


def second_bystander(progress):
    return "".join([
        '<defs><filter id="bystander-soft"><feGaussianBlur stdDeviation="4.6"/></filter></defs>',
        '<g opacity=".72" filter="url(#bystander-soft)">',
        fill("M67 869Q71 730 105 699Q124 678 160 681Q202 686 214 722L202 948"
             "Q171 993 110 961Z", "#36324d"),
        transform(fill("M101 653Q96 621 113 605Q132 581 165 593Q188 600 195 620L187 655"
                       "Q179 683 157 689Q112 689 101 653Z", "#514158"),
                  f"rotate({-6 + progress * 10:.2f} 146 664)"),
        fill("M80 790Q91 720 120 704L126 717Q106 735 103 770Z", "#a0737d"),
        '</g>',
    ])


def witness(progress):
    lean = sin(progress * pi / 2)
    body = transform(clothes() + witness_head() + foreground_neck(),
                     f"translate({-4 * lean:.2f} {lean:.2f}) rotate({-1.9 * lean:.2f} 405 796)")
    gripping_hand = transform(hand(), f"rotate({1.5 * lean:.2f} 524 783)")
    art = room() + second_bystander(progress) + body + gripping_hand
    return push(transform(art, "translate(-28 -40) scale(1.09)"), progress, .03, -7)


def archive(progress):
    return push(case_file(progress), progress, .037, -4)


SCENES = (pickup, make_main_street, cab, witness, archive)


def location_card(image):
    image = image.copy()
    draw = ImageDraw.Draw(image)
    draw.text((360, 125), "SKIDMORE, MISSOURI", font=font("Arial Bold", 30), anchor="mm",
              fill="#f4e0bc", stroke_width=2, stroke_fill="#443048")
    draw.text((360, 163), "JULY 10, 1981", font=font("Courier New Bold", 24), anchor="mm",
              fill="#f5dfc1", stroke_width=2, stroke_fill="#443048")
    return image


def render_still(index, frame_number, captions):
    shot = SHOTS[index]
    if not shot.start <= frame_number < shot.end:
        raise ValueError(f"Requested frame is outside {shot.name}")
    progress = (frame_number - shot.start) / (shot.end - shot.start - 1)
    raw = rasterize(SCENES[index](progress))
    image = film_finish(raw, 1981 + index * 79)
    if frame_number < 45:
        image = location_card(image)
    words = next(words for start, end, words in captions if start <= frame_number < end)
    return caption(image, words)


def stamp(frame):
    return f"{frame / FPS:04.1f}"


def make_sheet(frames):
    preview_size = (270, 480)
    sheet = Image.new("RGB", (1462, 705), "#261c24")
    draw = ImageDraw.Draw(sheet)
    draw.text((25, 28), "The Broken Window on Main Street",
              font=font("Georgia Bold", 42), fill="#f3debe")
    draw.text((27, 83), "STORYBOARD   /   10 SECONDS   /   ENGLISH CAPTIONS",
              font=font("Courier New Bold", 17), fill="#c8948f")
    for index, (frame, shot) in enumerate(zip(frames, SHOTS), 1):
        x = 25 + (index - 1) * 285
        sheet.paste(frame.resize(preview_size, Image.Resampling.LANCZOS), (x, 125))
        draw.text((x, 622), f"{index:02d}   {shot.name}", font=font("Arial Bold", 22), fill="#f3debe")
        draw.text((x, 654), f"{stamp(shot.start)}–{stamp(shot.end)} s", font=font("Courier New Bold", 16),
                  fill="#bba1af")
    return sheet


def shot_list(captions):
    intro = [
        "# The Broken Window on Main Street", "",
        "Storyboard v001 for the 10-second vertical animation test. Delivery will be 1080 × 1920 at 30 fps "
        "with English captions. The opening location card reads “Skidmore, Missouri · July 10, 1981.”", "",
        "| Shot | Time | Subject | Expression or visual beat | Action | Camera and transition |",
        "| :--- | :--- | :--- | :--- | :--- | :--- |",
    ]
    rows = [
        f"| {index:02d} · {shot.name} | {stamp(shot.start)}–{stamp(shot.end)} s | "
        f"{shot.subject} | {shot.expression} | {shot.action} | {shot.camera} |"
        for index, shot in enumerate(SHOTS, 1)
    ]
    details = [
        "", "The four transitions use five-frame whips. The location card is visible for the first 1.5 seconds. "
        "The street, bystanders, and closing folder are original illustrative designs.", "",
        "## Caption timings", "",
        "| Time | Caption |", "| :--- | :--- |",
        *(f"| {stamp(start)}–{stamp(end)} s | {words} |" for start, end, words in captions),
        "", "## Reference comparison", "",
        "Estimated visual style resemblance by eye, using line weight, lighting, texture, and composition. "
        "The X reference has more irregular contours and denser fine detail in the faces and clothing.", "",
        "- **Pickup window · 70%.** The rim light and violet glass are close. The window planes are more geometric.",
        "- **Main Street · 62%.** The warm and cool separation is similar. The storefront geometry is more regular.",
        "- **Inside the cab · 66%.** The color and jowl shapes carry over. The cap and fabric have fewer ink marks.",
        "- **Window witness · 73%.** The light, reaction, and soft set read similarly. The cheeks and hand look cleaner.",
        "- **Case file · 60%.** The warm paper and cool shadows suit the look. The typography is sharper than the pen lines.", "",
    ]
    return "\n".join([*intro, *rows, *details])


if __name__ == "__main__":
    if (SHOTS[0].start != 0 or SHOTS[-1].end != FRAME_COUNT or
            any(left.end != right.start for left, right in zip(SHOTS, SHOTS[1:]))):
        raise ValueError("Shots must cover the 300-frame test contiguously.")
    captions = captions_from_script()
    frames = []
    for index, shot in enumerate(SHOTS):
        image = render_still(index, shot.keyframe, captions)
        image.save(ROOT / f"{index + 1:02d}-{shot.name.lower().replace(' ', '-')}.png", optimize=True)
        frames.append(image)
    make_sheet(frames).save(ROOT / "skidmore-storyboard-v001.png", optimize=True)
    (ROOT / "shot-list.md").write_text(shot_list(captions), encoding="utf-8")
