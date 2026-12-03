"""Build the 83.2-second narrated Skidmore edit plan and one still per shot."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from functools import lru_cache
from itertools import groupby
from pathlib import Path
from time import monotonic
import csv
import json
import re

from PIL import Image, ImageDraw, ImageFont

from build_voice import FRAMES, FPS, SCRIPT, statements
from full_scenes import build_scene
from render_samples import caption, film_finish, rasterize

ROOT = Path(__file__).resolve().parent
T_TIMING = ROOT / "narration-timing.json"
FONT_DIR = Path("/System/Library/Fonts/Supplemental")
TITLE = "How the Skidmore Killing Went Unsolved"


@dataclass(frozen=True)
class Idea:
    sentence: int
    words: int
    scene: str
    lens: tuple
    title: str
    action: str
    camera: str


def ideas():
    with (ROOT / "shots.tsv").open(encoding="utf-8", newline="") as source:
        rows = csv.DictReader(source, delimiter="\t")
        return [Idea(int(row["sentence"]), int(row["words"]), row["scene"],
                     tuple(float(value) for value in row["lens"].split(",")),
                     row["title"], row["action"], row["camera"]) for row in rows]


def approximate_boundaries(words, start, end):
    """Spread the words inside each measured voice fragment by their syllable load."""
    weights = []
    for word in words:
        spoken = re.sub(r"[^a-z]", "", word.lower())
        vowel_groups = max(1, len(re.findall(r"[aeiouy]+", spoken)))
        clause_pause = .53 if word.endswith((",", ";", ":")) else 0
        weights.append(.45 + .49 * vowel_groups + .075 * len(spoken) + clause_pause)
    cumulative = [0]
    for weight in weights:
        cumulative.append(cumulative[-1] + weight)
    return [round(FPS * (start + (end - start) * offset / cumulative[-1]))
            for offset in cumulative]


def caption_chunks(words):
    i = 0
    while i < len(words):
        size = min(3, len(words) - i)
        if len(words) - i == 4:
            size = 2
        while size > 1 and font("Arial Rounded Bold", 51).getlength(" ".join(words[i:i+size])) > 650:
            size -= 1
        for j in range(1, size + 1):
            if words[i + j - 1].endswith((",", ";", ":")) and j > 1:
                size = j
                break
        yield i, i + size
        i += size


def cut_plan():
    saved = json.loads(T_TIMING.read_text(encoding="utf-8"))
    approved = statements(SCRIPT.read_text(encoding="utf-8"))
    expected_voice = [(row["paragraph"], row["text"]) for row in saved["sentences"]]
    if (saved["fps"], saved["frames"]) != (FPS, FRAMES) or expected_voice != approved:
        raise ValueError("The voice fragments do not match the approved script and edit duration.")

    captions, shots = [], []
    shot_groups = {index: list(group) for index, group in groupby(ideas(), key=lambda row: row.sentence)}
    if set(shot_groups) != set(range(1, len(approved) + 1)):
        raise ValueError("Every narration sentence needs an ordered shot group.")
    for number, sentence in enumerate(saved["sentences"], 1):
        words = sentence["text"].split()
        edges = approximate_boundaries(words, sentence["start"], sentence["end"])
        for start, end in caption_chunks(words):
            captions.append({"start": edges[start], "end": edges[end], "text": " ".join(words[start:end])})
        offset = 0
        for idea in shot_groups[number]:
            left = offset
            offset = left + idea.words if idea.words else len(words)
            if not left < offset <= len(words):
                raise ValueError(f"Shot {idea.title!r} does not fit its narration sentence.")
            ordinal = len(shots) + 1
            shots.append({
                "number": ordinal, "start": edges[left], "voice_end": edges[offset],
                "scene": idea.scene, "lens": list(idea.lens), "direction": -1 if ordinal % 2 == 0 else 1,
                "title": idea.title, "narration": " ".join(words[left:offset]),
                "action": idea.action, "camera": idea.camera,
            })
        if offset != len(words):
            raise ValueError(f"Sentence {number} has narration without a shot.")

    shots[0]["start"] = 0
    for index, shot in enumerate(shots):
        next_shot = shots[index + 1] if index + 1 < len(shots) else None
        shot["end"] = next_shot["start"] if next_shot else FRAMES
        if shot["end"] - shot["start"] < 12:
            raise ValueError(f"Shot {shot['number']} is too short.")
        if next_shot:
            shot["transition_frames"] = 4 if next_shot["scene"] == shot["scene"] else 5
            shot["transition"] = "match" if shot["transition_frames"] == 4 else ("x" if index % 3 else "zoom")
        else:
            shot["transition_frames"], shot["transition"] = 0, "hold"
    for left, right in zip(captions, captions[1:]):
        left["end"] = max(left["end"], right["start"])
    captions[-1]["end"] = min(FRAMES, captions[-1]["end"] + 20)
    if not all(a["start"] < a["end"] <= b["start"] for a, b in zip(captions, captions[1:])):
        raise ValueError("Caption timing is not monotonic.")
    return {"title": TITLE, "fps": FPS, "frames": FRAMES, "shots": shots, "captions": captions}


def subtitle_at(captions, frame):
    for item in captions:
        if item["start"] <= frame < item["end"]:
            return item["text"]
    return ""


@lru_cache(maxsize=None)
def font(name, size):
    return ImageFont.truetype(str(FONT_DIR / f"{name}.ttf"), size)


def render_still(shot, captions):
    keyframe = min(shot["voice_end"] - 1, (shot["start"] + shot["end"]) // 2)
    progress = max(0, (keyframe - shot["start"]) / (shot["end"] - shot["start"] - 1))
    frame = film_finish(rasterize(build_scene(shot["scene"], shot["lens"], progress, shot["direction"])),
                        1981 + shot["number"] * 21)
    words = subtitle_at(captions, keyframe)
    return caption(frame, words) if words else frame


def time_label(frame):
    seconds = frame / FPS
    return f"{int(seconds // 60)}:{seconds % 60:05.2f}"


def make_contact_sheet(frames, shots):
    background, cream, rose, subtle = "#271e26", "#f3debe", "#d6958c", "#c5adb0"
    columns = 6
    width, height = 236, 420
    gutter, border = 22, 30
    row_height = 497
    document_width = border * 2 + columns * width + (columns - 1) * gutter
    document_height = 153 + ((len(shots) + columns - 1) // columns) * row_height
    sheet = Image.new("RGB", (document_width, document_height), background)
    draw = ImageDraw.Draw(sheet)
    draw.line((border, 24, document_width - border, 24), fill="#a57072", width=2)
    draw.text((border, 40), TITLE, fill=cream, font=font("Georgia Bold", 45))
    draw.text((border + 1, 105), f"STORYBOARD   /   {len(shots)} SHOTS   /   83.2 SECONDS",
              fill=rose, font=font("Courier New Bold", 19))
    for i, (image, shot) in enumerate(zip(frames, shots)):
        x = border + (i % columns) * (width + gutter)
        y = 153 + (i // columns) * row_height
        sheet.paste(image.resize((width, height), Image.Resampling.LANCZOS), (x, y))
        label = shot["title"]
        font_size = 19
        while draw.textlength(label, font=font("Arial Bold", font_size)) > width:
            font_size -= 1
        draw.text((x, y + height + 10), label, fill=cream, font=font("Arial Bold", font_size))
        draw.text((x, y + height + 36), f'{shot["number"]:02d}   {time_label(shot["start"])}–{time_label(shot["end"])}',
                  fill=subtle, font=font("Courier New Bold", 13))
    return sheet


def shot_list(plan):
    shots = plan["shots"]
    lines = [
        "# " + TITLE,
        "",
        f'{len(shots)} vertical shots · 83.2 seconds · 30 fps · English narration and captions.',
        "",
        "Shot timings are based on the assembled take. Individual word boundaries within each recorded sentence are "
        "estimated from word lengths. The table lists one moment per shot. The artwork and paperwork are illustrative.",
        "",
        "| Shot and timing | Narration | On screen and acting | Camera |",
        "| --- | --- | --- | --- |",
    ]
    for shot in shots:
        passage = f'{shot["number"]:02d}. **{shot["title"]}** · {time_label(shot["start"])}–{time_label(shot["end"])}'
        lines.append(f'| {passage} | {shot["narration"]} | {shot["action"]} | {shot["camera"]}. |')
    lines.extend([
        "", "Transitions between locations use five-frame whips. A change of framing within the same set uses a "
        "four-frame match move. The last shot holds through the end of the voice and the final beat.",
        "",
        "## Sound",
        "",
        "The review take uses the selected synthetic English narrator. The final mix brings in light street ambience, "
        "grocery and courtroom room tone, paper sounds, and a quiet score. The bed drops beneath the final question.",
        "",
        "## Reference comparison",
        "",
        "The approved pickup and witness art anchor the new panels. The long-form grocery and courthouse scenes "
        "use the same warm highlights, indigo shadows, and fine sepia contours. The reference has rougher outlines "
        "and denser pen texture, especially in fabric. The props and paperwork have cleaner type and sharper edges.",
        "",
    ])
    return "\n".join(lines)


def main():
    plan = cut_plan()
    shots, captions = plan["shots"], plan["captions"]
    start = monotonic()
    with ThreadPoolExecutor(max_workers=4) as pool:
        frames = list(pool.map(lambda shot: render_still(shot, captions), shots))
    make_contact_sheet(frames, shots).save(ROOT / "skidmore-full-storyboard.png", optimize=True)
    (ROOT / "shot-list.md").write_text(shot_list(plan), encoding="utf-8")
    (ROOT / "edit-plan.json").write_text(json.dumps(plan, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Rendered {len(frames)} storyboard stills, {len(captions)} caption chunks in {monotonic() - start:.1f} seconds.")


if __name__ == "__main__":
    main()
