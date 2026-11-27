# NepTrails Video Development — Infographics

Self-contained workspace for NepTrails studio motion-infographics Reels, voiceover pipelines, storyboards, and versioned exports under `Content/Video Development/Infographics/`.

## Parent `Video Development/` Preservation

- All previously committed files in `../` (`Content/Video Development/`) remain untouched at their committed baseline, including the four immutable original Nepte and Nepti reference images in `../assets/characters/`, `../assets/manifest.json`, earlier drafts/reviews, and the original macOS/Swift review & rendering scripts in `../agent/`.
- `agent/infographics_paths.py` reuses the unmodified helpers in `../agent/prepare_review.py` and re-verifies all four immutable character hashes against `../assets/manifest.json` on every render without duplicating or altering those originals.

## Folder Guide

```text
Infographics/
├── README.md
├── SETUP.md                    # New-laptop setup guide (Windows, macOS, Linux)
├── .gitignore                  # Excludes .env, agent/tools/, __pycache__/, build caches
├── .env.example                # Template for optional user-authorized ElevenLabs config
├── agent/
│   ├── REEL_STUDIO.md          # Full pipeline, scene-type, and voiceover guide
│   ├── infographics_paths.py   # Shared paths, parent character verification, FFmpeg lookup
│   ├── reel_studio.py          # Declarative 1080×1920 30 fps motion-infographics renderer
│   ├── reel_audio.py           # Local procedural soundtrack, UI SFX, and voice ducking
│   ├── tts_indic_mio.py        # Offline Nepali/English neural TTS (SPRINGLab/Indic-Mio)
│   ├── tts_voiceover.py        # Offline CPU fallback TTS (Kala Nepali + Kokoro-82M English)
│   ├── tts_elevenlabs.py       # Optional user-authorized ElevenLabs TTS helper
│   ├── animate_characters.py   # Cross-platform Python/Pillow 2D puppet frame renderer
│   ├── storyboards/            # Declarative JSON storyboards
│   └── tools/                  # Git-ignored local TTS venv and offline model weights
├── assets/
│   ├── brand/                  # Official transparent NepTrails logos and icons
│   ├── rigs/                   # Derived character cutouts used as infographic cameos
│   ├── scenes/                 # Reference-anchored 3D scene keyframes
│   └── ui/                     # Product screenshots, route maps, and source posters
├── scripts/                    # Written Reel scripts (04+, versioned)
├── drafts/
│   ├── reviews/                # Preserved written review bundles from this workflow
│   └── voice/                  # Local/user-supplied voiceover WAVs and manifests
└── outputs/                    # Versioned MP4 exports, previews, contact sheets, manifests
```

## Quick Commands

Run from `Content/Video Development/Infographics`:

```sh
# Fast storyboard layout previews (no MP4 encode)
python -B agent/reel_studio.py agent/storyboards/nagarjun-hike-v004.json --output-dir outputs/nagarjun-hike-v006 --previews

# Full 1080×1920 H.264/AAC Reel render + frame decode check + contact sheet
python -B agent/reel_studio.py agent/storyboards/owner-invitation-v001.json --output-dir outputs/owner-invitation-v005

# Render with a voiceover WAV track (automatic smooth music ducking)
python -B agent/reel_studio.py agent/storyboards/owner-invitation-v001.json --output-dir outputs/owner-invitation-v005 --voice drafts/voice/owner-invitation-ne-mio-v001.wav

# Offline Nepali or English voiceover via Indic-Mio (uses git-ignored agent/tools/tts-venv)
agent/tools/tts-venv/Scripts/python.exe -B agent/tts_indic_mio.py agent/storyboards/owner-invitation-v001.json --output drafts/voice/owner-invitation-ne-mio-v002.wav --lang ne --voice female --emotion happy

# Zero-cost ElevenLabs character estimate (no network call)
python -B agent/tts_elevenlabs.py agent/storyboards/owner-invitation-v001.json --lang ne --estimate
```

See [SETUP.md](SETUP.md) for setting up this pipeline on a fresh laptop, and [agent/REEL_STUDIO.md](agent/REEL_STUDIO.md) for detailed scene types, audio options, and visual review rules.
