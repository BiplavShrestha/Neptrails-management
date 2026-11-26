#!/usr/bin/env python3
"""Optional ElevenLabs TTS voiceover generator for NepTrails storyboards.

Reads ELEVENLABS_API_KEY from environment or git-ignored Content/Video Development/Infographics/.env.
Never prints, logs, or writes API keys into manifests. Only makes network calls when
explicitly invoked by the user (use --estimate for a zero-cost character-count check).
"""
import argparse
from array import array
from datetime import datetime
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import wave

from infographics_paths import NEPAL_TIME, ROOT, digest, find_ffmpeg, local_path, save_json


API_BASE = "https://api.elevenlabs.io/v1"


def parse_env_file(path):
    values = {}
    if not path.is_file():
        return values
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
            val = val[1:-1]
        if key:
            values[key] = val
    return values


def load_config():
    """Load ElevenLabs config with precedence: process env > Infographics/.env."""
    file_vals = parse_env_file(ROOT / ".env")
    def get_val(name, default=""):
        env_v = os.environ.get(name)
        if env_v is not None and env_v.strip():
            return env_v.strip()
        return file_vals.get(name, default).strip()

    return {
        "api_key": get_val("ELEVENLABS_API_KEY"),
        "model_id": get_val("ELEVENLABS_MODEL_ID", "eleven_v3") or "eleven_v3",
        "voice_id": get_val("ELEVENLABS_VOICE_ID"),
    }


def api_request(url, api_key, method="GET", payload=None, accept="application/json"):
    headers = {
        "xi-api-key": api_key,
        "Accept": accept,
    }
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.read()
    except urllib.error.HTTPError as err:
        body = err.read().decode("utf-8", errors="replace")[:500]
        raise ValueError(f"ElevenLabs API error HTTP {err.code}: {body}") from None
    except urllib.error.URLError as err:
        raise ValueError(f"ElevenLabs network error: {err.reason}") from None


def list_voices(api_key):
    raw = api_request(f"{API_BASE}/voices", api_key)
    data = json.loads(raw.decode("utf-8"))
    voices = data.get("voices", [])
    for v in voices:
        labels = v.get("labels") or {}
        accent = labels.get("accent", "")
        gender = labels.get("gender", "")
        desc = ", ".join(x for x in (gender, accent, v.get("category", "")) if x)
        print(f"{v.get('voice_id')}  |  {v.get('name')}  ({desc})")
    return voices


def read_mono_wav(path):
    with wave.open(str(path), "rb") as wf:
        rate = wf.getframerate()
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        raw = wf.readframes(wf.getnframes())
    if sw != 2:
        raise ValueError("Expected 16-bit PCM WAV")
    pcm = array("h")
    pcm.frombytes(raw)
    if sys.byteorder != "little":
        pcm.byteswap()
    if ch == 1:
        return rate, [s / 32768.0 for s in pcm]
    return rate, [0.5 * (pcm[i] + pcm[i + 1]) / 32768.0 for i in range(0, len(pcm), ch)]


def write_mono_wav(path, samples, rate):
    pcm = array("h", (max(-32767, min(32767, round(s * 32767))) for s in samples))
    if sys.byteorder != "little":
        pcm.byteswap()
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        wf.writeframes(pcm.tobytes())


def trim_and_normalize(samples, rate, threshold=0.012, pad_sec=0.04):
    if not samples:
        return samples
    peak = max(abs(s) for s in samples)
    if peak < 1e-5:
        return samples
    start, end = 0, len(samples)
    thr = peak * threshold
    while start < end and abs(samples[start]) < thr:
        start += 1
    while end > start and abs(samples[end - 1]) < thr:
        end -= 1
    pad = int(pad_sec * rate)
    start = max(0, start - pad)
    end = min(len(samples), end + pad)
    trimmed = samples[start:end]
    if not trimmed:
        return samples
    rms = math.sqrt(sum(s * s for s in trimmed) / len(trimmed))
    gain = min(0.92 / max(abs(s) for s in trimmed), 0.22 / max(rms, 1e-5))
    out = [max(-0.95, min(0.95, s * gain)) for s in trimmed]
    fade_n = min(int(0.015 * rate), len(out) // 4)
    for i in range(fade_n):
        w = i / max(1, fade_n)
        out[i] *= w
        out[-(i + 1)] *= w
    return out


def decode_and_fit(ffmpeg, audio_bytes, ext, target_max_sec, rate=44100):
    with tempfile.TemporaryDirectory(prefix="neptrails-11l-") as tmp:
        raw_in = Path(tmp) / f"cue.{ext}"
        wav_dec = Path(tmp) / "dec.wav"
        raw_in.write_bytes(audio_bytes)
        subprocess.run(
            [
                ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
                "-i", str(raw_in),
                "-ar", str(rate), "-ac", "1", "-c:a", "pcm_s16le",
                str(wav_dec),
            ],
            check=True,
        )
        _, samples = read_mono_wav(wav_dec)
        samples = trim_and_normalize(samples, rate)
        dur = len(samples) / rate
        if dur <= target_max_sec:
            return samples, 1.0
        factor = min(1.24, max(1.0, dur / max(0.3, target_max_sec - 0.04)))
        wav_fit = Path(tmp) / "fit.wav"
        write_mono_wav(wav_dec, samples, rate)
        subprocess.run(
            [
                ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
                "-i", str(wav_dec),
                "-af", f"atempo={factor:.4f}",
                "-ar", str(rate), "-ac", "1", "-c:a", "pcm_s16le",
                str(wav_fit),
            ],
            check=True,
        )
        _, fitted = read_mono_wav(wav_fit)
        return trim_and_normalize(fitted, rate), round(factor, 3)


def synthesize_storyboard_elevenlabs(
    storyboard_rel,
    output_wav_rel,
    lang="ne",
    voice_id=None,
    model_id=None,
    stability=0.5,
    similarity_boost=0.75,
    estimate_only=False,
):
    sb_path = local_path(ROOT, storyboard_rel)
    storyboard = json.loads(sb_path.read_text(encoding="utf-8"))
    cues = storyboard.get("voiceover_script", {}).get(lang)
    if not cues:
        raise ValueError(f"Storyboard missing voiceover_script.{lang}")

    total_chars = sum(len(c["text"].strip()) for c in cues)
    if estimate_only:
        print(f"Storyboard: {storyboard_rel} (lang={lang})")
        print(f"Cues: {len(cues)} | Estimated ElevenLabs characters: {total_chars}")
        for idx, c in enumerate(cues, 1):
            print(f"  Cue {idx} ({len(c['text'].strip())} chars): {c['text'].strip()}")
        return None

    cfg = load_config()
    api_key = cfg["api_key"]
    if not api_key:
        raise ValueError("ELEVENLABS_API_KEY is empty. Paste your key into Content/Video Development/Infographics/.env")
    chosen_model = model_id or cfg["model_id"] or "eleven_v3"
    chosen_voice = voice_id or cfg["voice_id"]
    if not chosen_voice:
        raise ValueError("No voice_id set. Pass --voice-id <id> or set ELEVENLABS_VOICE_ID in Content/Video Development/Infographics/.env")

    out_wav = local_path(ROOT, output_wav_rel)
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    duration = float(sum(float(s["duration"]) for s in storyboard["scenes"]))
    rate = 44100
    timeline = [0.0] * int(round(duration * rate))
    ffmpeg = find_ffmpeg()
    cue_records = []

    url = f"{API_BASE}/text-to-speech/{chosen_voice}?output_format=mp3_44100_128"
    for idx, cue in enumerate(cues, 1):
        start_s = float(cue["start"])
        end_s = float(cue["end"])
        window = max(0.5, end_s - start_s)
        text = cue["text"].strip()
        payload = {
            "text": text,
            "model_id": chosen_model,
            "voice_settings": {
                "stability": stability,
                "similarity_boost": similarity_boost,
            },
        }
        mp3_bytes = api_request(url, api_key, method="POST", payload=payload, accept="audio/mpeg")
        fitted, tempo = decode_and_fit(ffmpeg, mp3_bytes, "mp3", window, rate=rate)
        actual_dur = len(fitted) / rate

        next_start = float(cues[idx]["start"]) - 0.14 if idx < len(cues) else duration - 0.08
        slack = max(0.0, window - actual_dur)
        place_s = start_s + min(0.15, slack * 0.25)
        start_idx = int(round(place_s * rate))
        max_end_idx = min(len(timeline), int(round(next_start * rate)))
        max_len = max(0, max_end_idx - start_idx)
        for k in range(min(len(fitted), max_len)):
            timeline[start_idx + k] = max(-0.98, min(0.98, timeline[start_idx + k] + fitted[k]))

        cue_records.append({
            "index": idx,
            "window": [start_s, end_s],
            "placed_start_seconds": round(place_s, 3),
            "actual_duration_seconds": round(actual_dur, 3),
            "tempo_adjustment": tempo,
            "characters": len(text),
            "text": text,
        })
        print(f"Cue {idx}: {actual_dur:.2f}s (window {window:.2f}s, tempo {tempo}x) -> {text}", flush=True)

    with tempfile.TemporaryDirectory(prefix="neptrails-11l-master-") as tmp:
        raw_wav = Path(tmp) / "raw.wav"
        write_mono_wav(raw_wav, timeline, rate)
        af = (
            "highpass=f=75,"
            "acompressor=threshold=-18dB:ratio=2.2:attack=10:release=110:makeup=1.5,"
            "alimiter=limit=0.92"
        )
        subprocess.run(
            [
                ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
                "-i", str(raw_wav),
                "-af", af,
                "-ar", "44100", "-ac", "1", "-c:a", "pcm_s16le",
                str(out_wav),
            ],
            check=True,
        )

    manifest = {
        "timestamp_nst": datetime.now(NEPAL_TIME).isoformat(timespec="seconds"),
        "provider": "ElevenLabs",
        "model_id": chosen_model,
        "voice_id": chosen_voice,
        "offline_local": False,
        "language": lang,
        "characters_billed_estimate": total_chars,
        "duration_seconds": duration,
        "output_wav": out_wav.relative_to(ROOT).as_posix(),
        "output_sha256": digest(out_wav),
        "cues": cue_records,
    }
    save_json(out_wav.with_suffix(".json"), manifest)
    print("Saved ElevenLabs voiceover: " + str(out_wav), flush=True)
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("storyboard", nargs="?", help="Storyboard JSON path relative to Infographics")
    parser.add_argument("--output", help="Output WAV path relative to Infographics")
    parser.add_argument("--lang", default="ne", choices=("ne", "en"))
    parser.add_argument("--voice-id", default=None, help="ElevenLabs voice ID (or set ELEVENLABS_VOICE_ID in .env)")
    parser.add_argument("--model", default=None, help="ElevenLabs model_id (default: eleven_v3)")
    parser.add_argument("--stability", type=float, default=0.5)
    parser.add_argument("--similarity", type=float, default=0.75)
    parser.add_argument("--list-voices", action="store_true", help="List available voices from ElevenLabs (requires Voices: Read)")
    parser.add_argument("--estimate", action="store_true", help="Print character count without calling API")
    args = parser.parse_args()
    try:
        if args.list_voices:
            cfg = load_config()
            if not cfg["api_key"]:
                raise ValueError("ELEVENLABS_API_KEY is empty in Content/Video Development/Infographics/.env")
            list_voices(cfg["api_key"])
        else:
            if not args.storyboard:
                parser.error("provide a storyboard path or --list-voices")
            if not args.estimate and not args.output:
                parser.error("--output is required unless using --estimate")
            synthesize_storyboard_elevenlabs(
                args.storyboard, args.output, args.lang,
                args.voice_id, args.model, args.stability, args.similarity, args.estimate,
            )
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as err:
        print(str(err), file=sys.stderr)
        sys.exit(2)
