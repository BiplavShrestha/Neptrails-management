"""Create a trail photo journal from timestamped, geotagged photographs."""
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import json
import shutil
import subprocess

from PIL import Image, ImageDraw, ImageFont
from render_daily import (ACCENT, BG, FPS, H, INK, MUTED, W, label,
                          map_points, photo_asset, source_path, synthesize_reel_audio)


def photo_metadata(path):
    with Image.open(path) as image:
        exif = image.getexif()
        date = exif.get_ifd(34665)[36867]
        gps = exif.get_ifd(34853)

    def degrees(values, ref):
        d, m, s = map(float, values)
        return (d + m / 60 + s / 3600) * (-1 if ref in ("S", "W") else 1)

    lat = degrees(gps[2], gps[1])
    lon = degrees(gps[4], gps[3])
    if not (-90 <= lat <= 90 and -180 <= lon <= 180) or (lat, lon) == (0, 0):
        raise ValueError(f"Invalid GPS coordinates in {path}")
    return datetime.strptime(date, "%Y:%m:%d %H:%M:%S"), (lon, lat)


def render(root, date, brief, out):
    stops = []
    for item in brief["photos"]:
        timestamp, coordinate = photo_metadata(source_path(root, item["file"]))
        if timestamp.date().isoformat() != date:
            raise ValueError(f"Unexpected capture date for {item['file']}: {timestamp}")
        stops.append({**item, "timestamp": timestamp.isoformat(), "coordinate": coordinate})
    stops.sort(key=lambda s: s["timestamp"])
    if not stops:
        raise ValueError("Select one or more geotagged photos")
    points = map_points([[s["coordinate"] for s in stops]], (173, 561, 734, 762))[0]
    date_label = datetime.fromisoformat(date).strftime("%d %B %Y")

    def shot(stop, title, subtitle):
        img = photo_asset(source_path(root, stop["file"]))
        shade = Image.new("RGBA", img.size)
        d = ImageDraw.Draw(shade)
        for y in range(1270, H):
            d.line((0, y, W, y), fill=(12,24,20,round(243*((y-1270)/(H-1270))**.6)))
        img = Image.alpha_composite(img.convert("RGBA"), shade).convert("RGB")
        d = ImageDraw.Draw(img)
        d.line((70,1416,140,1416),fill=ACCENT,width=5)
        label(d, (70,1455), title, 70, "georgia.ttf", INK)
        label(d, (74,1560), subtitle, 36, "bahnschrift.ttf", INK)
        return img

    def overview(active=None):
        img = Image.new("RGB", (W,H), BG)
        d = ImageDraw.Draw(img)
        label(d,(75,148),"TODAY ON THE TRAIL",32,"bahnschrift.ttf",ACCENT)
        label(d,(70,237),"Photo stops",85,"georgia.ttf")
        label(d,(75,370),date_label,38,"bahnschrift.ttf",MUTED)
        d.rounded_rectangle((68,488,1012,1396),26,fill="#203f34")
        for x in range(117,1012,95):
            d.line((x,543,x,1340),fill="#32564a",width=2)
        for y in range(543,1341,95):
            d.line((117,y,964,y),fill="#32564a",width=2)
        label(d,(924,552),"N",27,"bahnschrift.ttf",MUTED)
        for i,(x,y) in enumerate(points):
            fill = ACCENT if active is None or i==active else MUTED
            if i==active:
                d.ellipse((x-36,y-36,x+36,y+36),outline=ACCENT,width=3)
            d.ellipse((x-21,y-21,x+21,y+21),fill=fill,outline=BG,width=3)
            d.text((x,y+1),str(i+1),font=ImageFont.truetype("bahnschrift.ttf",21),fill=BG,anchor="mm")
        label(d,(74,1470),stops[active]["title"] if active is not None else f"{len(stops)} photographed stops",45,"georgia.ttf")
        label(d,(74,1563),"Locations from photo GPS",34,"bahnschrift.ttf",MUTED)
        return img

    scenes = [(shot(stops[brief["opening_index"]],brief["title"],date_label), 66)]
    for i,stop in enumerate(stops):
        scenes.extend([(overview(i),29),(shot(stop,stop["title"],stop["caption"]),65)])
    scenes.append((overview(),100))
    total_frames = sum(n for _,n in scenes)
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise RuntimeError("FFmpeg is required")
    out.mkdir(parents=True,exist_ok=False)
    with TemporaryDirectory(dir=out) as temp:
        audio = Path(temp)/"instrumental.wav"
        movie = Path(temp)/"review.mp4"
        synthesize_reel_audio(audio,duration=total_frames/FPS,bpm=86)
        with subprocess.Popen([ffmpeg,"-v","error","-f","rawvideo","-pixel_format","rgb24",
                               "-video_size",f"{W}x{H}","-framerate",str(FPS),"-i","pipe:0",
                               "-i",str(audio),"-c:v","libx264","-preset","veryfast","-crf","19",
                               "-pix_fmt","yuv420p","-c:a","aac","-movflags","+faststart",str(movie)],
                              stdin=subprocess.PIPE) as proc:
            for frame,count in scenes:
                rgb = frame.tobytes()
                for _ in range(count):
                    proc.stdin.write(rgb)
            proc.stdin.close()
            if proc.wait():
                raise RuntimeError("Reel encoding failed")
        subprocess.run([ffmpeg,"-v","error","-xerror","-i",str(movie),"-map","0:v:0","-map","0:a:0","-f","null","-"],check=True)
        movie.replace(out/"today-on-the-trail.mp4")
    key = [scenes[0][0]]+[scenes[2*i+2][0] for i in range(len(stops))]+[scenes[-1][0]]
    preview = Image.new("RGB",(180*len(key),320),BG)
    for i,img in enumerate(key):
        preview.paste(img.resize((180,320),Image.Resampling.LANCZOS),(180*i,0))
    preview.save(out/"preview.jpg",quality=90)
    (out/"evidence.json").write_text(json.dumps({"date":date,"title":brief["title"],
        "photo_stops":stops,"map":"Independent EXIF photo positions in capture order. No connecting route.",
        "video_seconds":total_frames/FPS,"video_frames":total_frames},indent=2)+"\n",encoding="utf-8")


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("date")
    args.add_argument("--source",type=Path,required=True)
    args.add_argument("--output",type=Path,required=True)
    opts = args.parse_args()
    briefs = json.loads(Path(__file__).with_name("photo-journals.json").read_text(encoding="utf-8"))
    render(opts.source.resolve(strict=True),opts.date,briefs[opts.date],opts.output)


if __name__ == "__main__":
    main()
