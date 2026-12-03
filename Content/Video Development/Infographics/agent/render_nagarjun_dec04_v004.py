"""Terrain-led December 4 Reel. Requires Pillow, FFmpeg and GDAL's gdaltransform."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageOps

import nagarjun_terrain_map_v004 as mapper
import render_nagarjun_dec04_v003 as field


FF, W, H, FPS = field.FF, 1080, 1920, 30
MEDIA_H=H-mapper.TOTAL
OUT=field.ROOT/"outputs/nagarjun-hike-dec04-v004"
VIDEO=OUT/"neptrails-nagarjun-friday-december-04.mp4"
CREAM, INK, GOLD=field.CREAM,field.INK,field.GOLD


def en(im,x,y,value,size,color=INK,bold=False):
    field.studio.en(im,(x,y),value,size,color,bold)


def ne(im,x,y,value,size,color=INK,max_width=962):
    rgb=tuple(bytes.fromhex(color[1:]))
    shaped=field.studio.TEXT.render(value,size,rgb,max_width=max_width)
    im.alpha_composite(shaped,(x,y))


def gradient(im,start,alpha):
    d=ImageDraw.Draw(im)
    for y in range(start,MEDIA_H):
        p=(y-start)/(MEDIA_H-start)
        d.line((0,y,W,y),fill=(8,27,21,round(alpha*p**.70)))


def pill(im,x,y,label):
    field.chip(im,x,y,label)


def side_title(im,kind,headline,english_lines,detail,x=471):
    d=ImageDraw.Draw(im)
    d.rectangle((x,60,x+60,67),fill="#DDA824")
    en(im,x,102,kind,26,"#4C6A55",True)
    ne(im,x,164,headline,62,max_width=W-x-46)
    top=264
    for line in english_lines:
        en(im,x,top,line,42,INK,True);top+=58
    for j,line in enumerate(detail):
        en(im,x,top+34+j*40,line,27,"#365647")


def bottom_shot(i,tmp):
    im=Image.new("RGBA",(W,MEDIA_H),CREAM)
    d=ImageDraw.Draw(im);seek=None;hdr=False;focus=(.5,.5)
    if i in (0,1,6):
        im=Image.new("RGBA",(W,MEDIA_H));d=ImageDraw.Draw(im)
        win=(0,0,W,MEDIA_H)
        gradient(im,0,240)
        if i==0:
            src=field.STAGED/"NP-001.jpg";focus=(.5,.53)
            pill(im,52,106,"FREE HIKE   /   LIMIT 10")
            ne(im,50,206,"नागार्जुन हाइक",78,"#FFFFFF")
            en(im,54,326,"Nagarjun Day Hike",52,"#FFFFFF",True)
            en(im,56,438,"Friday, Dec 4   ·   10:00 AM",38,"#FFE398",True)
            en(im,56,506,"Meet at NepTrails, Sitapaila",31,"#FFFFFF")
        elif i==1:
            src=field.STAGED/"kathmandu-valley-pexels-17437720.mp4";seek=4.8
            pill(im,52,218,"KATHMANDU VALLEY   /   AERIAL")
            ne(im,50,309,"करिब ११ किलोमिटर",66,"#FFFFFF")
            en(im,55,414,"Approx. 11 km for the full hike",43,"#FFFFFF",True)
            en(im,56,505,"Aerial panorama  ·  Tao Zhang / Pexels",27,"#FFE9B8")
        else:
            src=field.FIELD/"BataseDada.MOV";seek=.55
            pill(im,52,230,"04   /   HIGH POINT")
            ne(im,50,321,"बतासे डाँडा",65,"#FFFFFF")
            en(im,55,425,"Batase Dada  ·  1,611 m",47,"#FFFFFF",True)
            en(im,55,508,"Morning view near the summit, November 18.",29,"#F4E9CB")
    elif i==2:
        src=field.STAGED/"NP-008.jpg";win=(712,0,368,MEDIA_H);focus=(.43,.55)
        pill(im,50,60,"01   /   MEETUP")
        ne(im,48,158,"सितापाइलामा भेटौँ",64,max_width=630)
        en(im,48,256,"10:00 AM",78,INK,True)
        en(im,52,371,"NepTrails office, Sitapaila",41,INK,True)
        en(im,53,457,"Walk 400 m from Sitapaila Chowk.",32,"#3D5D4B")
    elif i==3:
        src=field.FIELD/"TergarOselLing.mov";seek=.37;hdr=True;win=(0,0,426,MEDIA_H)
        side_title(im,"02   /   MONASTERY","तेर्गर गुम्बा",["Tergar Osel Ling","Monastery"],
                   ["1,501 m · Monastery waypoint"])
    elif i==4:
        src=field.studio.PHOTOS/"seto.jpg";win=(0,0,W,299);focus=(.55,.50)
        en(im,53,326,"03   /   WHITE GUMBA VIEW SPOT",27,"#546B55",True)
        ne(im,50,377,"सेतो गुम्बा भ्यू स्पट",53,max_width=698)
        en(im,54,475,"1,570 m  ·  Survey waypoint",32,INK,True)
        en(im,54,536,"Seto Gumba photo, 2013  ·  Ashish Lohorung  ·  CC BY-SA 3.0",24,"#48634F")
    elif i==5:
        src=field.FIELD/"Whitegumba Viewspot.mov";seek=.16;hdr=True;win=(0,0,426,MEDIA_H)
        side_title(im,"NAGARJUN   /   FIELD FOOTAGE","डाँडाबाट दृश्य",["A Nagarjun","hillside view"],
                   ["The camera was about 728 m","from the White Gumba waypoint."])
        d.polygon([(475,526),(485,536),(475,546),(465,536)],fill="#248B92")
        en(im,499,520,"Camera position on map",26,"#196168",True)
    elif i==7:
        src=field.STAGED/"NP-009.jpg";win=(0,0,426,MEDIA_H);focus=(.50,.57)
        side_title(im,"NAGARJUN   /   WOODLAND","वनको गोरेटो",["Along a","woodland path"],
                   ["On the way back to Sitapaila."])
    elif i==8:
        src=field.STAGED/"NP-011.jpg";win=(712,0,368,MEDIA_H)
        pill(im,50,63,"05   /   RETURN")
        ne(im,49,170,"मङ्की ट्रेल हुँदै फिर्ता",54,max_width=630)
        en(im,52,277,"Monkey Trail Junction",42,INK,True)
        en(im,53,359,"1,404 m  →  Sitapaila office",35,"#3B5C49")
        en(im,53,463,"Meet and finish at NepTrails.",30,INK,True)
    else:
        src=None;win=None
        d.rectangle((0,0,W,MEDIA_H),fill=INK)
        pill(im,52,50,"FREE HIKE   /   10-PERSON LIMIT")
        ne(im,50,147,"निःशुल्क हाइक · १० जनासम्म",59,"#FFFFFF")
        en(im,52,247,"Friday, December 4  ·  10:00 AM",49,"#FFFFFF",True)
        en(im,54,332,"NepTrails office, Sitapaila",39,"#FFE49C",True)
        d.line((53,421,1022,421),fill="#617F6B",width=2)
        ne(im,52,463,"सिधै मेसेज गर्नुहोस्।",45,"#FFFFFF")
        en(im,53,540,"Message NepTrails to join",31,"#FFFFFF",True)
        for name,rect in [("nepte",(803,450,92,119)),("nepti",(928,438,82,132))]:
            char=Image.open(field.ROOT/f"assets/rigs/character-travel-v002/{name}-cutout.png").convert("RGBA")
            char.thumbnail(rect[2:],field.studio.LANCZOS);im.alpha_composite(char,rect[:2])
    if win and i not in (0,1,6):
        x,y,w,h=win
        d.rectangle((x,y,x+w-1,y+h-1),fill=(0,0,0,0))
    plate=tmp/f"lower-{i}.png";im.save(plate)
    return plate,src,win,seek,hdr,focus


def encode_lower(tmp):
    parts=[]
    for i,(start,end) in enumerate(zip(field.BOUNDS,field.BOUNDS[1:])):
        n=end-start
        title,src,win,seek,hdr,focus=bottom_shot(i,tmp)
        cmd=[FF,"-v","error","-y","-filter_complex_threads","2"]
        if src:
            x,y,w,h=win
            if seek is None:
                image=ImageOps.exif_transpose(Image.open(src)).convert("RGB")
                image=ImageOps.fit(image,(round(w*1.7),round(h*1.7)),method=Image.Resampling.LANCZOS,centering=focus)
                prep=tmp/f"source-{i}.jpg";image.save(prep,quality=97)
                cmd+=["-i",str(prep)]
                vf=(f"zoompan=z='1+0.035*on/{n}':x='(iw-iw/zoom)*.5':y='(ih-ih/zoom)*.5':d={n}:s={w}x{h}:fps=30")
            else:
                cmd+=["-ss",str(seek),"-i",str(src)]
                vf="fps=30,"
                if hdr:
                    vf+="zscale=t=linear:npl=300,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:desat=1.2,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,"
                vf+=f"scale={w}:{h}:force_original_aspect_ratio=increase,crop={w}:{h},tpad=stop_mode=clone:stop_duration=1"
            cmd+=["-i",str(title),"-filter_complex",f"[0:v]{vf},setsar=1,pad={W}:{MEDIA_H}:{x}:{y}[b];[b][1:v]overlay,format=yuv420p[v]","-map","[v]"]
        else:
            cmd+=["-loop","1","-framerate","30","-i",str(title)]
        part=tmp/f"part-{i}.mp4"
        subprocess.run(cmd+["-an","-frames:v",str(n),"-c:v","libx264","-threads","3","-preset","veryfast",
                            "-crf","16","-pix_fmt","yuv420p","-video_track_timescale","30000",str(part)],check=True)
        parts.append(part)
    edl=tmp/"illustrations.txt";edl.write_text("".join(f"file '{p.name}'\n" for p in parts),encoding="ascii")
    return edl


def encode_program(tmp):
    # The map, field inserts and original voice mix have no shared render intermediates.
    with ThreadPoolExecutor(max_workers=3) as pool:
        map_task=pool.submit(mapper.encode,tmp,field.BOUNDS[-1])
        inserts=pool.submit(encode_lower,tmp)
        sound=pool.submit(field.soundtrack,tmp)
        edl=inserts.result()
        music=sound.result()
        top,evidence=map_task.result()
    output=tmp/VIDEO.name
    # Rebuild timestamps from frame order so concatenated inserts cannot drift.
    decode = [FF, "-v", "error"]
    raw = ["-map", "0:v:0", "-pix_fmt", "rgb24", "-f", "rawvideo", "-fps_mode", "passthrough", "pipe:1"]
    encode = [FF, "-v", "error", "-f", "rawvideo", "-pixel_format", "rgb24",
              "-video_size", f"{W}x{H}", "-framerate", str(FPS), "-i", "pipe:0",
              "-i", str(music), "-map", "0:v", "-map", "1:a", "-pix_fmt", "yuv420p",
              "-vf", "scale=out_color_matrix=bt709", "-c:v", "libx264", "-threads", "6",
              "-preset", "veryfast", "-crf", "17", "-color_primaries", "bt709",
              "-color_trc", "bt709", "-colorspace", "bt709", "-c:a", "aac", "-b:a", "192k",
              "-metadata", "title=NepTrails | Nagarjun Hike and Terrain Map | December 4, 2026",
              "-metadata", "comment=Relief: Copernicus DEM GLO-30. See accompanying credits.",
              "-movflags", "+faststart", str(output)]
    with subprocess.Popen(decode + ["-i", str(top)] + raw, stdout=subprocess.PIPE) as upper, \
         subprocess.Popen(decode + ["-f", "concat", "-safe", "0", "-i", str(edl)] + raw, stdout=subprocess.PIPE) as lower, \
         subprocess.Popen(encode, stdin=subprocess.PIPE) as encoder:
        try:
            for frame in range(field.BOUNDS[-1]):
                map_image = upper.stdout.read(W * mapper.TOTAL * 3)
                insert = lower.stdout.read(W * MEDIA_H * 3)
                if len(map_image) != W * mapper.TOTAL * 3 or len(insert) != W * MEDIA_H * 3:
                    raise RuntimeError(f"Incomplete source frame {frame}: map {len(map_image)}, insert {len(insert)}")
                encoder.stdin.write(map_image)
                encoder.stdin.write(insert)
        finally:
            encoder.stdin.close()
            upper.stdout.close()
            lower.stdout.close()
        if encoder.wait():
            raise RuntimeError("Final encoding failed")
    subprocess.run([FF,"-v","error","-xerror","-i",str(output),"-map","0:v","-map","0:a","-f","null","-"],check=True)
    info=json.loads(subprocess.check_output(["ffprobe","-v","error","-count_frames","-show_streams","-show_format","-of","json",str(output)]))
    v,a=info["streams"]
    observed = (v["codec_name"], v["width"], v["height"], v["r_frame_rate"], v["nb_read_frames"], a["codec_name"], a["channels"])
    expected = ("h264", W, H, "30/1", str(field.BOUNDS[-1]), "aac", 2)
    assert observed == expected, (observed, expected)
    info["format"]["filename"]=str(VIDEO.resolve())
    (OUT/"video-info.json").write_text(json.dumps(info,indent=2),encoding="utf-8")
    (OUT/"gis-check.json").write_text(json.dumps(evidence,indent=2),encoding="utf-8")
    outputs=[(field.TIMES,"reel-review-contact-sheet.jpg",5,249,443,False),
             ([.4,5.8,8.8,12.1,16.3,19.2,22.8,28.2,30.5,34.0],"terrain-map-frames.jpg",5,320,372,True)]
    for times,name,cols,w,h,map_only in outputs:
        sheet=Image.new("RGB",(cols*(w+7)+9,2*(h+9)+10),CREAM)
        for i,t in enumerate(times):
            snap=field.studio.still_frame(output,t)
            if map_only:snap=snap.crop((0,0,W,mapper.TOTAL))
            sheet.paste(snap.resize((w,h),Image.Resampling.LANCZOS),(8+(i%cols)*(w+7),8+(i//cols)*(h+9)))
        sheet.save(OUT/name,quality=94)
    shutil.copyfile(output,VIDEO)


def main():
    field.verify_character_assets()
    if VIDEO.exists():raise FileExistsError(VIDEO)
    OUT.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="render-",dir=OUT) as temp:
        encode_program(Path(temp))
    print(VIDEO,hashlib.sha256(VIDEO.read_bytes()).hexdigest(),flush=True)


if __name__=="__main__":
    main()
