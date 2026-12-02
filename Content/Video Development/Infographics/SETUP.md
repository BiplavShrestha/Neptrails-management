# NepTrails Infographics Video Pipeline — New Laptop Setup Guide

Step-by-step instructions to clone and run the **NepTrails Studio Motion-Infographics Reels Pipeline** (`Content/Video Development/Infographics/`) on a fresh **Windows**, **macOS**, or **Linux** laptop.

> **Why setup is needed on a new laptop:** Heavy binaries, virtual environments, offline AI voiceover weights (`agent/tools/`), and secrets (`.env`) are intentionally excluded from Git via `.gitignore`. All scripts, storyboards, logos, character references, scene keyframes, and rendered deliverables are already in the repository.

---

## 1. Prerequisites & Clone

Install **Git**, **Python 3.11 or 3.12**, and **FFmpeg** (with `libfreetype`, `libharfbuzz`, and `libx264` enabled so Nepali Devanagari renders cleanly):

### Windows (PowerShell)
```powershell
winget install Git.Git
winget install Python.Python.3.12
winget install Gyan.FFmpeg
```
*(Close and reopen PowerShell after installing so `git`, `python`, and `ffmpeg` are on `PATH`.)*

### macOS (Homebrew)
```bash
brew install git python@3.12 ffmpeg
```

### Ubuntu / Debian Linux
```bash
sudo apt update
sudo apt install -y git python3 python3-venv python3-pip ffmpeg fonts-noto-core fonts-dejavu-core
```

### Verify FFmpeg HarfBuzz & Devanagari Support
```bash
ffmpeg -version
ffmpeg -buildconf | grep -iE "harfbuzz|freetype|libx264"
```
*(On Windows PowerShell: `ffmpeg -buildconf | Select-String -Pattern 'harfbuzz|freetype|libx264'`.)*

### Required System Fonts (Checked Automatically by `reel_studio.py`)
- **Windows:** `Nirmala.ttc` + `segoeuib.ttf` (pre-installed on Windows 10/11).
- **macOS:** `Devanagari Sangam MN.ttc` + `SFNS.ttf` / `Helvetica.ttc` (pre-installed on macOS).
- **Linux:** `NotoSansDevanagari-Bold.ttf` (`fonts-noto-core`) + `DejaVuSans-Bold.ttf` (`fonts-dejavu-core`).

### Clone the Repository
```bash
git clone <YOUR_REPO_URL> Neptrails-management
cd "Neptrails-management/Content/Video Development/Infographics"
```

---

## 2. Tier 1 Setup — Video Rendering Engine (Required, ~1 minute)

This unlocks `reel_studio.py`, `reel_audio.py`, layout previews, full `1080 × 1920` 30 fps H.264/AAC MP4 renders, procedural music/SFX, and mixing any pre-recorded or existing `.wav` voiceover.

```bash
python -m pip install --upgrade pip pillow
```

*(If `ffmpeg` is not on your global `PATH`, you can alternatively install `imageio-ffmpeg` or set `IMAGEIO_FFMPEG_EXE` to your `ffmpeg` binary path.)*

### Smoke Test Tier 1
From `Content/Video Development/Infographics`:

```bash
# 1. Verify all 4 immutable Nepte & Nepti reference binaries in ../assets/characters/
python -B ../agent/prepare_review.py --check-assets

# 2. Render fast storyboard layout previews (no MP4 encode)
python -B agent/reel_studio.py agent/storyboards/what-is-neptrails-v001.json --output-dir outputs/setup-smoke-preview --previews
```
Check that `outputs/setup-smoke-preview/draft-preview-1.png` … `draft-preview-7.png` render crisp Nepali + English text, then remove that temporary folder (`outputs/setup-smoke-preview`) when done.

---

## 3. Tier 2 Setup — Free Offline Nepali & English Neural Voiceover (`SPRINGLab/Indic-Mio`)

Skip this section if you only render videos with human-recorded `.wav` voiceovers or instrumental music. Complete this once (requires internet only during download; **100% offline afterward**).

### 3.1 Create the Isolated `agent/tools/tts-venv` Virtual Environment

**Windows (PowerShell)** — from `Content/Video Development/Infographics`:
```powershell
python -m venv agent/tools/tts-venv
$py = ".\agent\tools\tts-venv\Scripts\python.exe"
& $py -m pip install --upgrade pip

# Install PyTorch (CPU default; for NVIDIA CUDA GPU replace index-url with cu124/cu126 from pytorch.org)
& $py -m pip install torch torchaudio

# Core Indic-Mio & MioCodec dependencies
& $py -m pip install transformers accelerate safetensors huggingface_hub soundfile pillow einops requests tqdm pyyaml
& $py -m pip install "git+https://github.com/Aratako/MioCodec.git@f41765d4d6f48649461fbb0c67add80169ce0f00"
```

**macOS / Linux (Bash)** — from `Content/Video Development/Infographics`:
```bash
python3 -m venv agent/tools/tts-venv
PY="./agent/tools/tts-venv/bin/python"
"$PY" -m pip install --upgrade pip
"$PY" -m pip install torch torchaudio
"$PY" -m pip install transformers accelerate safetensors huggingface_hub soundfile pillow einops requests tqdm pyyaml
"$PY" -m pip install "git+https://github.com/Aratako/MioCodec.git@f41765d4d6f48649461fbb0c67add80169ce0f00"
```

### 3.2 Download Offline Model Weights into `agent/tools/models/` (~3 GB total)

Run this one-time download script using the `tts-venv` Python (downloads `SPRINGLab/Indic-Mio`, `Aratako/MioCodec-25Hz-24kHz`, and MioCodec's `wavlm_base_plus.pth` checkpoint into git-ignored `agent/tools/models/`):

**Windows (PowerShell):**
```powershell
$py = ".\agent\tools\tts-venv\Scripts\python.exe"
& $py -c "
import os
from pathlib import Path
from huggingface_hub import snapshot_download

models = Path('agent/tools/models')
mio_dir = models / 'indic-mio'
codec_dir = models / 'miocodec'
torch_cache = models / 'torch_cache'
for d in (mio_dir, codec_dir, torch_cache):
    d.mkdir(parents=True, exist_ok=True)

snapshot_download('SPRINGLab/Indic-Mio', local_dir=str(mio_dir))
snapshot_download('Aratako/MioCodec-25Hz-24kHz', local_dir=str(codec_dir))

# Warm MioCodec once online so wavlm_base_plus.pth caches under agent/tools/models/torch_cache
os.environ['TORCH_HOME'] = str(torch_cache.resolve())
from miocodec import MioCodecModel
MioCodecModel.from_pretrained(
    config_path=str(codec_dir / 'config.yaml'),
    weights_path=str(codec_dir / 'model.safetensors'),
)
print('OFFLINE_MODELS_READY')
"
```

**macOS / Linux (Bash):** Replace `$py` with `./agent/tools/tts-venv/bin/python` and run the same Python snippet.

### 3.3 *(Optional)* Fallback Offline Engines (`tts_voiceover.py` — Kala Nepali + Kokoro-82M English)

Only needed if you want to run the lighter fallback script `agent/tts_voiceover.py`:

```bash
# Using tts-venv python:
# Nepali CPU ONNX fallback (ampixa/real-nepali-v0.2-kala) + English CPU fallback (hexgrad/Kokoro-82M)
<tts-venv-python> -m pip install kala-tts onnxruntime kokoro misaki espeakng-loader

<tts-venv-python> -c "
from huggingface_hub import snapshot_download
snapshot_download('ampixa/real-nepali-v0.2-kala', local_dir='agent/tools/models/kala-nepali')
snapshot_download('hexgrad/Kokoro-82M', local_dir='agent/tools/models/kokoro-82m')
"
```

### 3.4 Verify Offline Indic-Mio Voiceover

**Windows:**
```powershell
.\agent\tools\tts-venv\Scripts\python.exe -B agent/tts_indic_mio.py agent/storyboards/what-is-neptrails-v001.json --output drafts/voice/setup-test-v001.wav --lang ne --voice female --emotion happy
```

**macOS / Linux:**
```bash
./agent/tools/tts-venv/bin/python -B agent/tts_indic_mio.py agent/storyboards/what-is-neptrails-v001.json --output drafts/voice/setup-test-v001.wav --lang ne --voice female --emotion happy
```

> **Tip for Nepali numbers in Indic-Mio:** Spell numbers out in Devanagari words (`पाँच सय डलर`, `पचास डलर`) inside `voiceover_script.ne` instead of raw digits (`५००`, `५०`) so Indic-Mio pronounces multi-digit values accurately. Keep display text on screen concise (`$500`, `$50/day`).

---

## 4. *(Optional)* ElevenLabs Voiceover Setup (`tts_elevenlabs.py`)

Only use ElevenLabs when explicitly authorized (external paid API):

1. Copy `.env.example` to `.env` inside `Content/Video Development/Infographics/`:
   ```bash
   cp .env.example .env
   ```
2. Paste your scoped `ELEVENLABS_API_KEY` (and optional `ELEVENLABS_VOICE_ID`) into `.env`. Never commit `.env` (already git-ignored).
3. Run a zero-cost character count estimate before making any API call:
   ```bash
   python -B agent/tts_elevenlabs.py agent/storyboards/what-is-neptrails-v001.json --lang ne --estimate
   ```

---

## 5. Standard End-to-End Production Workflow for a New Reel

Run all commands from `Content/Video Development/Infographics/`:

1. **Generate or place scene keyframes** under `assets/scenes/<campaign>-v001/` (vertical 9:16, anchored to immutable `../assets/characters/647FF704-E4C4-43B2-B793-CF3B889F80B0.jpeg` and `../assets/characters/Meet Nepte and Nepti, Your Trail Guides.png`, zero AI-baked text, zero human hikers, characters in lower ~45% leaving open top space for overlays).
2. **Write the script** in `scripts/<nn>-<campaign>-reel.md` and **declarative JSON storyboard** in `agent/storyboards/<campaign>-v001.json` (supported scene types: `ken_burns`, `product_showcase`, `route_map_showcase`, `feature_grid`, `journey_flow`, `comparison_card`, `end_card`). See [agent/REEL_STUDIO.md](agent/REEL_STUDIO.md).
3. **Preview layout first (fast, ~5 seconds):**
   ```bash
   python -B agent/reel_studio.py agent/storyboards/<campaign>-v001.json --output-dir outputs/<campaign>-v001 --previews
   ```
   Inspect `draft-preview-*.png` to verify Devanagari text fit and zero mascot overlap, then delete the temporary `draft-preview-*.png` files before final render.
4. **Synthesize offline Nepali voiceover** (or supply a mastered 16-bit PCM WAV from human audio):
   ```powershell
   .\agent\tools\tts-venv\Scripts\python.exe -B agent/tts_indic_mio.py agent/storyboards/<campaign>-v001.json --output drafts/voice/<campaign>-ne-mio-v001.wav --lang ne --voice female --emotion happy
   ```
5. **Render full verified `1080 × 1920` 30 fps H.264/AAC MP4:**
   ```bash
   python -B agent/reel_studio.py agent/storyboards/<campaign>-v001.json --output-dir outputs/<campaign>-v001 --voice drafts/voice/<campaign>-ne-mio-v001.wav
   ```
   *(The script automatically verifies all 4 parent character hashes, decodes every frame via `framemd5`, checks the AAC stream, and generates `reel-review-contact-sheet.png` and `render-manifest.json`. Always bump to `-v002`, `-v003`, … for revisions—existing MP4s are never overwritten.)*
6. **Mandatory QA before sharing/publishing:**
   - Visually inspect `outputs/<campaign>-v001/reel-review-contact-sheet.png`.
   - Listen directly to `outputs/<campaign>-v001/soundtrack.wav` (verify Nepali pronunciation, cue pacing, and music ducking).
   - Record review evidence in `outputs/<campaign>-v001/REVIEW.md`.

---

## 6. Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Free FFmpeg binary missing` | Install FFmpeg (Section 1) and reopen your terminal, or set `IMAGEIO_FFMPEG_EXE=/full/path/to/ffmpeg`. |
| Broken Devanagari ligatures / boxes in text | Your FFmpeg lacks `libharfbuzz` or system Nepali font is missing. Install full FFmpeg build (`Gyan.FFmpeg` on Windows, `ffmpeg` on macOS/Linux) and `fonts-noto-core` on Linux. |
| `Indic-Mio` runs slowly on CPU | Expect ~15–30 s per short cue (~2 min per 23 s Reel) on CPU. Keep cues concise (5–10 words) and run one video at a time to avoid PyTorch CPU thread contention; an NVIDIA GPU (`torch` CUDA build) runs ~10× faster automatically. |
| `MioCodec` fails offline looking for `wavlm_base_plus.pth` | Re-run Step 3.2 once while online so `wavlm_base_plus.pth` is cached inside `agent/tools/models/torch_cache/hub/checkpoints/`. |
| `Video already exists; choose a new --output-dir` | Preservation safeguard — pass a fresh version folder (e.g. `--output-dir outputs/<campaign>-v002`). |
