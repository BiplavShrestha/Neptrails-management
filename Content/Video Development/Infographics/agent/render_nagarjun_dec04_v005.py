"""Render the December 4 full-screen satellite map and actual locations, in sequence."""
from array import array
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import wave

from PIL import Image, ImageDraw, ImageOps

import nagarjun_satellite_map_v005 as atlas
import render_nagarjun_dec04_v003 as field
from reel_audio import synthesize_reel_audio


OUT=field.ROOT/"outputs/nagarjun-hike-dec04-v005"
VIDEO=OUT/"neptrails-nagarjun-friday-december-04.mp4"
FF,W,H,FPS=field.FF,1080,1920,30
# Scene durations in frames. Map leg IDs are integers; the others are actual images or clips.
SHOTS=[(0,137),("aerial",72),("sunrise",57),(1,109),("tergar",112),
       (2,122),("seto",79),("hillside",75),(3,98),("batase",114),
       (4,112),("woods",82),(5,114),("finish",198)]
FRAMES=sum(n for _,n in SHOTS)
DATA={
    "aerial":(field.STAGED/"kathmandu-valley-pexels-17437720.mp4",4.8,False,(.5,.5),
              "KATHMANDU VALLEY   /   AERIAL","काठमाडौं उपत्यका","Kathmandu Valley from above","Aerial panorama  ·  Tao Zhang / Pexels"),
    "sunrise":(field.STAGED/"NP-001.jpg",None,False,(.47,.52),
               "NAGARJUN DAY HIKE","नागार्जुन हाइक","Friday, December 4","Free hike   ·   10-person limit"),
    "tergar":(field.FIELD/"TergarOselLing.mov",.45,True,(.5,.5),
              "MONASTERY   /   1,501 M","तेर्गर ओसेल लिङ","Tergar Osel Ling Monastery","On the trail in Nagarjun"),
    "seto":(field.studio.PHOTOS/"seto.jpg",None,False,(.55,.43),
            "SETO GUMBA   /   ARCHIVE PHOTO","सेतो गुम्बा","The White Monastery","Ashish Lohorung, 2013  ·  CC BY-SA 3.0"),
    "hillside":(field.FIELD/"Whitegumba Viewspot.mov",.28,True,(.5,.5),
                "NAGARJUN   /   HILLSIDE","डाँडाबाट देखिने दृश्य","A Nagarjun hillside view","Filmed about 728 m from the marked viewpoint"),
    "batase":(field.FIELD/"BataseDada.MOV",.55,False,(.53,.5),
              "MORNING ON THE RIDGE","बतासे डाँडा","Near Batase Dada","November 18   ·   Nagarjun"),
    "woods":(field.STAGED/"NP-009.jpg",None,False,(.50,.53),
             "NAGARJUN   /   WOODLAND","वनको गोरेटो","Along a woodland path","On the return toward Sitapaila"),
    "finish":(field.STAGED/"NP-011.jpg",None,False,(.45,.53),"","","",""),
}


def artwork(key,tmp):
    img=Image.new("RGBA",(W,H));field.shade(img,97,245,.42)
    field.header(img,True)
    if key=="finish":
        panel=ImageDraw.Draw(img)
        panel.rounded_rectangle((48,1001,1032,1770),radius=44,fill=(13,47,38,239),outline="#A4B7A4",width=2)
        field.chip(img,86,1058,"FREE HIKE   /   10-PERSON LIMIT")
        field.nepali(img,82,1174,"निःशुल्क हाइक · १० जनासम्म",66,field.WHITE)
        field.text(img,85,1287,"Friday, December 4",59,field.WHITE,True)
        field.text(img,86,1400,"10:00 AM  ·  NepTrails, Sitapaila",47,"#FFE297",True)
        panel.line((86,1501,988,1501),fill="#71927F",width=2)
        field.nepali(img,84,1556,"सिधै मेसेज गर्नुहोस्।",55,field.WHITE)
        field.text(img,86,1662,"Message NepTrails to join",38,field.WHITE,True)
    else:
        _,_,_,_,tag,ne,en,extra=DATA[key]
        if key=="hillside":
            # The skyline and foreground ridge occupy the lower portion of the clip.
            img=Image.new("RGBA",(W,H));field.shade(img,238,45,.91);field.header(img,True)
            field.text(img,64,297,tag,31,"#FFE49E",True)
            field.nepali(img,59,387,ne,70,field.WHITE)
            field.text(img,63,498,en,50,field.WHITE,True)
            field.text(img,64,598,extra,30,field.WHITE,False)
        else:field.lower_text(img,tag,ne,en,extra)
    plate=tmp/f"{key}-overlay.png";img.save(plate)
    return plate


def encode_file_cmd(frames,destination):
    return ["-an","-frames:v",str(frames),"-c:v","libx264","-threads","4","-crf","17","-preset","veryfast",
            "-pix_fmt","yuv420p","-color_primaries","bt709","-color_trc","bt709","-colorspace","bt709",
            "-video_track_timescale","30000",str(destination)]


def render_location(key,n,tmp):
    src,seek,hdr,focus,*_=DATA[key]
    cmd=[FF,"-v","error","-filter_complex_threads","3"]
    if seek is None:
        photo=ImageOps.exif_transpose(Image.open(src)).convert("RGB")
        prepared=ImageOps.fit(photo,(1760,3128),method=Image.Resampling.LANCZOS,centering=focus)
        fp=tmp/f"{key}-source.jpg";prepared.save(fp,quality=97);cmd+=["-i",str(fp)]
        vf=f"zoompan=z='1+0.04*on/{n}':x='(iw-iw/zoom)*0.5':y='(ih-ih/zoom)*0.5':d={n}:s=1080x1920:fps=30"
    else:
        cmd+=["-ss",str(seek),"-i",str(src)]
        vf="fps=30,"
        if hdr:vf+="zscale=t=linear:npl=300,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:desat=1.2,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,"
        vf+="scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,tpad=stop_mode=clone:stop_duration=0.25"
    dest=tmp/f"{key}.mp4";plate=artwork(key,tmp)
    cmd+=["-i",str(plate),"-filter_complex",f"[0:v]{vf},setsar=1[b];[b][1:v]overlay=0:0,format=yuv420p[v]","-map","[v]"]
    subprocess.run(cmd+encode_file_cmd(n,dest),check=True)


def render_maps(tmp):
    route=atlas.SatelliteRoute();ledger=[]
    for i,n in SHOTS:
        if not isinstance(i,int):continue
        args=[FF,"-v","error","-f","rawvideo","-pixel_format","rgb24","-video_size","1080x1920",
              "-framerate","30","-i","pipe:0"]+encode_file_cmd(n,tmp/f"leg-{i}.mp4")
        with subprocess.Popen(args,stdin=subprocess.PIPE) as encoder:
            for frame in range(n):encoder.stdin.write(route.frame(i,frame,n).tobytes())
            encoder.stdin.close()
            if encoder.wait()!=0:raise RuntimeError(f"Failed to encode map leg {i+1}")
        leg=atlas.LEGS[i]
        ledger.append({"from":atlas.NAMES[leg.start],"to":atlas.NAMES[leg.end],"input_fid_first_last_vertex":leg.lines,
                       "recorded_sections_m":[round(s.length,1) for s in route.sections[i]]})
    return ledger


def make_mix(tmp):
    # Each destination time is aligned to its corresponding shot in the current edit.
    edits=[(2.63,5.65,.40),(6.00,8.32,4.75),(8.35,11.79,7.35),(13.98,17.64,12.55),
           (29.16,33.11,20.55),(25.68,28.73,35.50),(33.43,39.35,43.35)]
    duration=FRAMES/FPS
    with wave.open(str(field.ROOT/"drafts/voice/nagarjun-hike-user-edited-v001.wav")) as source:
        rate=source.getframerate();assert source.getnchannels()==1 and source.getsampwidth()==2
        samples=array("h");samples.frombytes(source.readframes(source.getnframes()))
    voice=array("h",[0])*round(rate*duration);fade=round(.015*rate)
    for start,end,at in edits:
        clip=samples[round(start*rate):round(end*rate)]
        for j in range(fade):
            clip[j]=round(clip[j]*j/fade);clip[-j-1]=round(clip[-j-1]*j/fade)
        pos=round(rate*at)
        assert pos+len(clip)<=len(voice)
        voice[pos:pos+len(clip)]=clip
    fp=tmp/"voice.wav"
    with wave.open(str(fp),"wb") as out:
        out.setparams((1,2,rate,0,"NONE",""));out.writeframes(voice.tobytes())
    cursor=0;events=[]
    for kind,n in SHOTS:
        if cursor:events.append({"time":cursor/FPS,"kind":"chime" if kind=="finish" else "pop"})
        cursor+=n
    soundtrack=tmp/"mix.wav"
    synthesize_reel_audio(soundtrack,duration=duration,sfx_events=events,voice_wav=fp,bpm=108)
    return soundtrack


def finish(tmp,ledger,music):
    cuts=[(tmp/(f"leg-{key}.mp4" if isinstance(key,int) else f"{key}.mp4")) for key,n in SHOTS]
    edl=tmp/"cuts.txt";edl.write_text("".join(f"file '{p.name}'\n" for p in cuts),encoding="ascii")
    ready=tmp/VIDEO.name
    subprocess.run([FF,"-v","error","-f","concat","-safe","0","-i",str(edl),"-i",str(music),"-map","0:v","-map","1:a",
                    "-c:v","copy","-c:a","aac","-b:a","192k","-metadata","title=Nagarjun hike | December 4 | Satellite route tour",
                    "-metadata","comment=Contains modified Copernicus Sentinel data (2025). Aerial: Tao Zhang / Pexels; Seto Gumba photo: Ashish Lohorung / CC BY-SA 3.0 (cropped). Media credits accompany export.","-movflags","+faststart",str(ready)],check=True)
    subprocess.run([FF,"-v","error","-xerror","-i",str(ready),"-map","0:v","-map","0:a","-f","null","-"],check=True)
    info=json.loads(subprocess.check_output(["ffprobe","-v","error","-count_frames","-show_format","-show_streams","-of","json",str(ready)]))
    v,a=info["streams"]
    assert (v["codec_name"],v["width"],v["height"],v["nb_read_frames"],v["r_frame_rate"],a["codec_name"],a["channels"])==("h264",W,H,str(FRAMES),"30/1","aac",2)
    info["format"]["filename"]=str(VIDEO.resolve())
    (OUT/"video-info.json").write_text(json.dumps(info,indent=2),encoding="utf-8")
    (OUT/"map-leg-geometry.json").write_text(json.dumps(ledger,indent=2),encoding="utf-8")
    sheet=Image.new("RGB",(7*221+8,2*393+12),field.CREAM)
    cursor=0
    for idx,(key,n) in enumerate(SHOTS):
        thumb=field.studio.still_frame(ready,(cursor+.62*n)/FPS).resize((215,382),Image.Resampling.LANCZOS)
        sheet.paste(thumb,(6+221*(idx%7),6+393*(idx//7)));cursor+=n
    sheet.save(OUT/"reel-review-contact-sheet.jpg",quality=95)
    shutil.copyfile(ready,VIDEO)


def main():
    field.verify_character_assets()
    if VIDEO.exists():raise FileExistsError(VIDEO)
    OUT.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="render-",dir=OUT) as directory:
        tmp=Path(directory)
        with ThreadPoolExecutor(max_workers=3) as pool:
            maps=pool.submit(render_maps,tmp);audio=pool.submit(make_mix,tmp)
            for key,n in SHOTS:
                if isinstance(key,str):render_location(key,n,tmp)
            ledger=maps.result();music=audio.result()
        finish(tmp,ledger,music)
    print(VIDEO,hashlib.sha256(VIDEO.read_bytes()).hexdigest(),flush=True)


if __name__=="__main__":
    main()
