"""Record each script sentence, then assemble the 83.2-second review narration."""

from argparse import ArgumentParser
from pathlib import Path
import json
import os
import re
import shutil
import subprocess

import numpy as np

ROOT = Path(__file__).resolve().parent
PROJECT = ROOT.parent.parent
SCRIPT = Path(os.environ.get("SKIDMORE_SCRIPT", PROJECT / "scripts/skidmore-full-v001.md"))
FFMPEG = os.environ.get("SKIDMORE_FFMPEG") or shutil.which("ffmpeg") or str(
    PROJECT / "agent/tools/python/imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v9.0"
)
RATE = 48000
FPS = 30
FRAMES = 2496


def statements(script):
    narration = script.split("## Narration\n", 1)[1].split("## Picture and sound", 1)[0].strip()
    rows = []
    for paragraph_num, paragraph in enumerate(re.split(r"\n\s*\n", narration)):
        for sentence in re.split(r"(?<=[.!?])\s+", paragraph.strip()):
            rows.append((paragraph_num, sentence))
    return rows


def prepare(directory):
    directory.mkdir(exist_ok=True)
    for index, (_, sentence) in enumerate(statements(SCRIPT.read_text(encoding="utf-8")), 1):
        (directory / f"{index:02d}.txt").write_text(sentence + "\n", encoding="utf-8")


def record(directory):
    prepare(directory)
    for words in sorted(directory.glob("*.txt")):
        output = words.with_suffix(".aiff")
        if output.exists():
            raise FileExistsError(f"Preserve existing voice fragment: {output}")
        subprocess.run(["/usr/bin/say", "-v", "Reed (English (US))", "-r", "156",
                        "-f", str(words), "-o", str(output)], check=True)


def pcm(command, raw=None):
    command = [FFMPEG, "-hide_banner", "-loglevel", "error", "-nostdin", *command,
               "-ac", "1", "-ar", str(RATE), "-f", "s16le", "pipe:1"]
    result = subprocess.run(command, input=raw, capture_output=True, check=True)
    return np.frombuffer(result.stdout, dtype="<i2").copy()


def synth_fragment(path):
    data = pcm(["-i", str(path)])
    if len(data) < RATE // 5:
        raise ValueError(f"The local voice returned an empty recording at {path}.")
    step = RATE // 100
    blocks = data[:len(data) // step * step].reshape(-1, step).astype(np.float32)
    active = np.flatnonzero(np.sqrt(np.mean(blocks * blocks, axis=1)) > 79)
    if not len(active):
        raise ValueError(f"The local voice returned silence at {path}.")
    keep = data[max(0, (active[0] - 5) * step):min(len(data), (active[-1] + 7) * step)]
    ramp = min(RATE // 110, len(keep) // 6)
    keep[:ramp] = keep[:ramp] * np.linspace(0, 1, ramp)
    keep[-ramp:] = keep[-ramp:] * np.linspace(1, 0, ramp)
    return keep


def change_tempo(data, speed):
    if abs(speed - 1) < .002:
        return data
    return pcm(["-f", "s16le", "-ar", str(RATE), "-ac", "1", "-i", "pipe:0",
                "-af", f"atempo={speed:.6f}"], data.astype("<i2").tobytes())


def pause_after(index, rows):
    if index == len(rows) - 1:
        return 1.23
    if rows[index][0] != rows[index + 1][0]:
        return .53
    overrides = {2: .43, 8: .34, 11: .40, 14: .45, 19: .39, 22: .35}
    return overrides.get(index, .24)


def assemble(directory):
    rows = statements(SCRIPT.read_text(encoding="utf-8"))
    raw = [synth_fragment(directory / f"{index:02d}.aiff") for index in range(1, len(rows) + 1)]
    pauses = [round(pause_after(i, rows) * RATE) for i in range(len(rows))]
    lead = round(.31 * RATE)
    target = FRAMES * RATE // FPS
    desired_voice = target - lead - sum(pauses)
    speed = sum(len(v) for v in raw) / desired_voice
    if not .80 < speed < 1.21:
        raise ValueError(f"Local voice timing would need a large pace change ({speed:.3f}).")
    voice = [change_tempo(take, speed) for take in raw]
    # Reserve sentence timings from actual processed waveforms.
    parts = [np.zeros(lead, dtype="<i2")]
    output_rows = []
    cursor = lead
    for index, ((paragraph, text), spoken) in enumerate(zip(rows, voice)):
        start = cursor
        end = start + len(spoken)
        output_rows.append({"paragraph": paragraph, "text": text, "start": start / RATE, "end": end / RATE})
        parts.extend([spoken, np.zeros(pauses[index], dtype="<i2")])
        cursor = end + pauses[index]

    if output_rows[-1]["end"] >= (target - RATE // 2) / RATE:
        raise ValueError("Narrator ran too close to the final frame.")
    timeline = np.concatenate(parts)
    if len(timeline) < target:
        timeline = np.pad(timeline, (0, target - len(timeline)))
    timeline = timeline[:target]

    (ROOT / "narration-timing.json").write_text(
        json.dumps({"fps": FPS, "frames": FRAMES, "sentences": output_rows}, indent=2) + "\n",
        encoding="utf-8",
    )
    subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-f", "s16le",
                    "-ar", str(RATE), "-ac", "1", "-i", "pipe:0",
                    "-af", "highpass=f=82,deesser=i=0.24:m=0.45,acompressor=threshold=0.13:ratio=2.1:attack=9:release=125:makeup=1.5,alimiter=limit=0.87:level=0",
                    "-c:a", "libmp3lame", "-b:a", "160k", str(ROOT / "skidmore-full-narration.mp3")],
                   input=timeline.astype("<i2").tobytes(), check=True)
    print(f"{len(rows)} sentences, {sum(len(t.split()) for _, t in rows)} words, {target / RATE:.2f} seconds, tempo {speed:.3f}.")


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("prepare", "record", "assemble"))
    options = parser.parse_args()
    directory = ROOT / "voice-items"
    if options.mode == "prepare":
        prepare(directory)
    elif options.mode == "record":
        record(directory)
    else:
        assemble(directory)
