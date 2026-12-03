"""Render the December 4 field-photo edit from the supplied Nagarjun project."""
from array import array
import io
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import wave

from PIL import Image, ImageDraw, ImageFont, ImageOps

from infographics_paths import ROOT, find_ffmpeg, verify_character_assets
from reel_audio import synthesize_reel_audio
from reel_studio import TextRenderer


FF = find_ffmpeg()
TEXT = TextRenderer(FF)
FIELD = ROOT.parents[1] / "Poster/Nagarjun"
PHOTOS = ROOT / "assets/poi-photos/2026-12-04"
OUT = ROOT / "outputs/nagarjun-hike-dec04-v001"
MP4 = OUT / "neptrails-nagarjun-friday-december-04.mp4"
W, H, FPS = 1080, 1920, 30
CREAM = "#F5F1E5"
PINE = "#123C31"
INK = "#172F27"
MOSS = "#516458"
GOLD = "#F3BC3B"
FONTS = Path("C:/Windows/Fonts")
LANCZOS = Image.Resampling.LANCZOS
BOUNDS = [0, 130, 267, 381, 467, 605, 732, 932]
TITLES = [
    ("तेर्गर ओसेल लिङ गुम्बा", "Tergar Osel Ling Monastery"),
    ("इचङ्गु नारायण मन्दिर", "Ichangu Narayan Temple"),
    ("बतासे डाँडा", "Batase Dada"),
    ("सेतो गुम्बा भ्यू स्पट", "White Gumba View Spot"),
    ("सितापाइला फर्कने बाटो", "The return to Sitapaila"),
]


def en(im, xy, value, size, color=INK, bold=False, anchor="lt"):
    font = ImageFont.truetype(str(FONTS / ("segoeuib.ttf" if bold else "segoeui.ttf")), size)
    ImageDraw.Draw(im).text(xy, value, font=font, fill=color, anchor=anchor)


def ne(im, xy, value, size, color=INK):
    rgb = tuple(bytes.fromhex(color[1:]))
    sprite = TEXT.render(value, size, rgb, max_width=965)
    im.alpha_composite(sprite, xy)


def logo(im, xy):
    img = Image.open(ROOT / "assets/brand/neptrails_logo.png").convert("RGBA")
    img.thumbnail((293, 64), LANCZOS)
    im.alpha_composite(img, xy)


def standard_header(im, tag):
    d = ImageDraw.Draw(im)
    logo(im, (64, 115))
    en(im, (1016, 131), "FRI   /   04 DEC 2026", 26, PINE, True, "rt")
    d.line((64, 192, 1016, 192), fill="#B5BFB1", width=2)
    d.rounded_rectangle((64, 254, 80, 283), radius=8, fill=GOLD)
    en(im, (99, 256), tag, 25, MOSS, True)


def crop_image(im, path, box, centering=(0.5, 0.5)):
    x, y, w, h = box
    with Image.open(path) as source:
        fitted = ImageOps.fit(ImageOps.exif_transpose(source).convert("RGB"), (w,h), method=LANCZOS, centering=centering)
    im.paste(fitted, (x,y))


def still_frame(path, second):
    data = subprocess.check_output([FF, "-v", "error", "-ss", str(second), "-i", str(path),
                                    "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"])
    return Image.open(io.BytesIO(data)).convert("RGB")


def set_photo_label(im, x, y, text):
    d = ImageDraw.Draw(im)
    font = ImageFont.truetype(str(FONTS / "segoeuib.ttf"), 23)
    width = round(font.getlength(text)) + 38
    d.rounded_rectangle((x,y,x+width,y+52), radius=12, fill=PINE)
    d.text((x+19,y+13), text, font=font, fill=CREAM, anchor="lt")


def route_footer(im, sec, desc, second_line):
    d = ImageDraw.Draw(im)
    y = 1421
    d.rectangle((0,y,W,H), fill=PINE)
    en(im, (65,y+62), desc, 40, CREAM, True)
    en(im, (65,y+125), second_line, 30, "#E0E8D9")
    d.line((65,y+201,1015,y+201), fill="#668575", width=2)
    xs = [88, 302, 545, 750, 989]
    d.line((xs[0],y+254,xs[-1],y+254), fill="#779486", width=3)
    for i,(x,label) in enumerate(zip(xs,["Tergar","Ichangu","Batase","Seto Gumba","Return"])):
        radius = 13 if i==sec else 7
        d.ellipse((x-radius,y+254-radius,x+radius,y+254+radius),
                  fill=GOLD if i==sec else "#B1C6B3")
        en(im, (x,y+290), label, 23, GOLD if i==sec else "#D1DED1", i==sec, "mt")


def shot_art(index, tmp):
    im = Image.new("RGBA", (W,H), CREAM)
    d = ImageDraw.Draw(im)
    # Window is the part of the layout occupied by moving footage or a photo pan.
    source, window, footage = None, None, False
    if index == 0:
        im = Image.new("RGBA", (W,H))
        d = ImageDraw.Draw(im)
        for y in range(H):
            a = round(196 * max(0,1-y/1010) + 200 * max(0,(y-1180)/740))
            d.line((0,y,W,y), fill=(10,38,29,min(a,255)))
        d.rounded_rectangle((63,119,405,200), radius=38, fill=CREAM)
        logo(im,(88,135))
        en(im, (70,297), "KATHMANDU VALLEY   /   NEPAL", 30, "#FFE6A4", True)
        ne(im,(65,383),"नागार्जुन हाइक",105, "#FFFFFF")
        en(im,(70,524),"Nagarjun Day Hike",52,"#FFFFFF",True)
        d.rounded_rectangle((68,1523,1012,1738), radius=32, fill=PINE)
        en(im,(104,1564),"FRIDAY, DECEMBER 4",53,"#FFFFFF",True)
        en(im,(106,1655),"10:00 AM   ·   NepTrails, Sitapaila",36,"#FFE39A",True)
        source = ROOT / "assets/scenes/nagarjun-hike-v001/scene-01-nagarjun-trailhead.jpg"
        window = (0,0,W,H)
    elif index == 6:
        standard_header(im,"FRIDAY HIKE   /   SITAPAILA")
        ne(im,(64,351),"शुक्रबार सँगै हिँडौँ!",80)
        en(im,(64,490),"Meet us in Sitapaila",46,PINE,True)
        d.rounded_rectangle((64,624,1016,1184),radius=30,fill=PINE)
        en(im,(104,697),"FRIDAY  /  DECEMBER 4",42,"#FDEAC2",True)
        en(im,(98,805),"10:00",144,CREAM,True)
        en(im,(524,881),"AM",60,GOLD,True)
        d.line((104,1006,963,1006),fill="#769486",width=2)
        ne(im,(104,1051),"नेप्ट्रेल्स अफिस, सितापाइला",54,"#FFFFFF")
        for name,box in [("nepte",(118,1222,321,330)),("nepti",(551,1205,281,399))]:
            char=Image.open(ROOT/f"assets/rigs/character-travel-v002/{name}-cutout.png").convert("RGBA")
            char.thumbnail(box[2:],LANCZOS)
            im.alpha_composite(char,box[:2])
        d.rectangle((0,1621,W,H),fill=PINE)
        ne(im,(65,1671),"हाइकमा आउन सिधै मेसेज गर्नुहोस्।",46,"#FFFFFF")
        en(im,(66,1761),"Message NepTrails to join",35,GOLD,True)
    else:
        standard_header(im,"NAGARJUN   /   ROUTE MAP" if index==5 else "NAGARJUN   /   ALONG THE TRAIL")
        ne(im,(62,330),TITLES[index-1][0],73)
        en(im,(65,461),TITLES[index-1][1],44,PINE,True)
        if index == 1:
            window,source,footage=(0,581,582,781),FIELD/"TergarOselLing.mov",True
            d.rectangle((582,581,W,1361),fill="#E8E3D4")
            en(im,(622,644),"THE MONASTERY",27,MOSS,True)
            en(im,(622,706),"2017",71,PINE,True)
            en(im,(624,824),"Archive view",34,PINE)
            crop_image(im, PHOTOS/"tergar.jpg",(606,926,451,223))
            en(im,(608,1192),"Photo by Snagina",24,MOSS)
            en(im,(608,1233),"CC BY-SA 4.0",24,MOSS)
            set_photo_label(im,30,1276,"ON THE TRAIL")
            route_footer(im,0,"1,501 m  /  Tergar Osel Ling","From Sitapaila toward the monastery")
        elif index == 2:
            window,source=(0,581,W,768),PHOTOS/"ichangu.jpg"
            set_photo_label(im,36,1268,"PHOTO  /  2024")
            en(im,(65,1368),"Sumanneupane011   ·   CC BY-SA 4.0",25,MOSS)
            route_footer(im,1,"Ichangu Narayan","A temple near the Ichangu Ratomate View Tower")
        elif index == 3:
            window,source,footage=(0,581,W,780),FIELD/"BataseDada.MOV",True
            set_photo_label(im,36,1275,"ON THE TRAIL")
            route_footer(im,2,"1,611 m  /  Batase Dada","The high point of the Nagarjun loop")
        elif index == 4:
            window,source=(0,572,W,620),PHOTOS/"seto.jpg"
            set_photo_label(im,36,1106,"SETO GUMBA  /  2013")
            view = still_frame(FIELD/"Whitegumba Viewspot.mov",1.2)
            im.paste(ImageOps.fit(view,(190,183),method=LANCZOS,centering=(0.5,0.74)),(36,1212))
            en(im,(250,1226),"At the viewpoint",32,INK,True)
            en(im,(250,1283),"Monastery photo by Ashish Lohorung",29,MOSS)
            en(im,(250,1330),"CC BY-SA 3.0",25,MOSS)
            route_footer(im,3,"1,570 m  /  White Gumba View Spot","A hillside look toward the White Monastery")
        else:
            poster=Image.open(FIELD/"NagarjunHikePoster-GIS-v002.png").convert("RGB")
            poster.crop((0,330,3072,1632)).resize((1080,458),LANCZOS).save(tmp/"recorded-route.png")
            source,window=tmp/"recorded-route.png",(0,612,1080,458)
            d.rectangle((0,1070,1080,1302),fill="#E4E4D5")
            en(im,(65,1130),"8.1 km recorded",45,INK,True)
            en(im,(67,1212),"Three GPS track segments",31,MOSS)
            en(im,(65,1354),"GIS map: NepTrails   ·   © OpenStreetMap contributors",25,MOSS)
            route_footer(im,4,"Monkey Trail Junction  →  Sitapaila","Return via the junction at 1,404 m")

    if window and index!=0:
        # Preserve the in-picture caption drawn over the media window.
        x,y,w,h=window
        d.rectangle((x,y,x+w-1,y+h-1),fill=(0,0,0,0))
        if index in (1,2,3,4):
            labels={1:(30,1276,"ON THE TRAIL"),2:(36,1268,"PHOTO  /  2024"),
                    3:(36,1275,"ON THE TRAIL"),4:(36,1106,"SETO GUMBA  /  2013")}
            set_photo_label(im,*labels[index])
    plate=tmp/f"art-{index}.png"
    im.save(plate)
    return plate,source,window,footage


def encode_shot(i,tmp):
    n=BOUNDS[i+1]-BOUNDS[i]
    plate,source,window,footage=shot_art(i,tmp)
    cmd=[FF,"-hide_banner","-loglevel","error","-y","-filter_complex_threads","3"]
    if source:
        x,y,w,h=window
        if footage:
            cmd+=["-i",str(source)]
            vf=f"fps=30,scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1,tpad=stop_mode=clone:stop_duration=0.25"
        else:
            # Supersampling before the subtle pan avoids integer-pixel stepping.
            photo=Image.open(source).convert("RGB")
            photo=ImageOps.fit(photo,(round(w*1.75),round(h*1.75)),method=LANCZOS,
                               centering=(0.56,0.52) if i==4 else (0.5,0.48))
            prepared=tmp/f"prepared-{i}.jpg"
            photo.save(prepared,quality=97)
            cmd+=["-i",str(prepared)]
            vf=(f"zoompan=z='1+0.042*on/{n}':x='(iw-iw/zoom)*0.52':"
                f"y='(ih-ih/zoom)*0.48':d={n}:s={w}x{h}:fps=30,setsar=1")
        cmd+=["-i",str(plate),"-filter_complex",
              f"[0:v]{vf},pad=1080:1920:{x}:{y}:black[b];[b][1:v]overlay=0:0,format=yuv420p[v]","-map","[v]"]
    else:
        cmd+=["-loop","1","-framerate","30","-i",str(plate)]
    part=tmp/f"shot-{i}.mp4"
    cmd+=["-an","-frames:v",str(n),"-c:v","libx264","-threads","5","-preset","veryfast","-crf","17",
          "-pix_fmt","yuv420p","-video_track_timescale","30000",str(part)]
    subprocess.run(cmd,check=True)
    return part


def voice_and_music(tmp):
    # The original artist's voice, cut at pauses. Time-relative / dated lines are omitted.
    edits=[(29.16,33.11,.28),(13.98,17.64,4.63),(17.67,20.99,9.00),
           (21.05,25.58,12.88),(25.68,28.73,20.32),(8.35,11.79,24.55),(37.42,39.35,28.55)]
    with wave.open(str(ROOT/"drafts/voice/nagarjun-hike-user-edited-v001.wav")) as src:
        rate=src.getframerate()
        assert src.getnchannels()==1 and src.getsampwidth()==2
        samples=array("h"); samples.frombytes(src.readframes(src.getnframes()))
    voice=array("h",[0])*round(rate*BOUNDS[-1]/FPS)
    for start,end,at in edits:
        clip=samples[round(start*rate):round(end*rate)]
        ramp=round(.015*rate)
        for f in range(ramp):
            clip[f]=round(clip[f]*f/ramp)
            clip[-f-1]=round(clip[-f-1]*f/ramp)
        pos=round(at*rate);voice[pos:pos+len(clip)]=clip
    wav=tmp/"voice.wav"
    with wave.open(str(wav),"wb") as dst:
        dst.setparams((1,2,rate,0,"NONE",""));dst.writeframes(voice.tobytes())
    music=tmp/"mix.wav"
    synthesize_reel_audio(music,duration=BOUNDS[-1]/FPS,bpm=108,
                          sfx_events=[{"time":f/FPS,"kind":"chime" if f==732 else "pop"} for f in BOUNDS[1:-1]],
                          voice_wav=wav)
    return music


def main():
    verify_character_assets()
    if MP4.exists():
        raise FileExistsError(MP4)
    OUT.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="render-",dir=OUT) as tmpname:
        tmp=Path(tmpname)
        parts=[encode_shot(i,tmp) for i in range(len(BOUNDS)-1)]
        (tmp/"edl.txt").write_text("".join(f"file '{p.name}'\n" for p in parts),encoding="ascii")
        music=voice_and_music(tmp)
        subprocess.run([FF,"-v","error","-y","-f","concat","-safe","0","-i",str(tmp/"edl.txt"),"-i",str(music),
                        "-map","0:v","-map","1:a","-c:v","copy","-c:a","aac","-b:a","192k",
                        "-metadata","title=NepTrails | Nagarjun Day Hike | Friday, December 4, 2026",
                        "-metadata","comment=Photos cropped for layout: Snagina and Sumanneupane011, CC BY-SA 4.0; Ashish Lohorung, CC BY-SA 3.0. Source links in PHOTO-CREDITS.md.",
                        "-movflags","+faststart",str(tmp/MP4.name)],check=True)
        shutil.copyfile(tmp/MP4.name,MP4)
    shutil.copyfile(PHOTOS/"SOURCES.md",OUT/"PHOTO-CREDITS.md")
    subprocess.run([FF,"-v","error","-xerror","-i",str(MP4),"-map","0:v","-map","0:a","-f","null","-"],check=True)
    info=json.loads(subprocess.check_output(["ffprobe","-v","error","-count_frames","-show_streams","-show_format",
                                            "-of","json",str(MP4)]))
    v,a=info["streams"]
    assert (v["width"],v["height"],v["nb_read_frames"],v["r_frame_rate"],a["codec_name"])==(W,H,str(BOUNDS[-1]),"30/1","aac")
    (OUT/"video-info.json").write_text(json.dumps(info,indent=2),encoding="utf-8")
    sheet=Image.new("RGB",(4*255+50,2*454+55),CREAM)
    for i,frame in enumerate([46,201,320,425,528,665,801]):
        thumb=still_frame(MP4,frame/FPS).resize((255,454),LANCZOS)
        sheet.paste(thumb,(10+(i%4)*261,10+(i//4)*476))
    sheet.save(OUT/"reel-review-contact-sheet.jpg",quality=94)
    print(MP4,flush=True)


if __name__=="__main__":
    main()
