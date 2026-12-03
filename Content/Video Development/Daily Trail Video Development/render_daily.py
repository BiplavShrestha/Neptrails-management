import argparse
from contextlib import closing
from datetime import datetime, timedelta, timezone
import hashlib
import json
import math
from pathlib import Path
import re
import shutil
import sqlite3
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

HERE = Path(__file__).resolve().parent
STUDIO = HERE.parent / "Infographics"
sys.path.insert(0, str(STUDIO / "agent"))
from reel_audio import synthesize_reel_audio

W, H, FPS = 1080, 1920, 30
BG, INK, MUTED, ACCENT = "#142824", "#f5f1dc", "#b8cdc0", "#ffcc70"
NEPAL = timezone(timedelta(hours=5, minutes=45))


def read_geometry(blob):
    """Read the WGS84 point and line geometry types exported by this workflow."""
    if blob[:2] != b"GP":
        raise ValueError("Expected a GeoPackage geometry")
    envelopes = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}
    pos = 8 + envelopes[(blob[3] >> 1) & 7]
    endian = "<" if blob[3] & 1 else ">"
    if struct.unpack_from(endian + "i", blob, 4)[0] != 4326:
        raise ValueError("Expected EPSG:4326")

    def read(fmt, order):
        nonlocal pos
        value = struct.unpack_from(order + fmt, blob, pos)
        pos += struct.calcsize(order + fmt)
        return value

    def wkb():
        order = "<" if read("B", "<")[0] else ">"
        kind = read("I", order)[0]
        if kind not in (1, 2, 5, 1001, 1002, 1005):
            raise ValueError(f"Unsupported WKB type {kind}")
        coords = "ddd" if kind >= 1000 else "dd"
        if kind % 1000 == 1:
            return read(coords, order)
        count = read("I", order)[0]
        if kind % 1000 == 2:
            return [read(coords, order) for _ in range(count)]
        return [wkb() for _ in range(count)]

    return wkb()


def distance(a, b):
    x1, y1, x2, y2 = map(math.radians, (*a[:2], *b[:2]))
    h = math.sin((y2 - y1) / 2) ** 2
    h += math.cos(y1) * math.cos(y2) * math.sin((x2 - x1) / 2) ** 2
    return 12742017.6 * math.asin(min(1, math.sqrt(h)))


def source_path(root, name):
    path = (root / name).resolve()
    if not path.is_relative_to(root):
        raise ValueError(f"Source is outside the export folder: {name}")
    return path


def get_row(db, table, fid, columns):
    identifier = '"' + table.replace('"', '""') + '"'
    row = db.execute(f"select {columns} from {identifier} where fid = ?", (fid,)).fetchone()
    if row is None:
        raise ValueError(f"Missing feature {fid} in {table}")
    return row


def load_hike(root, brief):
    with closing(sqlite3.connect(source_path(root, brief["geopackage"]).as_uri() + "?mode=ro", uri=True)) as db:
        blob, metadata = get_row(db, brief["track_layer"], brief["track_fid"], "geom, geotracker_meta")
        segments = read_geometry(blob)
        if not segments or any(len(segment) < 2 for segment in segments):
            raise ValueError("Track must contain line segments with at least two points")
        pts = [point for segment in segments for point in segment]
        stops = []
        for item in brief["stops"]:
            layer = item.get("waypoint_layer") or brief["waypoint_layer"]
            photo_slot = int(item.get("photo_slot", 0))
            if not 0 <= photo_slot <= 15:
                raise ValueError(f"Invalid photo slot {photo_slot}")
            waypoint, photo, timestamp, title, note, detail = get_row(
                db, layer, item["fid"], f"geom, PHOTO{photo_slot}, Time, Title, Note, Detail"
            )
            if not photo:
                raise ValueError(f"No photo in {layer} feature {item['fid']} slot {photo_slot}")
            p = read_geometry(waypoint)
            index = min(range(len(pts)), key=lambda i: distance(p, pts[i]))
            stops.append({**item, "waypoint_layer": layer, "photo_slot": photo_slot,
                          "photo": photo, "time": timestamp, "source_title": title,
                          "source_note": note, **({"source_detail": detail} if item.get("transition") else {}),
                          "index": index,
                          "offset_m": round(distance(p, pts[index]), 1)})
    metadata = dict(re.findall(r"<geotracker:(\w+)>([^<]+)</geotracker:\1>", metadata or ""))
    meters = sum(distance(a, b) for segment in segments for a, b in zip(segment, segment[1:]))
    zs = [p[2] for p in pts if len(p) == 3 and math.isfinite(p[2])]
    stats = {
        "geometry_sha256": hashlib.sha256(blob).hexdigest(),
        "points": len(pts),
        "segments": len(segments),
        "geometry_distance_m": round(meters, 2),
        "tracker_distance_m": float(metadata["length"]) if "length" in metadata else None,
        "recorded_duration_s": int(metadata["duration"]) / 1000 if "duration" in metadata else None,
        "start_nepal": datetime.fromisoformat(metadata["creationtime"].replace("Z", "+00:00")).astimezone(NEPAL).isoformat() if "creationtime" in metadata else None,
        "highest_gps_altitude_m": max(zs) if zs else None,
    }
    return segments, stops, stats


def label(draw, xy, value, size, font, color=INK):
    draw.text(xy, str(value), fill=color, font=ImageFont.truetype(font, size))


def map_points(segments, box):
    pts = [p for segment in segments for p in segment]
    scale_x = math.cos(math.radians(pts[0][1]))
    x0, x1 = min(p[0] for p in pts), max(p[0] for p in pts)
    y0, y1 = min(p[1] for p in pts), max(p[1] for p in pts)
    left, top, width, height = box
    scale = min(width / max((x1 - x0) * scale_x, 1e-9), height / max(y1 - y0, 1e-9))
    return [[(left + width / 2 + (x - (x0 + x1) / 2) * scale * scale_x,
              top + height / 2 - (y - (y0 + y1) / 2) * scale) for x, y, *_ in part]
            for part in segments]


def trail(draw, parts, through, width, dot=True):
    points = [p for part in parts for p in part]
    remaining = through + 1
    for part in parts:
        draw.line(part, fill="#4b695e", width=width, joint="curve")
        if remaining > 1:
            draw.line(part[:remaining], fill=ACCENT, width=width, joint="curve")
        remaining -= len(part)
    if dot:
        x, y = points[through]
        r = width + 2
        draw.ellipse((x-r, y-r, x+r, y+r), fill=INK, outline=BG, width=3)


def photo_asset(path):
    with Image.open(path) as original:
        img = ImageOps.exif_transpose(original).convert("RGB")
    size = (W, H)
    if img.width > img.height:
        # Preserve the landscape composition over a full-bleed background.
        backdrop = ImageOps.fit(img, size).filter(ImageFilter.GaussianBlur(42))
        backdrop = Image.blend(backdrop, Image.new("RGB", size, BG), .56)
        inset = ImageOps.contain(img, (W, H))
        backdrop.paste(inset, (0, (H - inset.height) // 2))
        return backdrop
    return ImageOps.fit(img, size, Image.Resampling.LANCZOS)



def satellite_map(folder, segments, width, height):
    from functools import lru_cache
    from nagarjun_terrain_map_v004 import project

    meta = json.loads((folder / "satellite.json").read_text(encoding="utf-8"))
    if meta["crs"] != "EPSG:32645":
        raise ValueError("Satellite map must be georeferenced in EPSG:32645")
    with Image.open(folder / "satellite.png") as source:
        raster = source.convert("RGB")
    west, south, east, north = meta["bounds"]
    rx = raster.width / (east - west)
    ry = raster.height / (north - south)
    projected = [project([point[:2] for point in part]) for part in segments]
    points = [point for part in projected for point in part]
    x0, x1 = min(p[0] for p in points), max(p[0] for p in points)
    y0, y1 = min(p[1] for p in points), max(p[1] for p in points)
    if not (west <= x0 <= x1 <= east and south <= y0 <= y1 <= north):
        raise ValueError("Recorded route extends outside the satellite asset")
    scale = max((x1-x0)/(width-174), (y1-y0)/(height-236))
    if scale <= 0:
        raise ValueError("Satellite view requires a track with nonzero extent")
    if width*scale > east-west or height*scale > north-south:
        raise ValueError("Satellite asset does not cover the route overview")
    half_x, half_y = width*scale/2, height*scale/2
    cx = max(west+half_x, min(east-half_x, (x0+x1)/2))
    cy = max(south+half_y, min(north-half_y, (y0+y1)/2))
    left = cx-half_x
    top = cy+half_y
    if not (left <= x0 <= x1 <= left+width*scale and top-height*scale <= y0 <= y1 <= top):
        raise ValueError("Satellite overview clips the route")
    parts = [[((x-left)/scale, (top-y)/scale) for x,y in part] for part in projected]

    @lru_cache(maxsize=1)
    def view(camera_x, camera_y, zoom):
        m = scale/zoom
        x = left + (camera_x - width/(2*zoom))*scale
        y = top - (camera_y - height/(2*zoom))*scale
        if x < west-.001 or x+width*m > east+.001 or y > north+.001 or y-height*m < south-.001:
            raise ValueError("Satellite camera extends outside the raster")
        image = raster.transform((width,height), Image.Transform.AFFINE,
                                 (m*rx,0,(x-west)*rx,0,m*ry,(north-y)*ry),
                                 Image.Resampling.BILINEAR)
        return Image.blend(image, Image.new("RGB", image.size, "#10291f"), .19)

    evidence = {"raster": str(folder.relative_to(STUDIO) / "satellite.png"),
                "crs": meta["crs"], "scene": meta["scene"], "acquired": meta["date"],
                "raster_bounds_m": meta["bounds"], "track_bounds_m": [x0,y0,x1,y1],
                "overview_bounds_m": [left,top-height*scale,left+width*scale,top],
                "minimum_track_margin_m": min(x0-west,east-x1,y0-south,north-y1),
                "attribution": "Contains modified Copernicus Sentinel data (2025)."}
    return parts, view, evidence

def render(root, brief, segments, stops, stats, out, font):
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("FFmpeg is required")
    logo = Image.open(STUDIO / "assets" / "brand" / "neptrails_logo_white_text.png").convert("RGBA")
    logo = ImageOps.contain(logo, (203, 54))
    photo_led = brief.get("photo_led", False)
    serif = brief.get("display_font", font)
    def canvas():
        im = Image.new("RGB", (W, H), BG)
        im.paste(logo, (W - 67 - logo.width, 103), logo)
        d = ImageDraw.Draw(im)
        label(d, (66, 112), "TODAY ON THE TRAIL", 32, font, ACCENT)
        label(d, (68, 1670), brief["date_label"].upper(), 32, font, MUTED)
        return im, d

    stops = sorted(stops, key=lambda stop: stop["index"])
    map_im, d = canvas()
    label(d, (66, 182), brief["place"], 83 if photo_led else 73, serif)
    map_box = (66, 308, 1014, 1484)
    panel_w, panel_h = map_box[2] - map_box[0], map_box[3] - map_box[1]
    panel = Image.new("RGB", (panel_w, panel_h), "#1e3830")
    parts = map_points(segments, (94, 140, panel_w - 188, panel_h - 280))
    satellite = None
    satellite_config = brief.get("satellite_basemap")
    if satellite_config:
        parts, satellite, satellite_evidence = satellite_map(
            source_path(STUDIO, satellite_config), segments, panel_w, panel_h
        )
        label(d, (69, 1722), satellite_evidence["attribution"], 26, font, MUTED)
    points = [point for part in parts for point in part]
    last = len(points) - 1
    dist = stats["tracker_distance_m"] or stats["geometry_distance_m"]
    label(d, (69, 1518), brief["hook"], 39, font, MUTED)

    hiker = None
    progress_km = []
    hiker_file = brief.get("route_hiker")
    if hiker_file:
        hiker_path = source_path(HERE, hiker_file)
        hiker_sha = hashlib.sha256(hiker_path.read_bytes()).hexdigest()
        with Image.open(hiker_path) as source:
            artwork = source.convert("RGBA")
        hiker = ImageOps.contain(artwork.crop(artwork.getchannel("A").getbbox()), (57, 67))
        cumulative = 0.0
        for segment in segments:
            progress_km.append(cumulative)
            for a, b in zip(segment, segment[1:]):
                cumulative += distance(a, b)
                progress_km.append(cumulative)
        progress_km = [metres * dist / (1000 * cumulative) for metres in progress_km]

    cast = brief.get("participant_cards", [])
    cast_frames = 96 if cast else 0
    if cast:
        cast_card = Image.new("RGB", (W, H), "#102a23")
        cd = ImageDraw.Draw(cast_card)
        label(cd, (66, 125), "TODAY ON THE TRAIL", 30, font, ACCENT)
        label(cd, (66, 234), "Three hikers", 92, serif)
        label(cd, (70, 360), "From the separate 7.11 km recording", 39, font)
        for i, member in enumerate(cast):
            x = 66 + i * 323
            cd.rounded_rectangle((x, 520, x + 302, 1320), radius=28, fill="#1e3830")
            with Image.open(source_path(HERE, member["file"])) as source:
                art = source.convert("RGBA")
            art = ImageOps.contain(art.crop(art.getchannel("A").getbbox()), (278, 605))
            cast_card.paste(art, (x + (302 - art.width) // 2, 1175 - art.height), art)
            cd.text((x + 151, 1241), member["name"], font=ImageFont.truetype(font, 37),
                    fill=INK, anchor="mm")
        label(cd, (70, 1540), brief["date_label"], 36, font, MUTED)

    def route_at(index, zoom=1.0, stop=None, stride=0):
        frame = map_im.copy()
        x, y = points[index]
        # Ease the camera from the full route towards this waypoint.
        t = (zoom - 1.0) / 1.4
        cx = panel_w / 2 + (x - panel_w / 2) * t
        cy = panel_h / 2 + (y - panel_h / 2) * t

        if satellite:
            half_w = panel_w / (2 * zoom)
            half_h = panel_h / (2 * zoom)
            cx = max(half_w, min(panel_w-half_w, cx))
            cy = max(half_h, min(panel_h-half_h, cy))
        local = satellite(cx, cy, zoom).copy() if satellite else panel.copy()
        draw = ImageDraw.Draw(local)

        def project(point):
            return ((point[0] - cx) * zoom + panel_w / 2,
                    (point[1] - cy) * zoom + panel_h / 2)

        dx, dy = project((0, 0))
        spacing = 96 * zoom
        for k in range(-10, 24) if not satellite else ():
            gx, gy = dx + k * spacing, dy + k * spacing
            draw.line((gx, 0, gx, panel_h), fill="#2a483d", width=2)
            draw.line((0, gy, panel_w, gy), fill="#2a483d", width=2)
        projected = [[project(p) for p in part] for part in parts]
        if satellite:
            for part in projected:
                draw.line(part, fill="#162c24", width=17, joint="curve")
        elif photo_led:
            # Scale only the graphics. The illustrated backdrop carries no topography data.
            for part in projected:
                draw.line(part, fill="#254237", width=36, joint="curve")
                draw.line(part, fill="#325446", width=24, joint="curve")
        trail(draw, projected, index, 9 if photo_led else 11, dot=False)
        for item in stops:
            px, py = project(points[item["index"]])
            color = ACCENT if item["index"] <= index else MUTED
            draw.ellipse((px-7, py-7, px+7, py+7), fill=color, outline=BG, width=2)
        px, py = project((x, y))
        if stop:
            r = 23 + round(7 * t)
            draw.ellipse((px-r, py-r, px+r, py+r), outline=ACCENT, width=3)
        draw.ellipse((px-14, py-14, px+14, py+14), fill=INK, outline=BG, width=4)
        if hiker:
            hx = round(max(46, min(panel_w - 46, px)))
            hy = round(max(49, min(panel_h - 49, py - 47)))
            draw.ellipse((hx-43, hy-43, hx+43, hy+43), fill="#16312a", outline=ACCENT, width=3)
            sprite = hiker
            if stride:
                sprite = hiker.copy()
                joint = round(hiker.height * .65)
                legs = hiker.crop((0, joint, hiker.width, hiker.height))
                sprite.paste((0, 0, 0, 0), (0, joint, hiker.width, hiker.height))
                for side, box in enumerate(((0, 0, hiker.width // 2, legs.height),
                                            (hiker.width // 2, 0, hiker.width, legs.height))):
                    leg = legs.crop(box)
                    leg = leg.rotate(stride * (1 if side else -1), Image.Resampling.BICUBIC,
                                     center=(leg.width / 2, 0))
                    sprite.alpha_composite(leg, (box[0], joint))
            local.paste(sprite, (hx - sprite.width // 2, hy - sprite.height // 2), sprite)
        label(draw, (829, 44), "N", 34, font, MUTED)
        draw.polygon(((869, 48), (861, 70), (877, 70)), fill=MUTED)
        frame.paste(local, map_box[:2])
        d = ImageDraw.Draw(frame)
        if stop:
            d.rectangle((66, 1500, 1013, 1634), fill=BG)
            label(d, (69, 1518), stop["title"], 43, font, ACCENT)
        elif index == last:
            d.rectangle((66, 1500, 1013, 1634), fill=BG)
            label(d, (69, 1518), f"{dist / 1000:.2f} km recorded", 43, font, MUTED)
        if hiker and index != last:
            d.rounded_rectangle((765, 1506, 1014, 1588), 18, fill="#254338")
            label(d, (784, 1524), f"{progress_km[index]:.2f} km", 43, font, ACCENT)
        return frame

    def photo_stop(stop):
        frame = photo_asset(source_path(root, stop["photo"]))
        overlay = Image.new("RGBA", (W, H))
        d = ImageDraw.Draw(overlay)
        for y in range(355):
            d.line((0, y, W, y), fill=(12, 24, 20, round(195 * (1 - y / 355))))
        for y in range(1295, H):
            d.line((0, y, W, y), fill=(12, 24, 20, round(240 * ((y - 1295) / (H - 1295)) ** .55)))
        frame = Image.alpha_composite(frame.convert("RGBA"), overlay).convert("RGB")
        d = ImageDraw.Draw(frame)
        if photo_led:
            d.line((70, 1468, 137, 1468), fill=ACCENT, width=4)
            label(d, (68, 1502), stop["title"], 75, serif)
            label(d, (72, 1603), stop["caption"], 37, font)
        else:
            frame.paste(logo, (W - 67 - logo.width, 103), logo)
            label(d, (66, 112), "TODAY ON THE TRAIL", 32, font, ACCENT)
            label(d, (68, 1505), stop["title"], 68, font)
            label(d, (71, 1599), stop["caption"], 36, font, INK)
        if hiker:
            idx = stop["index"]
            inset = route_at(idx).crop(map_box)
            inset.thumbnail((254, 316), Image.Resampling.LANCZOS)
            x, y = W - 68 - inset.width, 117
            bottom = y + inset.height
            d.rounded_rectangle((x-11, y-11, W-57, bottom+119), 14, fill="#142824")
            frame.paste(inset, (x,y))
            label(d, (x+8, bottom+14), f"{progress_km[idx]:.2f} km", 39, font, ACCENT)
            label(d, (x+8, bottom+63), "PHOTO STOP", 21, font, MUTED)
            if satellite:
                label(d, (x+8, bottom+91), "Copernicus Sentinel 2025", 17, font, MUTED)
        return frame

    end, d = canvas()
    label(d, (68, 230), brief["place"], 87, font)
    label(d, (71, 335), "THE HIKE IN NUMBERS", 31, font, MUTED)
    rows = [(f"{dist / 1000:.2f} km", "Recorded distance")]
    if stats["recorded_duration_s"] is not None:
        hours, minutes = divmod(round(stats["recorded_duration_s"] / 60), 60)
        rows.append((f"{hours} h {minutes:02d} min", "Elapsed recording time"))
    if stats["highest_gps_altitude_m"] is not None:
        rows.append((f"{stats['highest_gps_altitude_m']:,.0f} m", "Highest GPS elevation"))
    if stats["start_nepal"]:
        local = datetime.fromisoformat(stats["start_nepal"])
        rows.append((local.strftime("%I:%M %p").lstrip("0"), "Recording start · Nepal time"))
    for i, (number, description) in enumerate(rows):
        y = 475 + i * 255
        d.line((68, y, 1012, y), fill="#456259", width=2)
        label(d, (68, y + 29), number, 83, font, ACCENT)
        label(d, (71, y + 131), description, 36, font, MUTED)

    opening = None
    if photo_led:
        if not stops:
            raise ValueError("The photo-led style requires a photo waypoint")
        opener = next((stop for stop in stops if stop.get("opening_photo")), stops[0])
        cover_path = source_path(root, opener["photo"])
        with Image.open(cover_path) as original:
            cover = ImageOps.exif_transpose(original).convert("RGB")
        background = Image.new("RGB", (W, H), "#f1eee5")
        opening = background.copy()
        cover_image = ImageOps.fit(cover, (W, 1320), centering=(.51, .52))
        opening.paste(cover_image, (0, 600))
        mask = Image.new("L", (W, 370))
        md = ImageDraw.Draw(mask)
        for y in range(370):
            md.line((0, y, W, y), fill=round(255 * y / 369))
        opening.paste(background.crop((0, 600, W, 970)), (0, 600), ImageOps.invert(mask))
        d = ImageDraw.Draw(opening)
        label(d, (75, 173), "TODAY ON THE TRAIL", 32, font, "#385e4e")
        label(d, (69, 237), brief["place"], 144, serif, "#18382d")
        label(d, (76, 432), brief["hook"], 46, font, "#385e4e")
        label(d, (78, 510), brief["date_label"], 30, font, "#385e4e")
        dark_logo = Image.open(STUDIO / "assets" / "brand" / "neptrails_logo.png").convert("RGBA")
        dark_logo = ImageOps.contain(dark_logo, (203, 54))
        opening.paste(dark_logo, (W - 75 - dark_logo.width, 130), dark_logo)

        end = Image.new("RGB", (W, H), "#eeeae0")
        d = ImageDraw.Draw(end)
        end.paste(dark_logo, (W - 75 - dark_logo.width, 130), dark_logo)
        label(d, (75, 173), "TODAY ON THE TRAIL", 32, font, "#385e4e")
        label(d, (69, 242), brief["place"], 112, serif, "#18382d")
        label(d, (76, 401), brief["date_label"], 33, font, "#385e4e")
        # The route stays centered. A pair of optional photographs fits
        # beside it without reducing the route or the numbers below.
        closing_photos = brief.get("closing_photos", [])
        if closing_photos and len(closing_photos) != 2:
            raise ValueError("Choose exactly two closing photographs")
        for x, choice in zip((76, 804), closing_photos):
            layer = choice.get("waypoint_layer") or brief["waypoint_layer"]
            stop = next((candidate for candidate in stops
                         if candidate["fid"] == choice["fid"]
                         and candidate["waypoint_layer"] == layer), None)
            if stop is None:
                raise ValueError(f"Closing photo must refer to a selected waypoint: {choice}")
            with Image.open(source_path(root, stop["photo"])) as original:
                photo = ImageOps.exif_transpose(original).convert("RGB")
            photo = ImageOps.fit(photo, (200, 288), Image.Resampling.LANCZOS,
                                 centering=tuple(choice.get("crop_center", (.5, .5))))
            d.rectangle((x-3, 592, x+202, 885), fill="#cabfa9")
            end.paste(photo, (x, 595))
        end_parts = map_points(segments, (205, 537, 670, 438))
        for part in end_parts:
            d.line(part, fill="#c4cfc2", width=26, joint="curve")
            d.line(part, fill="#9a7331", width=8, joint="curve")
        d.line((76, 1080, 1004, 1080), fill="#b4bcb0", width=2)
        for i, (number, description) in enumerate(rows):
            x, y = 76 + (i % 2) * 478, 1150 + (i // 2) * 235
            label(d, (x, y), number, 69, font, "#18382d")
            label(d, (x, y + 86), description, 29, font, "#385e4e")

    targets = [stop["index"] for stop in stops] + [last]
    starts = [0] + targets[:-1]
    leg_frames = [max(2, round(FPS * (1.15 + 6.5 * (b - a) / max(1, last))))
                  for a, b in zip(starts, targets)]
    zoom_frames, fade_frames, hold_frames = (13, 6, 53) if photo_led else (15, 7, 54)
    if photo_led:
        leg_frames = [max(2, round(FPS * (.58 + 4.7 * (b - a) / max(1, last))))
                      for a, b in zip(starts, targets)]
    if hiker:
        zoom_frames, fade_frames, hold_frames = 10, 5, 47
    intro_frames = 72 if opening is not None else 0
    transition_offsets = {"zoom": zoom_frames + fade_frames, "cut": 0}
    stop_offsets = [transition_offsets[stop.get("transition", "zoom")] for stop in stops]
    stop_frames = [hold_frames + 2 * offset for offset in stop_offsets]
    finish_frames, stats_frames = 30, 6 * FPS
    total_frames = intro_frames + cast_frames + sum(leg_frames) + sum(stop_frames) + finish_frames + stats_frames
    seconds = total_frames / FPS
    paused = [photo_stop(stop) for stop in stops]
    first, finish = route_at(0), route_at(last)
    social = brief.get("social_cut", False)
    if social:
        opening = photo_stop({**stops[0], "title": "Before the city wakes",
                              "caption": "Nagarjun · 28 September 2026"})
        closing = photo_asset(source_path(root, stops[-1]["photo"]))
        shade = Image.new("RGBA", (W, H))
        shade_draw = ImageDraw.Draw(shade)
        for y in range(810, H):
            shade_draw.line((0, y, W, y), fill=(9, 22, 17, min(228, (y - 810) // 2)))
        closing = Image.alpha_composite(closing.convert("RGBA"), shade).convert("RGB")
        draw = ImageDraw.Draw(closing)
        label(draw, (72, 1195), "NAGARJUN / 28 SEPTEMBER", 34, font, ACCENT)
        for i, (number, description) in enumerate(rows):
            x, y = 72 + (i % 2) * 510, 1290 + (i // 2) * 163
            label(draw, (x, y), number, 66, font)
            label(draw, (x, y + 78), description, 29, font)
        total_frames = (13 + 4 * len(paused[1:-1])) * FPS
        seconds = total_frames / FPS

    def social_frames():
        for _ in range(3 * FPS):
            yield opening
        spot = stops[0]
        for n in range(2 * FPS):
            t = n / (2 * FPS - 1)
            yield route_at(round(spot["index"] * min(1, t * 2)),
                           zoom=1 + 1.4 * max(0, 2 * t - 1), stop=spot if t >= .5 else None)
        for photo in paused[1:-1]:
            for _ in range(4 * FPS):
                yield photo
        for n in range(2 * FPS):
            t = n / (2 * FPS - 1)
            yield route_at(round(spot["index"] + (last - spot["index"]) * t))
        for _ in range(6 * FPS):
            yield closing

    def zoom_to_photo(stop, photo):
        target = stop["index"]
        zooms = []
        for n in range(zoom_frames):
            t = n / (zoom_frames - 1)
            eased = t * t * (3 - 2 * t)
            zooms.append(route_at(target, zoom=1 + 1.4 * eased, stop=stop if n else None))
        fades = [Image.blend(zooms[-1], photo, step / (fade_frames + 1))
                 for step in range(1, fade_frames + 1)]
        yield from zooms
        yield from fades
        for _ in range(hold_frames):
            yield photo
        yield from reversed(fades)
        yield from reversed(zooms)

    def frames():
        for step in range(intro_frames):
            if step < intro_frames - 12:
                yield opening
            else:
                yield Image.blend(opening, cast_card if cast else first, (step - (intro_frames - 12) + 1) / 12)
        for step in range(cast_frames):
            yield cast_card if step < cast_frames - 12 else Image.blend(
                cast_card, first, (step - (cast_frames - 12) + 1) / 12)
        for i, (start, target, count) in enumerate(zip(starts, targets, leg_frames)):
            for step in range(count):
                progress = round(start + (target - start) * step / (count - 1))
                stride = 11 * math.sin(step * math.tau / 20) if cast and 0 < step < count - 1 else 0
                yield route_at(progress, stride=stride)
            if i < len(paused):
                if stop_offsets[i]:
                    yield from zoom_to_photo(stops[i], paused[i])
                else:
                    for _ in range(hold_frames):
                        yield paused[i]
        for still, count in ((finish, finish_frames), (end, stats_frames)):
            for _ in range(count):
                yield still

    with TemporaryDirectory(dir=out) as temp:
        audio = Path(temp) / "instrumental.wav"
        synthesize_reel_audio(audio, duration=seconds, bpm=94 if not photo_led else 86)
        render_path = Path(temp) / "review.mp4"
        args = [ffmpeg, "-hide_banner", "-loglevel", "error", "-f", "rawvideo", "-pixel_format",
                "rgb24", "-video_size", f"{W}x{H}", "-framerate", str(FPS), "-i", "pipe:0",
                "-i", str(audio), "-c:v", "libx264", "-preset", "veryfast", "-crf", "19",
                "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart",
                str(render_path)]
        with subprocess.Popen(args, stdin=subprocess.PIPE) as process:
            previous = None
            for frame in social_frames() if social else frames():
                if frame is not previous:
                    raw = frame.tobytes()
                    previous = frame
                process.stdin.write(raw)
            process.stdin.close()
            if process.wait():
                raise RuntimeError("FFmpeg render failed")
        subprocess.run([ffmpeg, "-v", "error", "-xerror", "-i", str(render_path), "-map", "0:v:0",
                        "-map", "0:a:0", "-f", "null", "-"], check=True)
        render_path.replace(out / "today-on-the-trail.mp4")

    scenes = [first, route_at(stops[0]["index"], zoom=2.4, stop=stops[0]), *paused, finish, end] if stops else [first, finish, end]
    if social:
        scenes = [opening, route_at(stops[0]["index"], zoom=2.4, stop=stops[0]),
                  *paused[1:-1], finish, closing]
    if photo_led:
        scenes.insert(0, opening)
    if any(stop.get("transition") for stop in stops):
        scenes = [opening, cast_card, first] if cast else [opening, first]
        for stop, still, offset in zip(stops, paused, stop_offsets):
            if offset:
                scenes.append(route_at(stop["index"], zoom=2.4, stop=stop))
            scenes.append(still)
        scenes.extend([finish, end])
        scenes = [scene for scene in scenes if scene is not None]
    columns = min(6, len(scenes))
    preview = Image.new("RGB", (200 * columns, 356 * math.ceil(len(scenes) / columns)), BG)
    for index, still in enumerate(scenes):
        preview.paste(still.resize((200, 356), Image.Resampling.LANCZOS),
                      (index % columns * 200, index // columns * 356))
    preview.save(out / "preview.jpg", quality=92)
    if cast:
        cast_card.save(out / "participant-card.jpg", quality=94)
    arrival = intro_frames + cast_frames
    timings = []
    for stop, leg, offset, frames_at_stop in zip(stops, leg_frames, stop_offsets, stop_frames):
        arrival += leg
        timings.append({"waypoint_fid": stop["fid"], "route_index": stop["index"],
                        **({"transition": stop["transition"]} if "transition" in stop else {}),
                        "pause_first_frame": arrival,
                        "photo_first_frame": arrival + offset,
                        "photo_hold_frames": hold_frames,
                        "resume_frame": arrival + frames_at_stop})
        arrival += frames_at_stop
    (out / "evidence.json").write_text(json.dumps({
        **({"satellite_basemap": satellite_evidence} if satellite else {}),
        **({"route_hiker": {"file": hiker_file, "sha256": hiker_sha},
            "stop_progress_km": [round(progress_km[stop["index"]], 3) for stop in stops],
            "progress_method": "Segment geodesic distance proportion applied to tracker total."}
            if hiker else {}),
        "brief": brief, "stats": stats, "photo_waypoints": stops,
        "photo_stops": [] if social else timings,
        "render": {"duration_seconds": seconds, "frames": total_frames, "size": [W, H], "fps": FPS},
    }, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("brief", type=Path)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--font", default="bahnschrift.ttf", help="Font filename or path")
    args = parser.parse_args()
    brief = json.loads(args.brief.read_text(encoding="utf-8-sig"))
    root = args.source.resolve(strict=True)
    segments, stops, stats = load_hike(root, brief)
    args.output.mkdir(parents=True, exist_ok=False)
    render(root, brief, segments, stops, stats, args.output, args.font)


if __name__ == "__main__":
    main()
