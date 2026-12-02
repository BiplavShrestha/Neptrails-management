#!/usr/bin/env python3
"""Procedural upbeat acoustic/ambient soundtrack + UI SFX + voiceover ducking.

100% free, local Python stdlib audio synthesis (no external samples or paid APIs).
Supports optional Nepali/English voiceover WAV tracks with automatic smooth
music ducking for Phase 2 local TTS integration.
"""
from array import array
import math
from pathlib import Path
import random
import sys
import wave


def midi_to_hz(note):
    return 440.0 * (2.0 ** ((note - 69.0) / 12.0))


def load_voice_mono(wav_path, target_rate, total_frames):
    """Load an optional 16-bit PCM WAV voice track and resample/fit to total_frames."""
    with wave.open(str(wav_path), "rb") as wf:
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        rate = wf.getframerate()
        n = wf.getnframes()
        raw = wf.readframes(n)
    if sw != 2:
        raise ValueError("Voice WAV must be 16-bit PCM.")
    samples = array("h")
    samples.frombytes(raw)
    if sys.byteorder != "little":
        samples.byteswap()
    mono = array("d", [0.0]) * n
    if ch == 1:
        for i in range(n):
            mono[i] = samples[i] / 32768.0
    else:
        for i in range(n):
            mono[i] = 0.5 * (samples[i * ch] + samples[i * ch + 1]) / 32768.0

    out = array("d", [0.0]) * total_frames
    ratio = rate / float(target_rate)
    for i in range(total_frames):
        pos = i * ratio
        idx = int(pos)
        if idx + 1 < n:
            frac = pos - idx
            out[i] = mono[idx] * (1.0 - frac) + mono[idx + 1] * frac
        elif idx < n:
            out[i] = mono[idx]
    return out


def synthesize_reel_audio(
    out_path,
    duration=20.0,
    sfx_events=None,
    voice_wav=None,
    sample_rate=44100,
    bpm=104.0,
):
    """Generate warm stereo travel-pop music + transition whooshes + UI pops.

    sfx_events: list of {"time": float_sec, "kind": "whoosh" | "pop" | "chime"}
    voice_wav: optional Path to a 16-bit WAV voiceover track (auto-ducks music).
    """
    frames = int(round(duration * sample_rate))
    left = array("d", [0.0]) * frames
    right = array("d", [0.0]) * frames
    rng = random.Random(20261126)

    beat_sec = 60.0 / bpm
    bar_sec = beat_sec * 4.0

    # Warm uplifting progression: Dmaj7 -> Aadd9 -> Bm7 -> Gmaj7
    progression = [
        {"bass": 50, "pad": (62, 66, 69, 73), "arp": (62, 66, 69, 74, 73, 69, 66, 69)},
        {"bass": 45, "pad": (57, 61, 64, 71), "arp": (57, 61, 64, 69, 71, 69, 64, 61)},
        {"bass": 47, "pad": (59, 62, 66, 69), "arp": (59, 62, 66, 71, 69, 66, 62, 66)},
        {"bass": 43, "pad": (55, 59, 62, 66), "arp": (55, 59, 62, 67, 66, 62, 59, 62)},
    ]

    num_bars = int(math.ceil(duration / bar_sec)) + 1

    # 1. Lush stereo warm electric-piano chord pad + grounded bass
    for bar in range(num_bars):
        chord = progression[bar % len(progression)]
        start_sec = bar * bar_sec
        start_idx = int(start_sec * sample_rate)
        if start_idx >= frames:
            break
        seg_len = min(int((bar_sec + 0.35) * sample_rate), frames - start_idx)
        pad_freqs = [midi_to_hz(n) for n in chord["pad"]]
        bass_hz = midi_to_hz(chord["bass"])

        for k in range(seg_len):
            age = k / sample_rate
            # Smooth pad swell and tail
            att = min(1.0, age / 0.22)
            rel = min(1.0, max(0.0, (seg_len / sample_rate - age) / 0.40))
            env = att * rel
            # Slight stereo detune for rich studio width
            pl = 0.0
            pr = 0.0
            for idx_f, hz in enumerate(pad_freqs):
                det = 0.35 if idx_f % 2 == 0 else -0.35
                ph_l = 2.0 * math.pi * (hz + det) * age
                ph_r = 2.0 * math.pi * (hz - det) * age
                pl += math.sin(ph_l) + 0.14 * math.sin(2.0 * ph_l)
                pr += math.sin(ph_r) + 0.14 * math.sin(2.0 * ph_r)
            left[start_idx + k] += 0.036 * env * pl
            right[start_idx + k] += 0.036 * env * pr

            # Warm plucked bass on beat 1 and gentle sustain
            b_env = (1.0 - math.exp(-age / 0.015)) * math.exp(-age / 1.45) * rel
            b_ph = 2.0 * math.pi * bass_hz * age
            bass_val = 0.11 * b_env * (math.sin(b_ph) + 0.22 * math.sin(2.0 * b_ph))
            left[start_idx + k] += bass_val
            right[start_idx + k] += bass_val

    # 2. Bright rhythmic marimba / acoustic pluck arpeggio (eighth notes)
    eighth_sec = beat_sec * 0.5
    total_eighths = int(math.ceil(duration / eighth_sec))
    for step in range(total_eighths):
        bar = step // 8
        chord = progression[bar % len(progression)]
        note_midi = chord["arp"][step % 8]
        # Skip occasional beat for natural groove
        if step % 8 == 5:
            continue
        start_idx = int(step * eighth_sec * sample_rate)
        if start_idx >= frames:
            break
        hz = midi_to_hz(note_midi)
        seg_len = min(int(0.75 * sample_rate), frames - start_idx)
        accent = 1.15 if step % 4 == 0 else 0.85
        pan = -0.26 if step % 2 == 0 else 0.26
        gl = math.sqrt((1.0 - pan) * 0.5)
        gr = math.sqrt((1.0 + pan) * 0.5)
        for k in range(seg_len):
            age = k / sample_rate
            env = (1.0 - math.exp(-age / 0.004)) * math.exp(-age / 0.26)
            ph = 2.0 * math.pi * hz * age
            # Marimba-like harmonic profile (fundamental + gentle 2nd/3rd)
            val = 0.105 * accent * env * (
                math.sin(ph)
                + 0.28 * math.exp(-age / 0.10) * math.sin(2.0 * ph)
                + 0.10 * math.exp(-age / 0.05) * math.sin(3.0 * ph)
            )
            left[start_idx + k] += val * gl
            right[start_idx + k] += val * gr

    # 3. Subtle modern pulse (soft kick thump on beats 1/3 + gentle shaker on off-beats)
    total_beats = int(math.ceil(duration / beat_sec))
    for b in range(total_beats):
        start_idx = int(b * beat_sec * sample_rate)
        if start_idx >= frames:
            break
        if b % 2 == 0:
            # Soft warm kick thump
            k_len = min(int(0.11 * sample_rate), frames - start_idx)
            phase = 0.0
            for k in range(k_len):
                age = k / sample_rate
                freq = 54.0 + 75.0 * math.exp(-age / 0.022)
                phase += 2.0 * math.pi * freq / sample_rate
                env = (1.0 - math.exp(-age / 0.003)) * math.exp(-age / 0.042)
                val = 0.085 * env * math.sin(phase)
                left[start_idx + k] += val
                right[start_idx + k] += val
        # Soft hi-hat/shaker tick on the off-beat
        off_idx = int((b + 0.5) * beat_sec * sample_rate)
        if off_idx < frames:
            s_len = min(int(0.032 * sample_rate), frames - off_idx)
            prev = 0.0
            for k in range(s_len):
                age = k / sample_rate
                env = (1.0 - math.exp(-age / 0.004)) * math.exp(-age / 0.011)
                n = rng.uniform(-1.0, 1.0)
                hp = n - 0.82 * prev
                prev = n
                val = 0.016 * env * hp
                left[off_idx + k] += val * 0.9
                right[off_idx + k] += val * 1.1

    # 4. Synchronized SFX events (transition whooshes, UI card pops, end chime)
    for event in sfx_events or []:
        t_sec = float(event["time"])
        kind = event.get("kind", "pop")
        start_idx = max(0, int(t_sec * sample_rate))
        if start_idx >= frames:
            continue
        if kind == "whoosh":
            w_len = min(int(0.36 * sample_rate), frames - start_idx)
            lp = 0.0
            for k in range(w_len):
                u = k / max(1, w_len - 1)
                env = math.sin(math.pi * u) ** 1.6
                # Smoothly sweep lowpass filter coefficient for airy cinematic whoosh
                alpha = 0.04 + 0.24 * math.sin(math.pi * u)
                n = rng.uniform(-1.0, 1.0)
                lp = lp + alpha * (n - lp)
                val = 0.14 * env * lp
                left[start_idx + k] += val * (0.85 + 0.3 * u)
                right[start_idx + k] += val * (1.15 - 0.3 * u)
        elif kind == "pop":
            p_len = min(int(0.11 * sample_rate), frames - start_idx)
            phase = 0.0
            for k in range(p_len):
                age = k / sample_rate
                freq = 560.0 + 360.0 * math.exp(-age / 0.018)
                phase += 2.0 * math.pi * freq / sample_rate
                env = (1.0 - math.exp(-age / 0.002)) * math.exp(-age / 0.028)
                val = 0.125 * env * (math.sin(phase) + 0.2 * math.sin(2.0 * phase))
                left[start_idx + k] += val
                right[start_idx + k] += val
        elif kind == "chime":
            # Warm uplifting brand triad chime on end card
            for offset_s, note in ((0.0, 74), (0.07, 78), (0.14, 81)):
                c_start = start_idx + int(offset_s * sample_rate)
                if c_start >= frames:
                    continue
                c_len = min(int(1.2 * sample_rate), frames - c_start)
                hz = midi_to_hz(note)
                for k in range(c_len):
                    age = k / sample_rate
                    env = (1.0 - math.exp(-age / 0.005)) * math.exp(-age / 0.42)
                    ph = 2.0 * math.pi * hz * age
                    val = 0.075 * env * (math.sin(ph) + 0.25 * math.sin(2.0 * ph))
                    left[c_start + k] += val
                    right[c_start + k] += val

    # 5. Optional voiceover mixing with smooth lookahead/hold music ducking
    voice_used = None
    if voice_wav and Path(voice_wav).is_file():
        voice = load_voice_mono(voice_wav, sample_rate, frames)
        voice_used = str(voice_wav)
        # Pre-normalize background music bed gently so voice sits prominently on top
        bed_peak = max(max(abs(v) for v in left), max(abs(v) for v in right), 1e-6)
        bed_scale = 0.50 / bed_peak
        for i in range(frames):
            left[i] *= bed_scale
            right[i] *= bed_scale

        # Compute smoothed activity envelope with ~120ms lookahead so music ducks just before words start
        win = int(0.08 * sample_rate)
        look = int(0.10 * sample_rate)
        activity = array("d", [0.0]) * frames
        env = 0.0
        for i in range(frames):
            probe = abs(voice[min(frames - 1, i + look)])
            if probe > env:
                env = env * 0.996 + probe * 0.004
            else:
                env = env * 0.99965 + probe * 0.00035
            activity[i] = min(1.0, env * 14.0)

        for i in range(frames):
            # Duck music bed smoothly down to 26% (-11.7 dB) during speech, 85% in pauses
            duck = 0.85 - 0.59 * activity[i]
            v = voice[i] * 0.92
            left[i] = left[i] * duck + v
            right[i] = right[i] * duck + v

    # 6. Gentle normalization & fade-in / fade-out
    peak = max(max(abs(v) for v in left), max(abs(v) for v in right), 1e-6)
    gain = min(2.2, (0.88 if voice_used else 0.78) / peak)
    pcm = array("h")
    peak_final = 0
    sq_sum = 0.0
    for i in range(frames):
        t = i / sample_rate
        fade = min(1.0, t / 0.25, max(0.0, (duration - t) / 1.1))
        for val in (left[i], right[i]):
            sample = max(-32767, min(32767, round(val * gain * fade * 32767)))
            pcm.append(sample)
            peak_final = max(peak_final, abs(sample))
            sq_sum += (sample / 32768.0) ** 2

    if sys.byteorder != "little":
        pcm.byteswap()
    out_path = Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out_path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm.tobytes())

    return {
        "duration_seconds": duration,
        "sample_rate": sample_rate,
        "channels": 2,
        "tempo_bpm": bpm,
        "peak": peak_final / 32768.0,
        "rms": math.sqrt(sq_sum / max(1, frames * 2)),
        "sfx_count": len(sfx_events or []),
        "voice_track": voice_used,
        "source": "Original local procedural soundtrack and UI SFX; no external samples",
    }
