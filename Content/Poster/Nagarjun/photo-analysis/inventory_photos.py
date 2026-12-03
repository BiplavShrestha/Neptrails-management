r"""Index the Nagarjun Drive photographs and create numbered contact sheets.

Usage: python inventory_photos.py "G:\path\to\Photos Nagarjun Trails"
"""

import argparse
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps
from PIL.ExifTags import IFD


IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".heic", ".webp", ".tif", ".tiff"}


def coordinate(value, reference, limit, positive, negative):
    if not value or len(value) != 3:
        return None
    if isinstance(reference, bytes):
        reference = reference.decode("ascii").strip("\x00")
    if reference not in (positive, negative):
        return None
    degrees, minutes, seconds = map(float, value)
    result = degrees + minutes / 60 + seconds / 3600
    if not (0 <= degrees <= limit and 0 <= minutes < 60 and 0 <= seconds < 60 and result <= limit):
        return None
    return round(-result if reference == negative else result, 8)


def media_role(relative):
    parts = {part.casefold() for part in relative.parts[:-1]}
    if "instagram posts" in parts:
        return "social artwork"
    if "resized" in parts:
        return "resized export"
    if " copy" in relative.stem.casefold():
        return "named copy"
    return "source candidate"


def read_image(path, relative, asset_id):
    with Image.open(path) as photo:
        exif = photo.getexif()
        dates = exif.get_ifd(IFD.Exif)
        gps = exif.get_ifd(IFD.GPSInfo)
        thumb = ImageOps.exif_transpose(photo).convert("RGB")
        width, height = thumb.size
        thumb.thumbnail((318, 194))

    lat = coordinate(gps.get(2), gps.get(1), 90, "N", "S")
    lon = coordinate(gps.get(4), gps.get(3), 180, "E", "W")
    timestamp = dates.get(36867)
    offset = dates.get(36881)
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    return {
        "id": asset_id,
        "file": relative.as_posix(),
        "role": media_role(relative),
        "width": width,
        "height": height,
        "capture_time_original": timestamp,
        "capture_offset_original": offset,
        "camera": exif.get(272),
        "gps_tags_present": bool(gps),
        "latitude": lat if lon is not None else None,
        "longitude": lon if lat is not None else None,
        "coordinate_source": "embedded EXIF (camera)" if lat is not None and lon is not None else "unresolved",
        "sha256": digest,
    }, thumb


def render_sheet(group, output):
    sheet = Image.new("RGB", (1020, 1050), "#F5F1E5")
    draw = ImageDraw.Draw(sheet)
    for index, (row, thumb) in enumerate(group):
        x = 12 + (index % 3) * 337
        y = 10 + (index // 3) * 260
        draw.rectangle((x, y, x + 318, y + 194), fill="#263A32")
        sheet.paste(thumb, (x + (318 - thumb.width) // 2, y + (194 - thumb.height) // 2))
        draw.text((x, y + 203), f"{row['id']}  {Path(row['file']).name}", fill="#172F27")
        shot = row["capture_time_original"] or "Capture time absent"
        status = "GPS in EXIF" if row["latitude"] is not None else "GPS unavailable"
        draw.text((x, y + 221), f"{shot}  |  {status}", fill="#172F27")
        draw.text((x, y + 238), row["role"], fill="#172F27")
    sheet.save(output, quality=92)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("media_root", type=Path)
    args = parser.parse_args()
    root = args.media_root.resolve(strict=True)
    output = Path(__file__).resolve().parent
    paths = sorted(
        (p for p in root.rglob("*") if p.is_file() and p.suffix.casefold() in IMAGE_SUFFIXES),
        key=lambda p: (len(p.relative_to(root).parts), p.relative_to(root).as_posix().casefold()),
    )
    if not paths:
        raise SystemExit(f"No supported photographs in {root}")
    items = [
        read_image(path, path.relative_to(root), f"NP-{index:03d}")
        for index, path in enumerate(paths, start=1)
    ]
    rows = [row for row, _ in items]
    (output / "photo-inventory.json").write_text(
        json.dumps({"media_root": str(root), "photos": rows}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    for start in range(0, len(items), 12):
        render_sheet(items[start:start + 12], output / f"contact-sheet-{start // 12 + 1:02d}.jpg")
    print(f"Indexed {len(rows)} photos, {sum(row['latitude'] is not None for row in rows)} with embedded EXIF GPS")


if __name__ == "__main__":
    main()
