#!/usr/bin/env python3
"""Render a 15-second articulated Nepte/Nepti animation locally, without APIs."""
import argparse
from datetime import datetime
from pathlib import Path
import shutil
import subprocess
import sys

from prepare_review import ROOT, NEPAL_TIME, digest, local_path, prepare, save_json, verify_assets
from render_travel import find_ffmpeg, inspect_video, make_music


def run(output_name, previews=False):
    if sys.platform != "darwin" or not shutil.which("swiftc"):
        raise ValueError("Requires macOS and the Swift compiler from Xcode Command Line Tools.")
    from prepare_characters import build
    output=local_path(ROOT,output_name)
    if not output.is_relative_to(local_path(ROOT,"outputs")):
        raise ValueError("Exports must be within outputs/.")
    final=output/"neptrails-character-travel-15s.mp4"
    if final.exists():
        raise ValueError("Video exists. Choose a fresh --output-dir to preserve it.")
    source_manifest=verify_assets(ROOT)
    ffmpeg=find_ffmpeg()
    output.mkdir(parents=True,exist_ok=True)
    build_dir=local_path(ROOT,"drafts/"+output.name+"/build")
    build_dir.mkdir(parents=True,exist_ok=True)
    rig_dir=local_path(ROOT,"assets/rigs/"+output.name)
    rig=build(rig_dir)
    executable=build_dir/"animate-characters"
    print("Compiling articulated character renderer...",flush=True)
    compiled=subprocess.run([shutil.which("swiftc"),"-parse-as-library","-swift-version","5","-O",
                             "-module-cache-path",str(build_dir/"module-cache"),str(ROOT/"agent/animate_characters.swift"),
                             "-o",str(executable)],capture_output=True,text=True)
    (build_dir/"compile.log").write_text(compiled.stdout+compiled.stderr,encoding="utf-8")
    if compiled.returncode:
        raise ValueError(compiled.stderr[-7000:])
    music=output/"original-instrumental.wav"
    if previews:
        subprocess.run([str(executable),str(rig_dir/"rigs.json"),str(music),str(output),ffmpeg,"--previews"],check=True)
        return
    review,state=prepare(ROOT,"agent/character-travel-brief.json")
    if state["status"] != "Ready for user review":
        raise ValueError("Input review needs attention: "+state["status"])
    print("Synthesizing instrumental music...",flush=True)
    music_info=make_music(music)
    print("Animating the characters and encoding 450 frames...",flush=True)
    subprocess.run([str(executable),str(rig_dir/"rigs.json"),str(music),str(output),ffmpeg],check=True)
    metadata=inspect_video(ffmpeg,final,output)
    verify_assets(ROOT)
    manifest={
        "timestamp_nst":datetime.now(NEPAL_TIME).isoformat(timespec="seconds"),
        "status":"Rendered for user review", "publication_authorized":False,
        "method":"Original reference-pixel 2D puppets; articulated legs and arms; local Swift/CoreGraphics scene; FFmpeg H.264/AAC",
        "character_motion":"Alternating hip rotations, leg lifts, body bounce, Nepti wave, Nepte pointing gesture and camera-following parallax",
        "limitations":"2D cutout animation from fixed reference views, not generated 3D movement; no speech or lip sync",
        "paid_services_used":False,"network_generation_used":False,
        "source_assets":source_manifest["assets"],"rig":rig,
        "renderer_sha256":digest(ROOT/"agent/animate_characters.swift"),
        "encoder":{"path":ffmpeg,"sha256":digest(Path(ffmpeg)),
                   "version":subprocess.check_output([ffmpeg,"-version"],text=True).splitlines()[0]},
        "video":{**metadata,"path":final.relative_to(ROOT).as_posix(),"bytes":final.stat().st_size,"sha256":digest(final)},
        "music":{**music_info,"sha256":digest(music)},
        "written_review":review.relative_to(ROOT).as_posix(),
        "visual_review":"pending inspection of decoded poses",
    }
    save_json(output/"render-manifest.json",manifest)
    save_json(review/"production.json",manifest)
    print("Saved "+str(final),flush=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir",default="outputs/character-travel-v001")
    parser.add_argument("--previews",action="store_true",help="Render six gait and wave poses without creating an MP4")
    args=parser.parse_args()
    try:
        run(args.output_dir,args.previews)
    except (OSError,ValueError,KeyError,subprocess.CalledProcessError) as error:
        print(str(error),file=sys.stderr);sys.exit(2)
