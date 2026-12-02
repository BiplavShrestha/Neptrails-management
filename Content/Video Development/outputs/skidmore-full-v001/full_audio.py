"""Build the original stereo Skidmore score and mix it against the approved voice."""

import argparse
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
import wave

import numpy as np

RATE = 48_000
TARGET_LUFS = -16.0
HEADROOM_DBTP = -1.65
NARRATION = "skidmore-full-narration.mp3"

# Each harmony carries one common tone into the next section.
HARMONIES = (
    (1, (45, 52, 59, 62), .68),      # Pickup, open fifth and upper ninth
    (6, (45, 52, 57, 60), .78),      # Date and street
    (10, (41, 48, 57, 64), .85),    # Residents' accounts
    (13, (45, 52, 59, 64), .71),    # Grocery
    (15, (43, 50, 57, 62), .79),    # Conviction
    (18, (38, 45, 52, 57), .73),    # Scheduled hearing
    (20, (38, 45, 52, 53), .54),    # Postponement
    (22, (45, 52, 57, 65), .68),    # Account and grand juries
    (26, (41, 48, 52, 60), .64),    # No indictment
    (27, (43, 50, 57, 64), 1.05),   # Federal inquiry
    (29, (40, 47, 57, 62), .79),    # County
    (30, (45, 52, 59, 60), .72),    # Letter
    (32, (45, 52, 57, 59), .57),    # Closing, drops under the question
)
FELT_NOTES = (
    (2, .25, 57), (4, .30, 62), (6, .13, 64), (8, .36, 60),
    (11, .40, 57), (13, .54, 59), (15, .35, 62), (16, .43, 57),
    (18, .20, 64), (19, .52, 62), (20, .53, 57), (23, .60, 64),
    (25, .36, 65), (26, .55, 60), (27, .42, 62), (27, 1.41, 64),
    (27, 2.13, 67), (28, 1.30, 64), (30, .67, 60), (31, .78, 64),
    (32, .13, 59), (33, .34, 57),
)


def ffmpeg_default(storyboard):
    relative = "agent/tools/python/imageio_ffmpeg/binaries"
    for parent in storyboard.parents:
        bundled = sorted((parent / relative).glob("ffmpeg-*"))
        if bundled:
            return str(bundled[0])
    return shutil.which("ffmpeg") or "ffmpeg"


def ffmpeg(binary, args):
    return subprocess.run(
        [binary, "-nostdin", "-hide_banner", *args],
        check=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )


def voice_track(binary, voice, samples):
    # Compression alters level only. Gapless decoding and the exact edit-length pad preserve the cues.
    filters = ("highpass=f=82,lowpass=f=11300,"
               "equalizer=f=275:t=q:w=0.80:g=-1.0,"
               "acompressor=threshold=0.125:ratio=1.7:attack=11:release=140:"
               "knee=2.2:makeup=1.0:detection=rms,"
               f"apad=whole_len={samples},atrim=end_sample={samples}")
    result = ffmpeg(binary, ["-v", "error", "-i", str(voice), "-af", filters,
                             "-ar", str(RATE), "-ac", "1", "-f", "f32le", "pipe:1"])
    track = np.frombuffer(result.stdout, dtype="<f4").copy()
    if len(track) != samples:
        raise ValueError(f"Decoded narrative has {len(track)} samples, expected {samples}.")
    return track


def oscillator(t, hz, phase=0):
    return np.sin(2 * np.pi * hz * t + phase)


def midi(note):
    return 440 * 2 ** ((note - 69) / 12)


def timebase(seconds):
    return np.arange(max(1, round(seconds * RATE)), dtype=np.float32) / np.float32(RATE)


def swell(t, attack, release):
    progress = np.minimum(np.minimum(t / attack, (t[-1] - t) / release), 1)
    return (1 - np.cos(np.pi * np.clip(progress, 0, 1))) * .5


def granular_noise(t, rng, upper, lower=None):
    steps = max(3, int(t[-1] * upper) + 2)
    high = np.interp(t * upper, np.arange(steps), rng.normal(0, 1, steps)).astype(np.float32)
    if lower is not None:
        steps = max(3, int(t[-1] * lower) + 2)
        low = np.interp(t * lower, np.arange(steps), rng.normal(0, 1, steps)).astype(np.float32)
        high -= low * .48
    return high


def mix_at(bus, audio, offset, gain, pan=0):
    start = round(offset * RATE)
    end = min(len(bus), start + len(audio))
    if end <= start:
        return
    angle = (max(-1, min(1, pan)) + 1) * math.pi / 4
    audio = audio[:end-start] * gain
    bus[start:end, 0] += audio * math.cos(angle)
    bus[start:end, 1] += audio * math.sin(angle)


def pad(bus, onset, duration, notes, strength):
    t = timebase(duration)
    shape = swell(t, min(1.9, duration*.44), min(1.7, duration*.4))
    for idx, note in enumerate(notes):
        f = midi(note - (12 if idx == 0 else 0))
        vibrato = .10 * oscillator(t, .33 + .11 * idx, idx*.8)
        tone = (.69 * oscillator(t, f, vibrato)
                + .22 * oscillator(t, f*2.003, vibrato * 1.2 + idx)
                + .08 * oscillator(t, f*3.002, vibrato))
        breath = .77 + .23 * oscillator(t, .24+.040*idx, .81*idx)
        mix_at(bus, tone * shape * breath, onset, (.019 if not idx else .008) * strength, (-.30, .46, -.50, .29)[idx])


def felt_note(bus, onset, note, gain, pan):
    t = timebase(2.38)
    f = midi(note)
    main = (.82 * oscillator(t, f)
            + .23 * oscillator(t, f*1.998, .19) * np.exp(-t*.92)
            + .11 * oscillator(t, f*3.006, .75) * np.exp(-t*2.9)
            + .034 * oscillator(t, f*4.31) * np.exp(-t*9))
    envelope = (1 - np.exp(-t * 31)) * np.exp(-t * 1.86) * swell(t, .017, .36)
    mix_at(bus, main * envelope, onset, gain, pan)
    mix_at(bus, main * envelope, onset + .083, gain*.14, -pan)


def score(plan, seconds, samples):
    bus = np.zeros((samples, 2), dtype=np.float32)
    for i, (shot, notes, strength) in enumerate(HARMONIES):
        offset = plan[shot]["start"] - (.26 if i else 0)
        end = plan[HARMONIES[i+1][0]]["start"] + .83 if i+1 < len(HARMONIES) else seconds-.3
        pad(bus, offset, end-offset, notes, strength)
    for i, (shot, delay, note) in enumerate(FELT_NOTES):
        strength = .013 if 27 <= shot <= 28 else .010
        felt_note(bus, plan[shot]["start"] + delay, note, strength, .25 * (-1 if i%2 else 1))

    # Irregular muted pulses bring movement through the town and inquiry, never at the killing.
    for first, last, step, level in ((6, 13, 1.48, .015), (15, 20, 1.55, .013), (23, 29, 1.31, .016)):
        t = timebase(.92)
        body = (oscillator(t, 67) + .13 * oscillator(t, 132.9)) * np.exp(-t*6.2)
        body *= swell(t, .12, .16)
        for i, offset in enumerate(np.arange(plan[first]["start"]+.27, plan[last]["start"]-.4, step)):
            mix_at(bus, body, float(offset) + .10 * (i%3), level, -.04)
    return bus


def ambient_profile(plan, samples, tag):
    result = np.zeros(samples, dtype=np.float32)
    for shot in plan.values():
        if shot["scene"] not in tag:
            continue
        start = max(0, round((shot["start"] - .26) * RATE))
        end = min(samples, round((shot["end"] + .35) * RATE))
        n = end - start
        length = min(n//2, round(RATE*.38))
        edge = np.linspace(0, 1, length, dtype=np.float32)
        shape = np.ones(n, dtype=np.float32)
        shape[:length] = edge
        shape[-length:] = edge[::-1]
        np.maximum(result[start:end], shape, out=result[start:end])
    return result


def ambience(plan, seconds, samples, rng):
    bus = np.zeros((samples, 2), dtype=np.float32)
    t = timebase(seconds)
    outdoors = ambient_profile(plan, samples, {"pickup", "street", "street_empty", "passenger", "mcelroy"})
    rooms = ambient_profile(plan, samples, {"conviction", "bond", "calendar", "hearing", "postponed",
                                           "reporter", "witness", "jury", "drawer", "redacted",
                                           "inquiry", "letter", "archive", "cab"})
    shops = ambient_profile(plan, samples, {"grocery", "register"})

    for channel in range(2):
        wind = granular_noise(t, rng, 316, 65) + .21 * granular_noise(t, rng, 1052, 350)
        swells = (.69 + .19 * oscillator(t, .111, channel*.35)
                  + .12 * oscillator(t, .19, .7 + channel*.12))
        bus[:, channel] += outdoors * swells * wind * .0029
        room = granular_noise(t, rng, 151, 31) + .14 * granular_noise(t, rng, 785, 272)
        bus[:, channel] += rooms * room * .00140
        bus[:, channel] += shops * (room * .0030 + oscillator(t, 109.7, channel * .26)
                                    * (.85 + .11*oscillator(t, 2.2)) * .0012)

    # August-like insects in the exterior only. Their sparse stereo chirps are below the voice.
    for i in range(86):
        offset = rng.uniform(2.5, seconds-.28)
        if outdoors[int(offset*RATE)] < .84:
            continue
        span = rng.uniform(.10, .29)
        click = timebase(span)
        pitch = rng.uniform(2630, 3510)
        tremolo = (.5 + .5*oscillator(click, rng.uniform(25, 38))) ** 2
        sound = (oscillator(click, pitch) + .26 * oscillator(click, pitch*1.53))
        sound *= tremolo * swell(click, .026, .055)
        mix_at(bus, sound, offset, .0027 + .0015*(offset > 80), -.72 + 1.44*(i%5)/4)
    return bus


def soft_chime(bus, onset):
    t = timebase(1.26)
    envelope = (1 - np.exp(-t*85)) * np.exp(-t*3.9) * swell(t, .007, .28)
    chime = .62*oscillator(t, 824) + .21*oscillator(t, 968) + .15*oscillator(t, 1927)*np.exp(-t*2.9)
    mix_at(bus, chime * envelope, onset, .019, -.45)
    mix_at(bus, chime * envelope, onset+.013, .006, .35)


def paper_rustle(bus, onset, duration, gain, pan, rng):
    t = timebase(duration)
    dust = .67*granular_noise(t, rng, 6777, 1230) + .45*granular_noise(t, rng, 2045, 812)
    envelope = swell(t, duration*.25, duration*.60) * (.6+.4*oscillator(t, 8.2, .48))
    mix_at(bus, dust*envelope, onset, gain, pan)


def room_creak(bus, onset, pan):
    t = timebase(.54)
    cycle = 329*t + 67*np.cumsum(t[::-1], dtype=np.float64)/RATE
    timber = .72 * np.sin(2*np.pi*cycle) + .27*oscillator(t, 149)
    timber *= swell(t, .095, .33)*(.76+.24*oscillator(t, 17))
    mix_at(bus, timber, onset, .006, pan)


def foley(bus, plan, rng):
    soft_chime(bus, plan[13]["start"]+.11)
    for shot, delay, span, strength, pan in (
        (6, .12, .56, .008, -.20), (10, .15, .49, .010, .40),
        (16, .22, .64, .009, .27), (18, .13, .60, .009, -.30),
        (20, .28, .51, .012, .33), (23, .20, .94, .011, -.40),
        (24, .22, .53, .007, .34), (26, .12, .53, .010, .24),
        (27, .17, .79, .009, -.52), (28, .18, .59, .010, .35),
        (29, .12, .54, .010, -.27), (30, .20, .93, .014, .42),
        (31, .28, .73, .011, -.30), (32, .09, .69, .007, .15),
    ):
        paper_rustle(bus, plan[shot]["start"] + delay, span, strength, pan, rng)
    for shot, delay, pan in ((15, .18, -.35), (19, .32, .40), (24, .79, -.5), (25, .24, .35)):
        room_creak(bus, plan[shot]["start"]+delay, pan)


def smooth_gain(t, times, gains):
    return np.interp(t, times, gains).astype(np.float32)


def combine(voice, plan, sentences, seconds, seed):
    samples = len(voice)
    t = timebase(seconds)
    rng = np.random.default_rng(seed)
    music = score(plan, seconds, samples)
    background = ambience(plan, seconds, samples, rng)
    foley(background, plan, rng)

    no_charge = next(s for s in sentences if s["text"] == "Nobody is charged.")
    question = sentences[-1]["start"]
    killed = next(s for s in sentences if s["text"].startswith("Later that day"))
    music *= smooth_gain(
        t, (0, .36, 1.4, no_charge["start"]-.35, no_charge["start"]+.08, no_charge["end"]+.02,
            no_charge["end"]+.46, killed["start"]-.54, killed["start"]+.14,
            killed["end"]-.10, killed["end"]+.50, question-.42, question+.36, seconds),
        (.13, .13, .86, .83, .04, .05, .96, .83, .18, .14, .89, .73, .015, .0),
    )[:, None]
    background *= smooth_gain(
        t, (0, no_charge["start"]-.37, no_charge["start"]+.12, no_charge["end"]+.12,
            no_charge["end"]+.43, seconds-.44, seconds),
        (.66, .95, .16, .16, .96, 1, .034),
    )[:, None]

    # Under voiced syllables, leave room for the words. A continuous envelope avoids pumping.
    step = 960
    padded = np.pad(voice, (0, (-len(voice)) % step))
    energy = np.sqrt(np.mean(padded.reshape(-1, step)**2, axis=1))
    kernel = np.asarray((.055, .10, .18, .24, .19, .13, .068, .037), dtype=np.float32)
    smooth = np.convolve(energy, kernel, mode="same")
    duck = 1 - .22 * np.clip((smooth-.011)*12, 0, 1)
    ducker = np.interp(t, (np.arange(len(duck))*step + step/2)/RATE, duck).astype(np.float32)
    return voice[:, None] + (music + background) * ducker[:, None]


def save_pcm(path, audio):
    with wave.open(str(path), "wb") as pcm:
        pcm.setnchannels(2)
        pcm.setsampwidth(3)
        pcm.setframerate(RATE)
        value = np.round(np.clip(audio, -.999999, .999999) * 8_388_607).astype("<i4")
        pcm.writeframes(value.view(np.uint8).reshape(-1, 4)[:, :3].copy().tobytes())


def measure(binary, path):
    result = ffmpeg(binary, ["-i", str(path), "-af", "loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
                             "-f", "null", "-"]).stderr.decode()
    match = re.search(r'\{\s*"input_i".*?\}', result, re.DOTALL)
    if not match:
        raise ValueError("FFmpeg did not return loudness measurements.")
    stats = json.loads(match.group())
    return {key: float(stats[key]) for key in ("input_i", "input_tp", "input_lra")}


def run(storyboard, output, binary, seed):
    edit = json.loads((storyboard / "edit-plan.json").read_text())
    timing = json.loads((storyboard / "narration-timing.json").read_text())
    if (edit["fps"], edit["frames"]) != (timing["fps"], timing["frames"]):
        raise ValueError("Narration timing and edit plan durations disagree.")
    seconds = edit["frames"] / edit["fps"]
    samples = round(seconds * RATE)
    plan = {
        s["number"]: {**s, "start": s["start"]/edit["fps"], "end": s["end"]/edit["fps"]}
        for s in edit["shots"]
    }
    voice = voice_track(binary, storyboard / NARRATION, samples)
    mixed = combine(voice, plan, timing["sentences"], seconds, seed)
    input_peak = float(np.max(np.abs(mixed)))
    if not math.isfinite(input_peak) or input_peak >= 1:
        raise ValueError(f"Unmastered mix has unsafe peak {input_peak:.4f}.")
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output.parent) as scratch:
        pcm = Path(scratch) / "mix.wav"
        save_pcm(pcm, mixed)
        stats = measure(binary, pcm)
        gain = TARGET_LUFS - stats["input_i"]
        limit = 10 ** (HEADROOM_DBTP / 20)
        master = (f"volume={gain:.3f}dB,alimiter=limit={limit:.5f}:attack=5:release=53:"
                  f"latency=1:level=0,apad=whole_len={samples},atrim=end_sample={samples}")
        staged = Path(scratch) / "master.m4a"
        ffmpeg(binary, ["-v", "error", "-y", "-i", str(pcm), "-af", master, "-ar", str(RATE),
                        "-ac", "2", "-c:a", "aac", "-b:a", "224k", "-movflags", "+faststart", str(staged)])
        final = measure(binary, staged)
        if abs(final["input_i"] - TARGET_LUFS) > 1.0 or final["input_tp"] > -1.0:
            raise ValueError(f"Master outside loudness/headroom targets: {final}")
        staged.replace(output)
    return {"duration_seconds": seconds, "sample_rate": RATE, "samples": samples,
            "channels": 2, "codec": "AAC-LC", "loudness_lufs": final["input_i"],
            "true_peak_dbtp": final["input_tp"], "loudness_range_lu": final["input_lra"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("storyboard", type=Path, help="Approved edit-plan and narration directory")
    parser.add_argument("output", type=Path, help="Destination stereo AAC .m4a")
    parser.add_argument("--ffmpeg", help="Path to FFmpeg, discovered automatically by default")
    parser.add_argument("--seed", type=int, default=19810710, help="Deterministic sound design seed")
    args = parser.parse_args()
    print(json.dumps(run(args.storyboard, args.output, args.ffmpeg or ffmpeg_default(args.storyboard),
                         args.seed), indent=2))
