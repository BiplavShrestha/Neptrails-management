"""Compose a local photo with the shared Nepte and Nepti artwork."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil

from PIL import Image, ImageDraw, ImageFilter, ImageOps


PROJECT = Path(__file__).resolve().parents[1]
RIG = Path("assets/rigs/character-travel-v001")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def digest(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def bounded(value, minimum, maximum, label):
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValueError(f"{label} must be an integer between {minimum} and {maximum}")
    return value


def character_layers(video, placements, width, height):
    sources = {asset["id"]: asset for asset in read_json(video / "assets/manifest.json")["assets"]}
    rigs = {rig["name"]: rig for rig in read_json(video / RIG / "rigs.json")["rigs"]}
    drawn = set()
    layers = []
    for entry in placements:
        name = entry["name"]
        if name not in {"nepte", "nepti"} or name in drawn:
            raise ValueError("Select Nepte, Nepti, or both once each using lowercase names")
        drawn.add(name)
        x = bounded(entry["x"], 0, width, "x")
        ground = bounded(entry["ground_y"], 0, height, "ground_y")
        scale = bounded(entry["height"], 20, height, "character height")
        rig = rigs[name]
        source = sources[rig["source_asset_id"]]
        original = video / source["path"]
        if digest(original) != source["sha256"] or source["sha256"] != rig["source_sha256"]:
            raise ValueError(f"Reference hash differs for {name}")
        cutout = video / RIG / f"{name}-cutout.png"
        with Image.open(cutout) as opened:
            rgba = opened.convert("RGBA")
        box = rgba.getchannel("A").getbbox()
        if box is None:
            raise ValueError(f"Character layer is empty for {name}")
        image = rgba.crop(box)
        new_width = max(1, round(image.width * scale / image.height))
        image = image.resize((new_width, scale), Image.Resampling.LANCZOS)
        left = x - new_width // 2
        if left < 0 or left + new_width > width or ground < scale:
            raise ValueError(f"Move or resize {name} so the full character fits inside the canvas")
        metadata = {
            "name": name,
            "source_asset_id": source["id"],
            "source_path": source["path"],
            "source_sha256": source["sha256"],
            "reference_approval": source["approval"],
            "cutout_path": str(cutout.relative_to(video)),
            "cutout_sha256": digest(cutout),
        }
        layers.append((ground, x, left, image, metadata))
    if not layers:
        raise ValueError("Select at least one character")
    return sorted(layers, key=lambda layer: layer[0])


def render(brief_path, video, output_dir):
    brief = read_json(brief_path)
    slug = brief["slug"]
    if not isinstance(slug, str) or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,63}", slug):
        raise ValueError("slug must use lowercase letters, digits, and hyphens")
    width = bounded(brief["width"], 64, 4096, "width")
    height = bounded(brief["height"], 64, 4096, "height")
    background = brief_path.parent / brief["background"]
    layers = character_layers(video, brief["characters"], width, height)
    with Image.open(background) as opened:
        canvas = ImageOps.fit(
            ImageOps.exif_transpose(opened).convert("RGB"),
            (width, height), method=Image.Resampling.LANCZOS,
        ).convert("RGBA")

    shadows = Image.new("RGBA", canvas.size)
    draw = ImageDraw.Draw(shadows)
    for ground, x, _, image, _ in layers:
        span = round(image.width * 0.35)
        draw.ellipse(
            (x - span, ground - image.height * 0.025, x + span, ground + image.height * 0.03),
            fill=(12, 17, 16, 130),
        )
    canvas.alpha_composite(shadows.filter(ImageFilter.GaussianBlur(max(3, height / 200))))
    for ground, _, left, image, _ in layers:
        canvas.alpha_composite(image, (left, ground - image.height))

    output_dir.mkdir(parents=True, exist_ok=True)
    for version in range(1, 10000):
        target = output_dir / f"{slug}_v{version:03d}"
        try:
            target.mkdir()
        except FileExistsError:
            continue
        break
    else:
        raise ValueError("No free output version")
    try:
        rgb = canvas.convert("RGB")
        rgb.save(target / "photo.png")
        rgb.save(target / "photo.jpg", quality=94, optimize=True)
        (target / "brief.json").write_text(json.dumps(brief, ensure_ascii=False, indent=2) + "\n")
        metadata = {
            "status": "Rendered for review",
            "dimensions": [width, height],
            "background": {
                "filename": background.name, "sha256": digest(background),
                "credit": brief.get("background_credit"),
            },
            "characters": [layer[-1] for layer in layers],
            "exports": {name: digest(target / name) for name in ["photo.png", "photo.jpg"]},
        }
        (target / "render.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n")
    except Exception:
        shutil.rmtree(target)
        raise
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("brief", type=Path)
    parser.add_argument("--video-root", type=Path, default=PROJECT.parent / "Video Development")
    parser.add_argument("--output-dir", type=Path, default=PROJECT / "outputs")
    args = parser.parse_args()
    try:
        print(render(args.brief, args.video_root, args.output_dir))
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(2, f"Photo render failed: {exc}\n")


if __name__ == "__main__":
    main()
