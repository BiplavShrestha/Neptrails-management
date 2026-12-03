"""Field-footage edition of the free Nagarjun Friday hike. Run from any folder."""
from array import array
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import wave
from xml.etree import ElementTree

from PIL import Image, ImageDraw, ImageFont, ImageOps

import render_nagarjun_dec04_v001 as studio
from infographics_paths import ROOT, verify_character_assets
from reel_audio import synthesize_reel_audio


FF, W, H, FPS = studio.FF, 1080, 1920, 30
FIELD = studio.FIELD
STAGED = studio.PHOTOS / "field-v003"
OUT = ROOT / "outputs/nagarjun-hike-dec04-v003"
VIDEO = OUT / "neptrails-nagarjun-friday-december-04.mp4"
CREAM, INK, GOLD, WHITE = "#F6F1E3", "#123A30", "#F7C54B", "#FFFFFF"
FULL = (0,0,W,H)
# End-exclusive frames. The map geometry and the voice are cut to the same sequence.
BOUNDS = [0,102,202,318,438,535,625,747,820,917,1118]
TIMES = [1.6,5.1,8.3,12.6,16.4,19.3,22.8,26.2,29.1,34.1]


def text(img,x,y,value,size=34,color=INK,bold=False,anchor="lt"):
    studio.en(img,(x,y),value,size,color,bold,anchor)


def nepali(img,x,y,value,size=67,color=INK):
    studio.ne(img,(x,y),value,size,color)


def chip(img,x,y,value,dark=False):
    font=ImageFont.truetype(str(studio.FONTS/"segoeuib.ttf"),27)
    width=round(font.getlength(value))+48
    d=ImageDraw.Draw(img)
    d.rounded_rectangle((x,y,x+width,y+60),radius=29,fill=INK if dark else GOLD)
    text(img,x+24,y+18,value,27,CREAM if dark else INK,True)


def header(img,dark):
    d=ImageDraw.Draw(img)
    if dark:
        d.rounded_rectangle((54,86,391,169),radius=39,fill=CREAM)
    studio.logo(img,(76 if dark else 58,102))
    d.rounded_rectangle((697,92,1024,153),radius=30,fill=INK if dark else "#DFE7DA")
    text(img,860,109,"FRI  /  04 DEC 2026",25,WHITE if dark else INK,True,"mt")


def shade(img,top,bottom,start=.57):
    draw=ImageDraw.Draw(img)
    for y in range(H):
        pos=y/H
        a=round(top*max(0,1-pos/.48)**1.15+bottom*max(0,(pos-start)/(1-start))**.7)
        if a:
            draw.line((0,y,W,y),fill=(6,24,20,min(a,252)))


def lower_text(img,eyebrow,ne,en,detail=None):
    d=ImageDraw.Draw(img)
    d.rectangle((64,1307,140,1315),fill=GOLD)
    text(img,64,1352,eyebrow,29,"#FFDA7A",True)
    nepali(img,59,1441,ne,78,WHITE)
    text(img,63,1566,en,49,WHITE,True)
    if detail:
        text(img,65,1667,detail,30,"#E2E9DF")


def framed(img,chapter,ne,en,metric,caption,photo_credit=None):
    d=ImageDraw.Draw(img)
    header(img,False)
    d.line((61,210,1019,210),fill="#AFB8A8",width=2)
    text(img,62,270,chapter,29,"#526B5A",True)
    nepali(img,59,346,ne,77)
    text(img,64,473,en,49,INK,True)
    d.rectangle((0,1437,W,H),fill=INK)
    d.rectangle((65,1506,139,1514),fill=GOLD)
    text(img,62,1553,metric,49,WHITE,True)
    text(img,64,1651,caption,32,"#E4EADB")
    if photo_credit:
        text(img,62,1378,photo_credit,26,"#445A4B")


def map_panel(mode):
    # North-up route segments and marker positions from the approved poster v005.
    root=ElementTree.parse(FIELD/"NagarjunHikePoster-GIS-v005.svg").getroot()
    by_id={g.get("id"):g for g in root.iter() if g.get("id")}
    panel=Image.new("RGB",(1080,810),"#183C31")
    d=ImageDraw.Draw(panel)
    for x in range(0,1080,88):d.line((x,0,x,810),fill="#23493C",width=1)
    for y in range(0,810,88):d.line((0,y,1080,y),fill="#23493C",width=1)
    def project(x,y):return (round((x-439)*1.04+100),round((y-187)*1.0+98))
    for feature in (2,4,5):
        poly=next(s for s in by_id[f"ntline-{feature}"] if s.tag.endswith("polyline"))
        points=[project(*map(float,pair.split(","))) for pair in poly.get("points").split()]
        d.line(points,fill="#0B261F",width=12,joint="curve")
        d.line(points,fill="#D0AD53",width=5,joint="curve")
    labels={1:("Sitapaila Chowk",14,20),2:("Tergar",14,-45),3:("NepTrails",14,-47),
            4:("Batase Dada",15,-47),5:("White Gumba",18,17),6:("Monkey Trail",-196,14)}
    for fid,(name,dx,dy) in labels.items():
        group=by_id[f"waypoint-{fid}"]
        if fid==1:
            pin=next(s for s in group.iter() if s.tag.endswith("path"))
            coord=re.match(r"M([0-9.]+) ([0-9.]+)",pin.get("d"))
            px,py=map(float,coord.groups())
        else:
            c=next(s for s in group if s.tag.endswith("circle"))
            px,py=float(c.get("cx")),float(c.get("cy"))
        x,y=project(px,py)
        active=fid in ((1,3) if mode=="meet" else (3,6))
        r=14 if active else 9
        if active:d.ellipse((x-22,y-22,x+22,y+22),outline="#F3D781",width=3)
        d.ellipse((x-r,y-r,x+r,y+r),fill=GOLD if active else CREAM,outline=INK,width=3)
        font=ImageFont.truetype(str(studio.FONTS/"segoeuib.ttf"),27)
        label_w=round(font.getlength(name))+17
        d.rounded_rectangle((x+dx-5,y+dy-5,x+dx+label_w,y+dy+33),radius=7,fill="#15392E")
        text(panel,x+dx,y+dy,name,27,GOLD if active else CREAM,True)
    text(panel,1010,44,"N ↑",28,CREAM,True,"rt")
    text(panel,62,756,"RECORDED GPS SEGMENTS",24,"#B5CBAB",True)
    return panel


def spec(i,tmp):
    """Return a transparent title plate and the photo/video visible beneath it."""
    full=i in (0,3,5,7)
    im=Image.new("RGBA",(W,H),(0,0,0,0) if full else CREAM)
    d=ImageDraw.Draw(im)
    win=FULL if full else (0,569,1080,788)
    seek=None; hdr=False; focus=(.5,.5); zoom=.038
    if i==0:
        src=STAGED/"NP-001.jpg"
        focus=(.51,.54)
        shade(im,113,237,.39)
        header(im,True)
        chip(im,64,1159,"FREE HIKE   /   LIMIT 10")
        nepali(im,56,1278,"नागार्जुन हाइक",108,WHITE)
        text(im,64,1441,"Nagarjun Day Hike",64,WHITE,True)
        text(im,66,1571,"Friday, December 4  ·  10:00 AM",42,"#FFE7A3",True)
        text(im,67,1652,"NepTrails, Sitapaila",39,WHITE)
    elif i==1:
        src=STAGED/"kathmandu-valley-pexels-17437720.mp4";seek=4.8
        framed(im,"KATHMANDU VALLEY   /   AERIAL","काठमाडौं उपत्यका","Kathmandu Valley from above",
               "Approx. 11 km","The full Nagarjun day hike","Aerial panorama  ·  Tao Zhang / Pexels")
    elif i in (2,8):
        mode="meet" if i==2 else "return"
        src=tmp/f"{mode}-map.png";map_panel(mode).save(src);zoom=.012
        win=(0,571,1080,810)
        if i==2:
            framed(im,"START   /   SITAPAILA","सितापाइलामा भेटौँ","Meet at the NepTrails office",
                   "10:00 AM  /  Sitapaila","From Sitapaila Chowk, walk 400 m to NepTrails.")
        else:
            framed(im,"RETURN   /   MONKEY TRAIL","मङ्की ट्रेल हुँदै फिर्ता","Back to NepTrails via Monkey Trail",
                   "Monkey Trail  →  NepTrails","Finish at the office in Sitapaila.")
    elif i==3:
        src=FIELD/"TergarOselLing.mov";seek=.37;hdr=True
        shade(im,104,237,.51);header(im,True)
        lower_text(im,"ON THE TRAIL   /   MONASTERY","तेर्गर ओसेल लिङ","Tergar Osel Ling Monastery",
                   "1,501 m  ·  Monastery waypoint")
    elif i==4:
        src=studio.PHOTOS/"seto.jpg";focus=(.56,.50);win=(0,570,1080,745)
        framed(im,"VIEWPOINT   /   WESTERN HILLS","सेतो गुम्बा भ्यू स्पट","White Gumba View Spot",
               "1,570 m  /  Survey waypoint","Seto Gumba appears in the archival photograph.",
               "Seto Gumba, 2013  ·  Ashish Lohorung  ·  CC BY-SA 3.0")
    elif i==5:
        src=FIELD/"Whitegumba Viewspot.mov";seek=.16;hdr=True
        shade(im,202,78,.83);header(im,True)
        text(im,65,288,"VALLEY VIEW   /   NAGARJUN",29,"#FFDF8B",True)
        nepali(im,58,359,"नागार्जुनको डाँडाबाट",73,WHITE)
        text(im,65,482,"A Nagarjun hillside view",47,WHITE,True)
    elif i==6:
        src=FIELD/"BataseDada.MOV";seek=.55
        framed(im,"HIGH POINT   /   NAGARJUN","बतासे डाँडा","Batase Dada",
               "1,611 m  /  Summit waypoint","Morning light near the ridge, November 18.")
    elif i==7:
        src=STAGED/"NP-009.jpg";focus=(.50,.55)
        shade(im,84,229,.54);header(im,True)
        lower_text(im,"NAGARJUN   /   FOREST","वनको गोरेटो","Along a woodland path")
    else:
        src=STAGED/"NP-011.jpg";focus=(.49,.51);win=(0,225,W,550)
        header(im,False)
        d.rectangle((0,775,W,H),fill=INK)
        chip(im,64,855,"FREE HIKE   /   10-PERSON LIMIT")
        nepali(im,63,971,"निःशुल्क हाइक · १० जनासम्म",68,WHITE)
        text(im,65,1103,"Friday, December 4",61,WHITE,True)
        text(im,65,1208,"10:00 AM  ·  NepTrails, Sitapaila",49,"#FFE095",True)
        d.line((65,1330,1015,1330),fill="#637F6B",width=2)
        nepali(im,63,1432,"सिधै मेसेज गर्नुहोस्।",59,WHITE)
        text(im,65,1542,"Message NepTrails to join",39,WHITE,True)
        for n,box in [("nepte",(697,1375,145,170)),("nepti",(864,1366,131,192))]:
            char=Image.open(ROOT/f"assets/rigs/character-travel-v002/{n}-cutout.png").convert("RGBA")
            char.thumbnail(box[2:],studio.LANCZOS);im.alpha_composite(char,box[:2])
    if not full:
        x,y,w,h=win
        d.rectangle((x,y,x+w-1,y+h-1),fill=(0,0,0,0))
    title=tmp/f"title-{i}.png";im.save(title)
    return title,src,win,seek,hdr,focus,zoom


def encode(i,tmp):
    title,src,win,seek,hdr,focus,zoom=spec(i,tmp)
    x,y,w,h=win;frames=BOUNDS[i+1]-BOUNDS[i]
    cmd=[FF,"-v","error","-y","-filter_complex_threads","3"]
    if seek is None:
        photo=ImageOps.exif_transpose(Image.open(src)).convert("RGB")
        photo=ImageOps.fit(photo,(round(w*1.60),round(h*1.60)),method=studio.LANCZOS,centering=focus)
        prepared=tmp/f"photo-{i}.png";photo.save(prepared)
        cmd+=["-i",str(prepared)]
        vf=(f"zoompan=z='1+{zoom}*on/{frames}':x='(iw-iw/zoom)*0.5':"
            f"y='(ih-ih/zoom)*0.50':d={frames}:s={w}x{h}:fps=30,setsar=1")
    else:
        cmd+=["-ss",str(seek),"-i",str(src)]
        vf="fps=30,"
        if hdr:
            vf+="zscale=t=linear:npl=300,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:desat=1.2,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,"
        vf+=f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},setsar=1,tpad=stop_mode=clone:stop_duration=0.25"
    dest=tmp/f"part-{i}.mp4"
    cmd+=["-i",str(title),"-filter_complex",f"[0:v]{vf},pad=1080:1920:{x}:{y}:black[img];[img][1:v]overlay=0:0,format=yuv420p[v]",
          "-map","[v]","-an","-frames:v",str(frames),"-c:v","libx264","-threads","5","-preset","veryfast","-crf","17",
          "-pix_fmt","yuv420p","-color_primaries","bt709","-color_trc","bt709","-colorspace","bt709",
          "-video_track_timescale","30000",str(dest)]
    subprocess.run(cmd,check=True)
    return dest


def soundtrack(tmp):
    edits=[(2.63,5.65,.20),(6.00,8.32,3.73),(8.35,11.79,6.86),(13.98,17.64,10.72),
           (29.16,33.11,15.18),(25.68,28.73,27.40),(33.43,39.35,30.82)]
    with wave.open(str(ROOT/"drafts/voice/nagarjun-hike-user-edited-v001.wav")) as original:
        rate=original.getframerate()
        assert(original.getnchannels(),original.getsampwidth())==(1,2)
        samples=array("h");samples.frombytes(original.readframes(original.getnframes()))
    voice=array("h",[0])*round(rate*BOUNDS[-1]/FPS)
    ramp=round(rate*.015)
    for start,end,at in edits:
        clip=samples[round(start*rate):round(end*rate)]
        for k in range(ramp):
            clip[k]=round(clip[k]*k/ramp);clip[-k-1]=round(clip[-k-1]*k/ramp)
        pos=round(at*rate);voice[pos:pos+len(clip)]=clip
    voice_file=tmp/"voice.wav"
    with wave.open(str(voice_file),"wb") as output:
        output.setparams((1,2,rate,0,"NONE",""));output.writeframes(voice.tobytes())
    music=tmp/"soundtrack.wav"
    synthesize_reel_audio(music,duration=BOUNDS[-1]/FPS,bpm=108,voice_wav=voice_file,
                          sfx_events=[{"time":f/FPS,"kind":"chime" if f==917 else "pop"}
                                      for f in BOUNDS[1:-1]])
    return music


def main():
    verify_character_assets()
    if VIDEO.exists():raise FileExistsError(VIDEO)
    OUT.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="render-",dir=OUT) as directory:
        tmp=Path(directory)
        parts=[encode(i,tmp) for i in range(len(BOUNDS)-1)]
        music=soundtrack(tmp)
        (tmp/"timeline.txt").write_text("".join(f"file '{p.name}'\n" for p in parts),encoding="ascii")
        subprocess.run([FF,"-v","error","-f","concat","-safe","0","-i",str(tmp/"timeline.txt"),"-i",str(music),
                        "-map","0:v","-map","1:a","-c:v","copy","-c:a","aac","-b:a","192k",
                        "-metadata","title=NepTrails | Free Nagarjun Hike | December 4, 2026",
                        "-metadata","comment=Aerial: Tao Zhang / Pexels. Seto Gumba: Ashish Lohorung, CC BY-SA 3.0, cropped. Credits and source links accompanying export.",
                        "-movflags","+faststart",str(tmp/VIDEO.name)],check=True)
        shutil.copyfile(tmp/VIDEO.name,VIDEO)
    subprocess.run([FF,"-v","error","-xerror","-i",str(VIDEO),"-map","0:v","-map","0:a","-f","null","-"],check=True)
    info=json.loads(subprocess.check_output(["ffprobe","-v","error","-count_frames","-show_streams","-show_format","-of","json",str(VIDEO)]))
    v,a=info["streams"]
    assert (v["codec_name"],v["width"],v["height"],v["r_frame_rate"],v["nb_read_frames"],a["codec_name"],a["channels"])==("h264",W,H,"30/1",str(BOUNDS[-1]),"aac",2)
    (OUT/"video-info.json").write_text(json.dumps(info,indent=2),encoding="utf-8")
    sheet=Image.new("RGB",(5*254+16,2*456+12),CREAM)
    for i,t in enumerate(TIMES):
        preview=studio.still_frame(VIDEO,t).resize((249,443),studio.LANCZOS)
        sheet.paste(preview,(8+254*(i%5),8+456*(i//5)))
    sheet.save(OUT/"reel-review-contact-sheet.jpg",quality=94)
    print(VIDEO,hashlib.sha256(VIDEO.read_bytes()).hexdigest(),flush=True)


if __name__=="__main__":
    main()
