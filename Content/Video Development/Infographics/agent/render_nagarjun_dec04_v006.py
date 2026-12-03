"""Destination-led map-to-picture cuts for the December 4 Reel. Same v005 timing and voice."""
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
import hashlib
import json
import math
from pathlib import Path
import shutil
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageOps

import render_nagarjun_dec04_v005 as previous


atlas,field=previous.atlas,previous.field
FF,W,H,FPS=previous.FF,previous.W,previous.H,previous.FPS
OUT=field.ROOT/"outputs/nagarjun-hike-dec04-v006"
VIDEO=OUT/previous.VIDEO.name
BADGES=["Sitapaila  /  NepTrails office","Tergar Osel Ling","White Gumba View Spot",
        "Batase Dada","Monkey Trail Junction","Finish  /  NepTrails office"]
ARRIVAL_WORDS=["MEETUP","MONASTERY","VIEWPOINT","RIDGE","RETURN","FINISH"]
BOUNDARIES={}
cursor=0
for key,n in previous.SHOTS:
    BOUNDARIES[key]=(cursor,n)
    cursor+=n


def smooth(t):
    """Quintic ease with zero first and second derivatives at the handoff."""
    t=max(0,min(1,t))
    return t*t*t*(10+t*(-15+6*t))


@lru_cache(maxsize=6)
def badge(i):
    ft=atlas.gis.font(34);small=atlas.gis.font(22)
    lead=ARRIVAL_WORDS[i];name=BADGES[i]
    split=38+math.ceil(small.getlength(lead))+43
    width=split+math.ceil(ft.getlength(name))+26
    art=Image.new("RGBA",(width,77))
    d=ImageDraw.Draw(art)
    d.rounded_rectangle((0,0,width-1,76),radius=23,fill="#10372D",outline="#ECC669",width=2)
    d.ellipse((21,32,32,43),fill=atlas.GOLD)
    atlas.gis.text(art,(44,38),lead,22,atlas.GOLD,True,"lm")
    d.line((split-16,20,split-16,57),fill="#698374",width=2)
    atlas.gis.text(art,(split,38),name,34,atlas.CREAM,True,"lm")
    return art


def paste_badge(frame,i,opacity):
    if opacity<=0:return
    art=badge(i);alpha=art.getchannel("A")
    if opacity<.999:alpha=alpha.point(lambda v:round(v*opacity))
    frame.paste(art,(54,213),alpha)


class ArrivalMap(atlas.SatelliteRoute):
    def camera(self,i,t):
        # Reuse the v005 track-follow move before closing the distance at each leg's end.
        # Stop evaluating its late overview pullback on the return leg.
        x,y,width=super().camera(i,min(t,.72) if i==5 else t)
        dest=self.places[atlas.LEGS[i].end]
        arrival=.89 if i==0 else .86
        push=smooth((t-(arrival-.47))/.47)
        x,y=atlas.gis.blend((x,y),dest,push)
        target_span=(950,940,1000,900,990,1080)[i]
        # A logarithmic ramp changes apparent scale at an even perceptual rate.
        return x,y,math.exp(math.log(width)*(1-push)+math.log(target_span)*push)

    def arrival_frame(self,i,n,count):
        hold_at=math.ceil((.89 if i==0 else .86)*(count-1))
        f=min(n,hold_at)
        result=super().frame(i,f,count)
        paste_badge(result,i,smooth((f/(count-1)-.70)/.13))
        return result


def maps(tmp):
    route=ArrivalMap()
    ledger=[]
    for i,n in previous.SHOTS:
        if not isinstance(i,int):continue
        hold_at=math.ceil((.89 if i==0 else .86)*(n-1))
        args=[FF,"-v","error","-f","rawvideo","-pixel_format","rgb24","-video_size","1080x1920",
              "-framerate","30","-i","pipe:0"]+previous.encode_file_cmd(n,tmp/f"leg-{i}.mp4")
        with subprocess.Popen(args,stdin=subprocess.PIPE) as enc:
            settled=None
            for frame in range(n):
                if settled is None:
                    view=route.arrival_frame(i,frame,n)
                    if frame==hold_at:
                        settled=view.tobytes()
                        view.save(tmp/f"landing-{i}.png")
                enc.stdin.write(settled if settled is not None else view.tobytes())
            enc.stdin.close()
            if enc.wait():raise RuntimeError(f"Map leg {i+1} failed")
        leaf=atlas.LEGS[i]
        pos=route.places[leaf.end];end=route.sections[i][-1].points[-1]
        camera=route.camera(i,hold_at/(n-1))
        assert math.dist(camera[:2],pos)<.01
        ledger.append({"destination":BADGES[i],"finish_frame_in_shot":hold_at,"settled_frames":n-hold_at,
                       "settled_seconds":round((n-hold_at)/FPS,3),"final_view_width_metres":round(camera[2]),
                       "last_recorded_vertex_to_waypoint_metres":round(math.dist(pos,end),1),
                       "source_fid_first_last_vertex":leaf.lines})
    return ledger


def context_photo(key,n,tmp):
    """Meetup and return text identify the event. The underlying images remain area scenery."""
    is_start=key=="meetup"
    image_file=field.STAGED/("NP-001.jpg" if is_start else "NP-009.jpg")
    photo=ImageOps.fit(ImageOps.exif_transpose(Image.open(image_file)).convert("RGB"),(1728,3072),
                       method=Image.Resampling.LANCZOS,centering=(.47,.53) if is_start else (.5,.53))
    source=tmp/f"{key}-photo.jpg";photo.save(source,quality=97)
    plate=Image.new("RGBA",(W,H));field.shade(plate,105,245,.44);field.header(plate,True)
    if is_start:
        field.lower_text(plate,"FRIDAY HIKE   /   MEETUP","सितापाइलामा भेटौँ","10:00 AM at NepTrails, Sitapaila",
                         "Nagarjun sunrise  ·  Free hike for up to 10 people")
    else:
        field.lower_text(plate,"RETURN VIA MONKEY TRAIL","सितापाइला फर्कने बाटो","Back toward Sitapaila",
                         "Woodland scenery from the Nagarjun trail collection")
    title=tmp/f"{key}-title.png";plate.save(title)
    dest=tmp/f"{key}-picture.mp4"
    vf=(f"[0:v]zoompan=z='1+0.032*on/{n}':x='(iw-iw/zoom)*.5':y='(ih-ih/zoom)*.5':"
        f"d={n}:s=1080x1920:fps=30,setsar=1[b];[b][1:v]overlay,format=yuv420p[v]")
    subprocess.run([FF,"-v","error","-filter_complex_threads","2","-i",str(source),"-i",str(title),
                    "-filter_complex",vf,"-map","[v]"]+previous.encode_file_cmd(n,dest),check=True)
    return dest,0


def input_for_scene(key,n,tmp):
    if key=="aerial":return context_photo("meetup",n,tmp)
    if key=="woods":return context_photo("return",n,tmp)
    # Move the Kathmandu-wide view directly after the meetup invitation.
    source_key="aerial" if key=="sunrise" else key
    return previous.VIDEO,BOUNDARIES[source_key][0]/FPS


def locations(tmp):
    """Render clean picture segments before the map stages are available."""
    next_leg=None
    matches={}
    for key,n in previous.SHOTS:
        if isinstance(key,int):
            next_leg=key
            continue
        path,offset=input_for_scene(key,n,tmp)
        args=[FF,"-v","error","-ss",f"{offset:.8f}","-i",str(path)]
        filters=["-vf","setsar=1"]
        if next_leg is not None:
            i=next_leg;next_leg=None;matches[key]=i
            tag=tmp/f"badge-{i}.png";badge(i).save(tag)
            args+=["-loop","1","-framerate","30","-i",str(tag)]
            # The carried label stays solid for 0.65 s and dissolves over 0.30 s.
            vf=("[1:v]format=rgba,fade=t=out:st=0.65:d=0.30:alpha=1[t];"
                "[0:v][t]overlay=54:213,setsar=1,format=yuv420p[v]")
            filters=["-filter_complex_threads","2","-filter_complex",vf,"-map","[v]"]
        subprocess.run(args+filters+previous.encode_file_cmd(n,tmp/f"picture-{key}.mp4"),check=True)
    return matches


def bridge(tmp,key,i):
    # Five frames (0.167 s) blend from the settled map to the location, in place
    # at the original cut. The music, voice and total timeline stay sample-aligned.
    n=BOUNDARIES[key][1];dest=tmp/f"match-{key}.mp4"
    vf="[1:v]format=rgba,fade=t=out:st=0:d=0.166667:alpha=1[m];[0:v][m]overlay=0:0,format=yuv420p[v]"
    subprocess.run([FF,"-v","error","-filter_complex_threads","2","-i",str(tmp/f"picture-{key}.mp4"),
                    "-loop","1","-framerate","30","-i",str(tmp/f"landing-{i}.png"),
                    "-filter_complex",vf,"-map","[v]"]+previous.encode_file_cmd(n,dest),check=True)
    return dest


def export(tmp,ledger,matches):
    pieces=[]
    for key,n in previous.SHOTS:
        if isinstance(key,int):part=tmp/f"leg-{key}.mp4"
        elif key in matches:part=bridge(tmp,key,matches[key])
        else:part=tmp/f"picture-{key}.mp4"
        pieces.append(part)
    edl=tmp/"edl.txt";edl.write_text("".join(f"file '{p.name}'\n" for p in pieces),encoding="ascii")
    master=tmp/VIDEO.name
    subprocess.run([FF,"-v","error","-f","concat","-safe","0","-i",str(edl),"-i",str(previous.VIDEO),
                    "-map","0:v","-map","1:a","-c","copy","-map_metadata","1",
                    "-metadata","title=Nagarjun hike | December 4 | Destination transitions",
                    "-movflags","+faststart",str(master)],check=True)
    subprocess.run([FF,"-v","error","-xerror","-i",str(master),"-map","0:v","-map","0:a","-f","null","-"],check=True)
    info=json.loads(subprocess.check_output(["ffprobe","-v","error","-count_frames","-show_streams","-show_format","-of","json",str(master)]))
    v,a=info["streams"]
    assert(v["width"],v["height"],v["r_frame_rate"],v["nb_read_frames"],v["codec_name"],a["codec_name"],a["channels"])==(W,H,"30/1",str(previous.FRAMES),"h264","aac",2)
    info["format"]["filename"]=str(VIDEO.resolve())
    (OUT/"video-info.json").write_text(json.dumps(info,indent=2),encoding="utf-8")
    (OUT/"arrival-checks.json").write_text(json.dumps(ledger,indent=2),encoding="utf-8")
    sheet=Image.new("RGB",(6*226+9,3*398+12),field.CREAM)
    for i in range(len(ledger)):
        end=sum(BOUNDARIES[i])
        for row,sample in enumerate([end-2,end+3,end+14]):
            image=field.studio.still_frame(master,sample/FPS).resize((220,391),Image.Resampling.LANCZOS)
            sheet.paste(image,(7+i*226,6+row*398))
    sheet.save(OUT/"map-to-location-cuts.jpg",quality=94)
    shutil.copyfile(master,VIDEO)


def main():
    field.verify_character_assets()
    if VIDEO.exists():raise FileExistsError(VIDEO)
    OUT.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="render-",dir=OUT) as dirname:
        tmp=Path(dirname)
        with ThreadPoolExecutor(max_workers=2) as pool:
            map_task=pool.submit(maps,tmp)
            matches=locations(tmp)
            ledger=map_task.result()
        export(tmp,ledger,matches)
    print(VIDEO,hashlib.sha256(VIDEO.read_bytes()).hexdigest(),flush=True)


if __name__=="__main__":
    main()
