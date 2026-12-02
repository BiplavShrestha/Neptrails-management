#!/usr/bin/env python3
"""Generate timed local Nepali or English voiceover WAV tracks from a NepTrails storyboard.

- Nepali (`--lang ne`): local open-source Kala Nepali ONNX TTS model (`ampixa/real-nepali-v0.2-kala`)
  stored under `agent/tools/models/kala-nepali/`.
- English (`--lang en`): local open-source Kokoro-82M PyTorch model (`hexgrad/Kokoro-82M`)
  using `KModel` + `misaki.espeak.EspeakFallback` (no `spacy` dependency), 100% offline.
"""
import argparse
from array import array
from datetime import datetime
import io
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import types
from types import SimpleNamespace
import wave

from infographics_paths import (
    NEPAL_TIME,
    ROOT,
    digest,
    find_ffmpeg,
    local_path,
    resolve_tools_models_dir,
    save_json,
)


MODEL_DIR = resolve_tools_models_dir() / "kala-nepali"
KOKORO_LOCAL_DIR = resolve_tools_models_dir() / "kokoro-82m"

# Phonetic Nepali overrides tuned to real_nepali_v0.2 G2P (explicit halanta removes trailing schwa)
PRONUNCIATION_MAP = [
    (r"https?://(www\.)?neptrails\.com/?", "नेप्ट्रेल्स् डट कम"),
    (r"\bneptrails\.com\b", "नेप्ट्रेल्स् डट कम"),
    (r"\bNepTrails\b", "नेप्ट्रेल्स्"),
    (r"\bOwner Dashboard\b", "ओनर ड्यास् बोर्ड्"),
    (r"\bDashboard\b", "ड्यास् बोर्ड्"),
    (r"\s*[—–]\s*", ", "),
]

# English phonetic overrides for natural British/international pronunciation of Nepal trail & brand names
EN_PRONUNCIATION_MAP = [
    (r"https?://(www\.)?neptrails\.com/?", "Nep Trails dot com"),
    (r"\bneptrails\.com\b", "Nep Trails dot com"),
    (r"\bNepTrails\b", "Nep Trails"),
    (r"\bNagarjun\b", "Nagarjoon"),
    (r"\bSitapaila\b", "Sita Pyla"),
    (r"\bTergar\b", "Tergaar"),
    (r"\bOsel Ling\b", "Osel Ling"),
    (r"\bIchangu\b", "Itchangoo"),
    (r"\bRatomate\b", "Ratomatay"),
    (r"\bNarayan\b", "Narayun"),
    (r"\bBatase Dada\b", "Batasay Dada"),
    (r"\bGumba\b", "Goomba"),
    (r"\bMangsir\b", "Mungseer"),
    (r"\b10:00\s*AM\b", "ten in the morning"),
    (r"\s*[—–]\s*", ", "),
]


def prepare_nepali_text(text):
    out = text.strip()
    for pattern, repl in PRONUNCIATION_MAP:
        out = re.sub(pattern, repl, out, flags=re.IGNORECASE)
    return out


def prepare_english_text(text):
    out = text.strip()
    for pattern, repl in EN_PRONUNCIATION_MAP:
        out = re.sub(pattern, repl, out, flags=re.IGNORECASE)
    return out


def wav_bytes_to_float_samples(wav_bytes):
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        rate = wf.getframerate()
        ch = wf.getnchannels()
        sw = wf.getsampwidth()
        raw = wf.readframes(wf.getnframes())
    if sw != 2 or ch != 1:
        raise ValueError(f"Expected 16-bit mono WAV from TTS, got ch={ch}, sw={sw}")
    pcm = array("h")
    pcm.frombytes(raw)
    if sys.byteorder != "little":
        pcm.byteswap()
    return rate, [s / 32768.0 for s in pcm]


def trim_and_normalize(samples, sample_rate, threshold=0.012, pad_sec=0.035):
    if not samples:
        return samples
    peak = max(abs(s) for s in samples)
    if peak < 1e-5:
        return samples
    # Trim leading/trailing silence
    start = 0
    end = len(samples)
    abs_thr = peak * threshold
    while start < end and abs(samples[start]) < abs_thr:
        start += 1
    while end > start and abs(samples[end - 1]) < abs_thr:
        end -= 1
    pad = int(pad_sec * sample_rate)
    start = max(0, start - pad)
    end = min(len(samples), end + pad)
    trimmed = samples[start:end]
    if not trimmed:
        return samples

    # Normalize each cue to consistent vocal RMS loudness
    rms = math.sqrt(sum(s * s for s in trimmed) / len(trimmed))
    target_rms = 0.21
    gain = min(0.92 / max(abs(s) for s in trimmed), target_rms / max(rms, 1e-5))
    out = [max(-0.95, min(0.95, s * gain)) for s in trimmed]

    # Soft 15ms edge fade to prevent clicks
    fade_n = min(int(0.015 * sample_rate), len(out) // 4)
    for i in range(fade_n):
        w = i / max(1, fade_n)
        out[i] *= w
        out[-(i + 1)] *= w
    return out


def write_mono_wav(path, samples, sample_rate):
    pcm = array("h", (max(-32767, min(32767, round(s * 32767))) for s in samples))
    if sys.byteorder != "little":
        pcm.byteswap()
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm.tobytes())


def load_local_kala_engine():
    os.environ["HF_HUB_OFFLINE"] = "1"
    from kala_tts._infer import KalaEngine

    onnx_path = MODEL_DIR / "real_nepali_v02_kala.fp32.onnx"
    cfg_path = MODEL_DIR / "config.json"
    spk_path = MODEL_DIR / "speaker_id_map.json"
    for p in (onnx_path, cfg_path, spk_path):
        if not p.is_file():
            raise ValueError(f"Missing local Kala-TTS file: {p}")
    return KalaEngine(model_path=onnx_path, config_path=cfg_path, speakers_path=spk_path), onnx_path


def find_kokoro_snapshot():
    candidates = []
    if KOKORO_LOCAL_DIR.is_dir():
        candidates.append(KOKORO_LOCAL_DIR)
    hf_hub = Path.home() / ".cache" / "huggingface" / "hub" / "models--hexgrad--Kokoro-82M" / "snapshots"
    if hf_hub.is_dir():
        candidates.extend(sorted(hf_hub.iterdir(), reverse=True))
    for d in candidates:
        if (d / "config.json").is_file() and (d / "kokoro-v1_0.pth").is_file():
            return d
    raise ValueError("Missing local Kokoro-82M snapshot (config.json + kokoro-v1_0.pth).")


def load_local_kokoro_engine(voice="bm_lewis"):
    os.environ["HF_HUB_OFFLINE"] = "1"
    snap = find_kokoro_snapshot()
    voice_path = snap / "voices" / f"{voice}.pt"
    if not voice_path.is_file():
        avail = sorted(p.stem for p in (snap / "voices").glob("*.pt")) if (snap / "voices").is_dir() else []
        raise ValueError(f"Missing local Kokoro voice {voice!r} in {snap / 'voices'}; available: {avail}")

    # Load kokoro.model directly without importing kokoro.pipeline (which imports spacy)
    import importlib.util
    spec = importlib.util.find_spec("kokoro")
    if spec is None or not spec.submodule_search_locations:
        raise ValueError("kokoro package is not installed in this Python environment.")
    kokoro_dir = Path(list(spec.submodule_search_locations)[0])
    if "kokoro" not in sys.modules:
        pkg = types.ModuleType("kokoro")
        pkg.__path__ = [str(kokoro_dir)]
        sys.modules["kokoro"] = pkg

    import torch
    from kokoro.model import KModel
    from misaki.espeak import EspeakFallback

    british = voice.startswith("b")
    model = KModel(
        repo_id="hexgrad/Kokoro-82M",
        config=str(snap / "config.json"),
        model=str(snap / "kokoro-v1_0.pth"),
    ).eval()
    pack = torch.load(str(voice_path), map_location="cpu", weights_only=True)
    g2p = EspeakFallback(british=british)

    def synthesize_fn(text, speed=1.0):
        ps, _ = g2p(SimpleNamespace(text=text))
        if not ps:
            raise ValueError(f"Empty phoneme output for {text!r}")
        ps_clean = "".join(ch for ch in ps if ch in model.vocab)
        if not ps_clean:
            raise ValueError(f"No valid Kokoro vocab phonemes for {text!r}")
        idx = min(len(pack) - 1, max(0, len(ps_clean) - 1))
        out = model(ps_clean, pack[idx], speed=float(speed), return_output=True)
        return 24000, [float(x) for x in out.audio.numpy().tolist()]

    return synthesize_fn, snap / "kokoro-v1_0.pth", voice_path


def synthesize_storyboard_voice(storyboard_rel, output_wav_rel, lang="ne", speaker=None, base_speed=1.02):
    sb_path = local_path(ROOT, storyboard_rel)
    storyboard = json.loads(sb_path.read_text(encoding="utf-8"))
    out_wav = local_path(ROOT, output_wav_rel)
    out_wav.parent.mkdir(parents=True, exist_ok=True)

    cues = storyboard.get("voiceover_script", {}).get(lang)
    if not cues:
        raise ValueError(f"Storyboard has no voiceover_script.{lang} cues.")

    duration = float(sum(float(s["duration"]) for s in storyboard["scenes"]))
    ffmpeg = find_ffmpeg()

    if lang == "ne":
        speaker = speaker or "kala"
        engine, model_path = load_local_kala_engine()
        if speaker not in engine.speakers:
            raise ValueError(f"Unknown speaker {speaker!r}; available: {engine.speakers}")
        model_meta = {
            "model_repo": "ampixa/real-nepali-v0.2-kala",
            "model_file": model_path.relative_to(ROOT).as_posix() if model_path.is_relative_to(ROOT) else model_path.as_posix(),
            "model_sha256": digest(model_path),
            "license": "CC-BY-SA-4.0",
        }
        tts_rate = 22050
        prepare_fn = prepare_nepali_text
        def synth(spoken, spd):
            return wav_bytes_to_float_samples(engine.synthesize(spoken, speaker=speaker, length_scale=1.0 / spd))
    elif lang == "en":
        speaker = speaker or "bm_lewis"
        synth_kokoro, model_path, voice_path = load_local_kokoro_engine(voice=speaker)
        model_meta = {
            "model_repo": "hexgrad/Kokoro-82M",
            "model_file": model_path.name,
            "model_sha256": digest(model_path),
            "voice_file": voice_path.name,
            "voice_sha256": digest(voice_path),
            "license": "Apache-2.0",
        }
        tts_rate = 24000
        prepare_fn = prepare_english_text
        def synth(spoken, spd):
            return synth_kokoro(spoken, speed=spd)
    else:
        raise ValueError(f"Unsupported language {lang!r}; use 'ne' or 'en'.")

    timeline = [0.0] * int(round(duration * tts_rate))
    cue_records = []

    for idx, cue in enumerate(cues, 1):
        start_s = float(cue["start"])
        end_s = float(cue["end"])
        window = max(0.4, end_s - start_s)
        raw_text = cue["text"]
        spoken_text = prepare_fn(raw_text)

        speed = float(cue.get("speed", base_speed))
        rate, samples = synth(spoken_text, speed)
        tts_rate = rate
        samples = trim_and_normalize(samples, rate)
        actual_dur = len(samples) / rate

        # Auto-fit gently into the scene window if slightly long (up to 2 passes)
        if actual_dur > window:
            for _ in range(2):
                if actual_dur <= window:
                    break
                needed_speed = min(1.28, speed * (actual_dur / max(0.3, window - 0.05)))
                if abs(needed_speed - speed) < 0.01:
                    break
                speed = round(needed_speed, 3)
                rate, samples = synth(spoken_text, speed)
                samples = trim_and_normalize(samples, rate)
                actual_dur = len(samples) / rate

        # Place inside cue window with hard non-overlap guard before next cue
        next_start = float(cues[idx]["start"]) - 0.12 if idx < len(cues) else duration - 0.10
        slack = max(0.0, window - actual_dur)
        place_s = start_s + min(0.14, slack * 0.25)
        start_idx = int(round(place_s * rate))
        max_end_idx = min(len(timeline), int(round(next_start * rate)))
        max_len = max(0, max_end_idx - start_idx)
        for k in range(min(len(samples), max_len)):
            timeline[start_idx + k] = max(-0.98, min(0.98, timeline[start_idx + k] + samples[k]))

        cue_records.append({
            "index": idx,
            "window": [start_s, end_s],
            "placed_start_seconds": round(place_s, 3),
            "actual_duration_seconds": round(actual_dur, 3),
            "speed": speed,
            "original_text": raw_text,
            "spoken_text": spoken_text,
        })
        print(f"Cue {idx}: {actual_dur:.2f}s (window {window:.2f}s, speed {speed:.2f}x) -> {spoken_text}", flush=True)

    # Polish vocal presence & resample to 44100 Hz via local FFmpeg
    with tempfile.TemporaryDirectory(prefix="neptrails-vo-") as tmp:
        raw_wav = Path(tmp) / "raw_voice.wav"
        write_mono_wav(raw_wav, timeline, tts_rate)
        af = (
            "highpass=f=85,"
            "acompressor=threshold=-18dB:ratio=2.8:attack=10:release=110:makeup=2,"
            "equalizer=f=3200:t=q:w=1.2:g=2.2,"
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
        **model_meta,
        "offline_local": True,
        "speaker": speaker,
        "language": lang,
        "duration_seconds": duration,
        "output_wav": out_wav.relative_to(ROOT).as_posix(),
        "output_sha256": digest(out_wav),
        "cues": cue_records,
    }
    save_json(out_wav.with_suffix(".json"), manifest)
    print(f"Saved polished {lang} voiceover: " + str(out_wav), flush=True)
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("storyboard", help="Storyboard JSON path relative to Infographics")
    parser.add_argument("--output", required=True, help="Output WAV path relative to Infographics")
    parser.add_argument("--lang", default="ne", choices=("ne", "en"))
    parser.add_argument("--speaker", default=None, help="Speaker/voice ID (e.g. kala for ne, bm_lewis for en)")
    parser.add_argument("--speed", type=float, default=1.02, help="Base speaking speed")
    args = parser.parse_args()
    try:
        synthesize_storyboard_voice(args.storyboard, args.output, args.lang, args.speaker, args.speed)
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as err:
        print(str(err), file=sys.stderr)
        sys.exit(2)
