"""December 4 edition with the organizer's confirmed free entry and group limit."""
import json
from array import array
from pathlib import Path
import shutil
import subprocess
import tempfile
import wave

from PIL import Image, ImageDraw, ImageOps

import render_nagarjun_dec04_v001 as original
from infographics_paths import ROOT, verify_character_assets
from reel_audio import synthesize_reel_audio


FF = original.FF
FPS = original.FPS
OUT = ROOT / "outputs/nagarjun-hike-dec04-v002"
MP4 = OUT / "neptrails-nagarjun-friday-december-04.mp4"
# Frames 732–844 show the named meetup. At frame 845, the final voice passage
# introduces the free event and ten-person total. Date and time stay visible.
OFFER_FRAME = 845
FRAMES = 1045


def render_opening(tmp):
    plate, source, _, _ = original.shot_art(0,tmp)
    art = Image.open(plate).convert("RGBA")
    pen = ImageDraw.Draw(art)
    pen.rounded_rectangle((68,642,797,804), radius=26, fill=original.GOLD)
    original.ne(art,(102,666),"निःशुल्क हाइक · १० जनासम्म",49,original.INK)
    original.en(art,(105,746),"Free hike  ·  10-person limit",36,original.INK,True)
    art.save(plate)
    field = ImageOps.fit(Image.open(source).convert("RGB"),(1890,3360),method=original.LANCZOS,
                         centering=(.5,.48))
    field.save(tmp/"hero.jpg",quality=97)
    part = tmp/"opening.mp4"
    frames=original.BOUNDS[1]
    vf=(f"[0:v]zoompan=z='1+0.042*on/{frames}':x='(iw-iw/zoom)*0.52':"
        f"y='(ih-ih/zoom)*0.48':d={frames}:s=1080x1920:fps=30,setsar=1[photo];"
        "[photo][1:v]overlay=0:0,format=yuv420p[v]")
    encode(["-i",str(tmp/"hero.jpg"),"-i",str(plate),"-filter_complex",vf,"-map","[v]"],frames,part)
    return part


def encode(inputs, frames, destination):
    subprocess.run([FF,"-v","error","-y","-filter_complex_threads","3",*inputs,"-an","-frames:v",
                    str(frames),"-c:v","libx264","-threads","5","-preset","veryfast","-crf","17",
                    "-pix_fmt","yuv420p","-video_track_timescale","30000",str(destination)],check=True)


def render_closing(tmp):
    first, _, _, _ = original.shot_art(6,tmp)
    base=Image.open(first).convert("RGBA")
    pen=ImageDraw.Draw(base)
    pen.rectangle((0,306,1080,601),fill=original.CREAM)
    original.ne(base,(64,351),"निःशुल्क हाइक · १० जनासम्म",72)
    original.en(base,(64,490),"Free hike  ·  10-person limit",46,original.PINE,True)
    changed=tmp/"group-size.png"
    base.save(changed)
    output=tmp/"closing.mp4"
    frames=FRAMES-original.BOUNDS[6]
    offset=(OFFER_FRAME-original.BOUNDS[6])/FPS
    common=["-loop","1","-framerate",str(FPS)]
    vf=f"[1:v]format=rgba,fade=t=in:st={offset:.5f}:d=0.25:alpha=1[p];[0:v][p]overlay,format=yuv420p[v]"
    encode([*common,"-i",str(first),*common,"-i",str(changed),"-filter_complex",vf,"-map","[v]"],frames,output)
    return output


def mix_new_invitation(tmp):
    # Each piece begins and ends in a recorded pause. The last piece includes
    # the full invitation, seat limit, free admission and direct-message CTA.
    edits=[(29.16,33.11,.28),(13.98,17.64,4.63),(17.67,20.99,9.00),(21.05,25.58,12.88),
           (25.68,28.73,20.32),(8.35,11.79,24.55),(33.43,39.35,28.36)]
    with wave.open(str(ROOT / "drafts/voice/nagarjun-hike-user-edited-v001.wav")) as source:
        rate = source.getframerate()
        assert source.getnchannels() == 1 and source.getsampwidth() == 2
        samples = array("h")
        samples.frombytes(source.readframes(source.getnframes()))

    voice = array("h", [0]) * round(rate * FRAMES / FPS)
    ramp = round(0.015 * rate)
    for start, end, at in edits:
        clip = samples[round(start * rate):round(end * rate)]
        for frame in range(ramp):
            clip[frame] = round(clip[frame] * frame / ramp)
            clip[-frame - 1] = round(clip[-frame - 1] * frame / ramp)
        position = round(at * rate)
        voice[position:position + len(clip)] = clip

    voice_path = tmp / "voice.wav"
    with wave.open(str(voice_path), "wb") as output:
        output.setparams((1, 2, rate, 0, "NONE", ""))
        output.writeframes(voice.tobytes())
    audio=tmp/"soundtrack.wav"
    synthesize_reel_audio(audio,duration=FRAMES/FPS,bpm=108,voice_wav=voice_path,
                          sfx_events=[{"time":f/FPS,"kind":"chime" if f==732 else "pop"}
                                      for f in original.BOUNDS[1:-1]])
    return audio


def render():
    verify_character_assets()
    if MP4.exists():
        raise FileExistsError(MP4)
    OUT.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="render-",dir=OUT) as directory:
        tmp=Path(directory)
        parts=[render_opening(tmp)]+[original.encode_shot(i,tmp) for i in range(1,6)]+[render_closing(tmp)]
        (tmp/"edl.txt").write_text("".join(f"file '{part.name}'\n" for part in parts),encoding="ascii")
        soundtrack=mix_new_invitation(tmp)
        subprocess.run([FF,"-v","error","-f","concat","-safe","0","-i",str(tmp/"edl.txt"),"-i",str(soundtrack),
                        "-map","0:v","-map","1:a","-c:v","copy","-c:a","aac","-b:a","192k",
                        "-metadata","title=NepTrails | Free Nagarjun Hike | Friday, December 4, 2026",
                        "-metadata","comment=10-person capacity. Photos cropped for layout: Snagina and Sumanneupane011, CC BY-SA 4.0; Ashish Lohorung, CC BY-SA 3.0. Source links in PHOTO-CREDITS.md.",
                        "-movflags","+faststart",str(tmp/MP4.name)],check=True)
        shutil.copyfile(tmp/MP4.name,MP4)
    shutil.copyfile(original.PHOTOS/"SOURCES.md",OUT/"PHOTO-CREDITS.md")
    subprocess.run([FF,"-v","error","-xerror","-i",str(MP4),"-map","0:v","-map","0:a","-f","null","-"],check=True)
    info=json.loads(subprocess.check_output(["ffprobe","-v","error","-count_frames","-show_streams","-show_format",
                                            "-of","json",str(MP4)]))
    v,a=info["streams"]
    assert (v["width"],v["height"],v["nb_read_frames"],v["r_frame_rate"],a["codec_name"])==(1080,1920,str(FRAMES),"30/1","aac")
    (OUT/"video-info.json").write_text(json.dumps(info,indent=2),encoding="utf-8")
    sheet=Image.new("RGB",(4*255+50,2*454+55),original.CREAM)
    for i,frame in enumerate([46,201,320,425,528,665,801,942]):
        thumb=original.still_frame(MP4,frame/FPS).resize((255,454),original.LANCZOS)
        sheet.paste(thumb,(10+(i%4)*261,10+(i//4)*476))
    sheet.save(OUT/"reel-review-contact-sheet.jpg",quality=94)
    print(MP4,flush=True)


if __name__=="__main__":
    render()
