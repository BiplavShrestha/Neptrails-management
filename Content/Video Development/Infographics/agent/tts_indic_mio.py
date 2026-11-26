#!/usr/bin/env python3
"""Generate expressive local Nepali & English voiceovers with SPRINGLab/Indic-Mio.

100% local, offline, commercial-safe (Apache-2.0) neural TTS pipeline:
- SPRINGLab/Indic-Mio (0.6B LLM speech tokenizer, Nepali + English + code-switching)
- Aratako/MioCodec-25Hz-24kHz (zero-shot speaker embedding + neural wave decoder)
- Automatic GPU (CUDA bfloat16) or CPU (float32) execution
- Pitch-preserving FFmpeg window fit + broadcast vocal mastering (44.1 kHz PCM)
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
import time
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


TOOLS_MODELS = resolve_tools_models_dir()
MIO_DIR = TOOLS_MODELS / "indic-mio"
CODEC_DIR = TOOLS_MODELS / "miocodec"
TORCH_CACHE_DIR = TOOLS_MODELS / "torch_cache"
SPEECH_OFFSET = 151669
AUDIO_VOCAB_SIZE = 12800

BUILTIN_VOICES = {
    "female": MIO_DIR / "samples/sample1.wav",
    "male": MIO_DIR / "samples/sample3.wav",
    "english_male": MIO_DIR / "samples/sample2.wav",
    "male_alt": MIO_DIR / "samples/sample4.wav",
}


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


def trim_and_normalize(samples, rate, threshold=0.015, pad_sec=0.04):
    if not samples:
        return samples
    peak = max(abs(s) for s in samples)
    if peak < 1e-5:
        return samples
    start = 0
    end = len(samples)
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
    target_rms = 0.22
    gain = min(0.92 / max(abs(s) for s in trimmed), target_rms / max(rms, 1e-5))
    out = [max(-0.95, min(0.95, s * gain)) for s in trimmed]

    fade_n = min(int(0.015 * rate), len(out) // 4)
    for i in range(fade_n):
        w = i / max(1, fade_n)
        out[i] *= w
        out[-(i + 1)] *= w
    return out


def time_fit_wav(ffmpeg, samples, rate, target_max_sec):
    """Apply gentle pitch-preserving FFmpeg atempo only if audio slightly exceeds scene window."""
    dur = len(samples) / rate
    if dur <= target_max_sec:
        return samples, 1.0
    factor = min(1.24, max(1.0, dur / max(0.3, target_max_sec - 0.04)))
    with tempfile.TemporaryDirectory(prefix="neptrails-tempo-") as tmp:
        in_w = Path(tmp) / "in.wav"
        out_w = Path(tmp) / "out.wav"
        write_mono_wav(in_w, samples, rate)
        subprocess.run(
            [
                ffmpeg, "-hide_banner", "-loglevel", "error", "-y",
                "-i", str(in_w),
                "-af", f"atempo={factor:.4f}",
                "-ar", str(rate), "-ac", "1", "-c:a", "pcm_s16le",
                str(out_w),
            ],
            check=True,
        )
        _, fitted = read_mono_wav(out_w)
    return trim_and_normalize(fitted, rate), round(factor, 3)


def prepare_text_for_mio(text, lang, emotion):
    out = text.strip()
    if lang == "ne":
        # Indic-Mio pronounces NepTrails and Owner Dashboard naturally in English;
        # convert dot-com URL into clear spoken words
        out = out.replace("neptrails.com", "NepTrails dot com")
        out = out.replace("—", ",")
    if emotion and f"<{emotion}>" not in out:
        out = f"{out} <{emotion}>"
    return out


def synthesize_storyboard_mio(
    storyboard_rel,
    output_wav_rel,
    lang="ne",
    voice="female",
    ref_audio=None,
    emotion="happy",
    seed=42,
    temperature=0.75,
):
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    if TORCH_CACHE_DIR.is_dir():
        os.environ["TORCH_HOME"] = str(TORCH_CACHE_DIR)

    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer
    from miocodec import MioCodecModel, load_audio

    sb_path = local_path(ROOT, storyboard_rel)
    storyboard = json.loads(sb_path.read_text(encoding="utf-8"))
    out_wav = local_path(ROOT, output_wav_rel)
    out_wav.parent.mkdir(parents=True, exist_ok=True)

    cues = storyboard.get("voiceover_script", {}).get(lang)
    if not cues:
        raise ValueError(f"Storyboard missing voiceover_script.{lang}")
    duration = float(sum(float(s["duration"]) for s in storyboard["scenes"]))

    if ref_audio:
        ref_path = local_path(ROOT, ref_audio)
    else:
        if voice not in BUILTIN_VOICES:
            raise ValueError(f"Unknown voice {voice!r}; choose from {list(BUILTIN_VOICES)}")
        ref_path = BUILTIN_VOICES[voice]
    if not ref_path.is_file():
        raise ValueError(f"Reference voice file missing: {ref_path}")

    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.bfloat16 if device == "cuda" else torch.float32
    print(f"Loading SPRINGLab/Indic-Mio & MioCodec on {device} ({dtype})...", flush=True)
    t0 = time.time()
    tokenizer = AutoTokenizer.from_pretrained(str(MIO_DIR), local_files_only=True)
    lm = AutoModelForCausalLM.from_pretrained(str(MIO_DIR), dtype=dtype, local_files_only=True).to(device).eval()
    codec = MioCodecModel.from_pretrained(
        config_path=str(CODEC_DIR / "config.yaml"),
        weights_path=str(CODEC_DIR / "model.safetensors"),
    ).to(device).eval()
    sr = int(codec.config.sample_rate)

    ref_wave = load_audio(str(ref_path), sample_rate=sr).to(device)
    global_emb = codec.encode(ref_wave, return_content=False, return_global=True).global_embedding
    print(f"Models ready in {time.time() - t0:.1f}s (sr={sr} Hz, voice={ref_path.name})", flush=True)

    ffmpeg = find_ffmpeg()
    timeline = [0.0] * int(round(duration * sr))
    cue_records = []

    for idx, cue in enumerate(cues, 1):
        start_s = float(cue["start"])
        end_s = float(cue["end"])
        window = max(0.5, end_s - start_s)
        cue_emotion = cue.get("emotion", emotion)
        spoken = prepare_text_for_mio(cue["text"], lang, cue_emotion)

        prompt = tokenizer.apply_chat_template(
            [{"role": "user", "content": spoken}],
            tokenize=False,
            add_generation_prompt=True,
        )
        inputs = tokenizer(prompt, return_tensors="pt").to(device)
        # Bound max tokens generously for the window (25 audio tokens/sec)
        max_toks = max(160, min(420, int((window + 2.5) * 32)))

        best_samples = None
        best_tokens = 0
        for attempt in range(2):
            torch.manual_seed(seed + idx * 17 + attempt * 101)
            t_gen = time.time()
            with torch.inference_mode():
                out = lm.generate(
                    **inputs,
                    max_new_tokens=max_toks,
                    do_sample=True,
                    temperature=temperature,
                    top_p=0.9,
                )
            gen = out[0][inputs["input_ids"].shape[1]:]
            codes = [t.item() - SPEECH_OFFSET for t in gen if SPEECH_OFFSET <= t.item() < SPEECH_OFFSET + AUDIO_VOCAB_SIZE]
            if len(codes) < 8:
                continue
            wav_tensor = codec.decode(
                global_embedding=global_emb,
                content_token_indices=torch.tensor(codes, dtype=torch.long, device=device),
            )
            samples = trim_and_normalize(wav_tensor.float().cpu().tolist(), sr)
            dur = len(samples) / sr
            print(f"Cue {idx} attempt {attempt + 1}: {dur:.2f}s ({len(codes)} tokens in {time.time() - t_gen:.1f}s) -> {spoken}", flush=True)
            best_samples = samples
            best_tokens = len(codes)
            if dur <= window * 1.24:
                break

        if not best_samples:
            raise ValueError(f"Indic-Mio produced no audio tokens for cue {idx}: {spoken!r}")

        fitted, tempo = time_fit_wav(ffmpeg, best_samples, sr, window)
        actual_dur = len(fitted) / sr

        next_start = float(cues[idx]["start"]) - 0.14 if idx < len(cues) else duration - 0.08
        slack = max(0.0, window - actual_dur)
        place_s = start_s + min(0.15, slack * 0.25)
        start_idx = int(round(place_s * sr))
        max_end_idx = min(len(timeline), int(round(next_start * sr)))
        max_len = max(0, max_end_idx - start_idx)
        for k in range(min(len(fitted), max_len)):
            timeline[start_idx + k] = max(-0.98, min(0.98, timeline[start_idx + k] + fitted[k]))

        cue_records.append({
            "index": idx,
            "window": [start_s, end_s],
            "placed_start_seconds": round(place_s, 3),
            "actual_duration_seconds": round(actual_dur, 3),
            "audio_tokens": best_tokens,
            "tempo_adjustment": tempo,
            "emotion": cue_emotion,
            "original_text": cue["text"],
            "spoken_text": spoken,
        })

    # Broadcast vocal polish & resample 24 kHz -> 44.1 kHz 16-bit PCM
    with tempfile.TemporaryDirectory(prefix="neptrails-mio-vo-") as tmp:
        raw_wav = Path(tmp) / "raw.wav"
        write_mono_wav(raw_wav, timeline, sr)
        af = (
            "highpass=f=80,"
            "acompressor=threshold=-18dB:ratio=2.5:attack=10:release=110:makeup=2,"
            "equalizer=f=3000:t=q:w=1.2:g=1.8,"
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
        "model_repo": "SPRINGLab/Indic-Mio",
        "codec_repo": "Aratako/MioCodec-25Hz-24kHz",
        "license": "Apache-2.0 / MIT",
        "offline_local": True,
        "device": device,
        "language": lang,
        "voice": voice if not ref_audio else ref_audio,
        "reference_audio_sha256": digest(ref_path),
        "emotion": emotion,
        "seed": seed,
        "duration_seconds": duration,
        "output_wav": out_wav.relative_to(ROOT).as_posix(),
        "output_sha256": digest(out_wav),
        "cues": cue_records,
    }
    save_json(out_wav.with_suffix(".json"), manifest)
    print("Saved Indic-Mio voiceover: " + str(out_wav), flush=True)
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("storyboard", help="Storyboard JSON path relative to Infographics")
    parser.add_argument("--output", required=True, help="Output WAV path relative to Infographics")
    parser.add_argument("--lang", default="ne", choices=("ne", "en"))
    parser.add_argument("--voice", default="female", choices=tuple(BUILTIN_VOICES.keys()))
    parser.add_argument("--ref-audio", default=None, help="Optional custom reference WAV path relative to Infographics")
    parser.add_argument("--emotion", default="happy", help="Emotion tag (happy, surprise, sad, etc. or empty)")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--temperature", type=float, default=0.75)
    args = parser.parse_args()
    try:
        synthesize_storyboard_mio(
            args.storyboard, args.output, args.lang, args.voice,
            args.ref_audio, args.emotion, args.seed, args.temperature,
        )
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as err:
        print(str(err), file=sys.stderr)
        sys.exit(2)
