"""Record and align the English dialogue for the existing 12-shot timeline."""
import argparse
from datetime import datetime
from difflib import SequenceMatcher
import hashlib
import json
import math
from pathlib import Path
import subprocess
import sys
import wave

import numpy as np
from scipy.signal import resample_poly

APP = Path("/Users/biplavshrestha_office/Documents/test video/shorts-studio/shorts-studio")
sys.path.insert(0, str(APP / "shorts/neptrails-poon-hill"))
from voice import EFFECTS, RATE, align_tokens, band_noise, effect, normalize, pcm, read_words, speed, trim

FPS = 30
SAMPLE_RATE = 48000
DURATION = 60
SHOT_SECONDS = 5
TARGET_CUE_MAX = 4.08
VOICE = {"NARRATOR": ("Samantha", 172), "NEPTE": ("Daniel", 172), "NEPTI": ("Karen", 169)}
HERE = Path(__file__).resolve().parent
DESCRIPTION = HERE.parent / "narration-plan.json"
EFFECT_CUES = [
    (1.40, "breeze", .021), (5.18, "wood", .023), (8.80, "tap", .031),
    (10.15, "tap", .027), (15.18, "reveal", .033), (20.23, "tap", .029),
    (24.21, "confirm", .038), (26.15, "tap", .028), (30.20, "tap", .033),
    (35.12, "reveal", .034), (40.28, "tap", .032), (45.19, "tap", .029),
    (50.16, "tap", .027), (56.00, "confirm", .035),
]


def write_json(path, value):
    tmp=path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def sha(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda:f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def write_wav(path, item, channels):
    tmp=path.with_suffix(".wav.tmp")
    assert len(item)==DURATION*SAMPLE_RATE
    with wave.open(str(tmp), "wb") as stream:
        stream.setparams((channels,2,SAMPLE_RATE,0,"NONE",""))
        stream.writeframes(np.rint(item*32767).astype("<i2").tobytes())
    tmp.replace(path)


def pronunciation(text):
    return text.replace("NepTrails","Nep Trails").replace("Nepte,","Nep Tay,")


def record(work, shots):
    work.mkdir(parents=True, exist_ok=True)
    for index,shot in enumerate(shots):
        voice,wpm=VOICE[shot["speaker"]]
        dest=work / f"line-{index:02}.aiff"
        subprocess.run(["/usr/bin/say","-v",voice,"-r",str(wpm),"-o",str(dest),
                        pronunciation(shot["text"])],check=True)
        if dest.stat().st_size<=4096:
            raise RuntimeError(f"Mac voice did not record cue {index+1}")


def layout(work, shots):
    dialogue=np.zeros(DURATION*SAMPLE_RATE,dtype=np.float32)
    clips=[]
    take_info=[]
    for index,shot in enumerate(shots):
        assert index==shot["shot"]
        start=float(shot["start"])
        slot=index*SHOT_SECONDS
        assert slot <= start < slot + SHOT_SECONDS
        clip=trim(pcm(work/f"line-{index:02}.aiff"))
        duration=len(clip)/RATE
        factor=max(1.,duration/TARGET_CUE_MAX)
        if factor>1.0:
            assert factor<1.20, (index,duration)
            clip=speed(clip,factor)
        assert .9 < len(clip)/RATE < 4.26, (index,len(clip)/RATE)
        samples=resample_poly(clip,2,1).astype(np.float32)
        samples *= min(1.7,.103/float(np.sqrt(np.mean(samples**2))))
        fade=round(.008*SAMPLE_RATE)
        samples[:fade]*=np.linspace(0,1,fade)
        samples[-fade:]*=np.linspace(1,0,fade)
        first=round(start*SAMPLE_RATE)
        last=first+len(samples)
        end=last/SAMPLE_RATE
        assert end<=float(shot["end"]) and end<slot+SHOT_SECONDS
        assert not dialogue[first:last].any()
        dialogue[first:last]=samples
        clips.append(clip)
        take_info.append({"shot":index,"speaker":shot["speaker"],"voice":VOICE[shot["speaker"]][0],
                          "recorded_en":pronunciation(shot["text"]),"approved_caption":shot["caption"],
                          "start_seconds":start,"end_seconds":round(end,3),"time_stretch":round(factor,5),
                          "margin_to_cut_seconds":round(slot+SHOT_SECONDS-end,3),
                          "rms":round(float(np.sqrt(np.mean(samples**2))),5)})
        print(f"Shot {index+1:02} · {VOICE[shot['speaker']][0]} · {start:.2f}–{end:.2f}s",flush=True)

    rng=np.random.default_rng(581)
    music=np.zeros_like(dialogue)
    notes=(60,67,69,64,62,67,71,69,60,67,72,67)
    for beat in range(96):
        at=round(beat*.625*SAMPLE_RATE)
        count=min(round(1.15*SAMPLE_RATE),len(music)-at)
        t=np.arange(count)/SAMPLE_RATE
        freq=440*2**((notes[beat%len(notes)]-69)/12)
        amplitude=.013 if beat%16 in range(8,16) else .009
        envelope=np.minimum(t/.025,1)*np.exp(-4.4*t)*np.minimum((1.15-t)/.08,1)
        music[at:at+count]+=amplitude*envelope*(np.sin(2*np.pi*freq*t)+.23*np.sin(4*np.pi*freq*t))
    time=np.arange(len(dialogue))/SAMPLE_RATE
    fade=np.minimum(1,np.minimum(time/.18,(DURATION-time)/.55))
    wind=band_noise(rng,len(dialogue),145,570)*.010*fade
    mix=np.column_stack((dialogue+wind+music*.92*fade,dialogue+wind+music*fade))
    for time_s,kind,gain in EFFECT_CUES:
        first=round(max(0,time_s-EFFECTS[kind][1])*SAMPLE_RATE)
        fx=effect(kind,rng)
        mix[first:first+len(fx)]+=gain*fx[:,None]
    mix *= .88/max(.88,float(np.max(np.abs(mix))))
    assert float(np.max(np.abs(mix)))<=.880001
    write_wav(HERE/"mix.wav",mix,2)
    write_wav(HERE/"voice-only.wav",dialogue,1)
    frame_length=SAMPLE_RATE//FPS
    rms=np.sqrt(np.mean(dialogue.reshape(-1,frame_length)**2,axis=1))
    mouth=np.digitize(rms,[.023,.069,.13]).tolist()
    assert len(mouth)==DURATION*FPS and all(n in (0,1,2,3) for n in mouth)
    write_json(HERE/"activity.json",mouth)
    print("Stable 60.000-second 48 kHz mix, voice-only WAV and 1,800-frame activity saved.",flush=True)
    return clips,take_info,mix,dialogue


def align(model_path, shots, clips, takes):
    from faster_whisper import WhisperModel
    model=WhisperModel(str(model_path),device="cpu",compute_type="int8",cpu_threads=4)
    rows=[]
    for index,(shot,clip,take) in enumerate(zip(shots,clips,takes)):
        duration=len(clip)/RATE
        words=read_words(model,resample_poly(clip,2,3).astype(np.float32),0.)
        good=[word for word in words if normalize(word["w"])]
        if not good:
            raise RuntimeError(f"Whisper did not find speech in cue {index+1}")
        source="".join(normalize(w["w"]) for w in good)
        expected=normalize(shot["text"])
        likeness=SequenceMatcher(None,expected,source,autojunk=False).ratio()
        assert likeness>=.67,(index,likeness,source)
        corrected=align_tokens(shot["caption"],good,duration)
        slot_start=index*SHOT_SECONDS
        first=round(max(slot_start+.10,take["start_seconds"]+corrected[0][1]-.08)*FPS)
        minimum_visual=min(3.30,max(2.05,len(shot["caption"])/21.0+.23))
        last=round(max(first/FPS+minimum_visual,take["start_seconds"]+corrected[-1][2]+.39)*FPS)
        last=min((index+1)*SHOT_SECONDS*FPS-2,last)
        assert index*SHOT_SECONDS*FPS<=first<last<((index+1)*SHOT_SECONDS*FPS)
        rows.append([first,last,shot["caption"]])
        take["caption_start_frame"]=first
        take["caption_end_exclusive_frame"]=last
        take["whisper_recognized"]=" ".join(w["w"] for w in good)
        take["whisper_expected_normalized_similarity"]=round(likeness,4)
        take["word_timing_corrected"]=[
            {"text":word,"start_seconds":round(take["start_seconds"]+start,3),
             "end_seconds":round(take["start_seconds"]+end,3)} for word,start,end in corrected
        ]
        print(f"Whisper {index+1:02} · frames {first}–{last} · {take['whisper_recognized']}",flush=True)
    assert len(rows)==12 and all(row[2]==shot["caption"] for row,shot in zip(rows,shots))
    write_json(HERE/"captions.json", rows)
    return rows


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--raw",type=Path,required=True)
    parser.add_argument("--record",action="store_true")
    parser.add_argument("--model",type=Path)
    args=parser.parse_args()
    shots=json.loads(DESCRIPTION.read_text())["cues"]
    assert len(shots)==12
    if args.record:
        record(args.raw,shots)
    clips,takes,mix,dialogue=layout(args.raw,shots)
    rows=align(args.model,shots,clips,takes) if args.model else []
    manifest={
        "recorded_at":datetime.now().astimezone().isoformat(timespec="seconds"),
        "duration_seconds":DURATION,"audio_sample_rate_hz":SAMPLE_RATE,"fps":FPS,
        "samples_per_channel":DURATION*SAMPLE_RATE,"mix_channels":2,"voice_only_channels":1,
        "dialogue_method":"Local macOS speech synthesis from the supplied English narration plan",
        "music_effects":"Light original plucked motif, wind and existing procedural shorts sound effects",
        "subtitle_method":"Local faster-whisper base.en word timing, corrected to the narration plan" if rows else None,
        "max_mix_sample_dbfs":round(20*math.log10(float(np.max(np.abs(mix)))),2),
        "max_dialogue_sample_dbfs":round(20*math.log10(float(np.max(np.abs(dialogue)))),2),
        "shots":takes,"sources":{"narration_plan_sha256":sha(DESCRIPTION)},
        "file_sha256":{path.name:sha(path) for path in [HERE/"mix.wav",HERE/"voice-only.wav",HERE/"activity.json",HERE/"captions.json"] if path.exists()}
    }
    write_json(HERE/"audio-manifest.json",manifest)


if __name__=="__main__":
    main()
