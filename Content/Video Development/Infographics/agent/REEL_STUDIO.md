# NepTrails Studio Motion-Infographics Reels Pipeline

A reusable, free/open-source local video pipeline (`agent/reel_studio.py` + `agent/reel_audio.py`) that turns a declarative JSON storyboard, reference-anchored 3D scene illustrations, real product UI screenshots, and official transparent NepTrails logos into broadcast-ready **1080 × 1920, 30 fps** vertical Reels/TikToks/Shorts.

## Run a Storyboard

From `Content/Video Development/Infographics`, with Python 3.11+, Pillow, and FFmpeg (`libfreetype`/`libharfbuzz` enabled):

```sh
# Render fast layout previews across all scenes without encoding MP4
python -B agent/reel_studio.py agent/storyboards/owner-invitation-v001.json --output-dir outputs/owner-invitation-v001 --previews

# Render full H.264/AAC MP4 + 600-frame decode verification + review contact sheet
python -B agent/reel_studio.py agent/storyboards/owner-invitation-v001.json --output-dir outputs/owner-invitation-v001
```

Each output folder must be a fresh version (`_v001`, `_v002`, …); the script refuses to overwrite an existing MP4.

## Supported Scene Types

- `ken_burns`: Subpixel-smooth camera zoom & pan over a high-resolution scene image, top/bottom cinematic contrast scrims, drifting warm bokeh motes, official top brand pill, animated kicker capsule, staggered Nepali + English headlines, optional staggered infographic benefit cards, and bottom captions.
- `product_showcase`: Floating 3D-shaded smartphone mockup framing an exact UI screenshot (e.g., `assets/ui/owner-dashboard-v001.jpg`) over a blurred emerald studio backdrop, with sequential animated golden spotlight callout boxes + floating bilingual explanation cards + optional Nepte mascot cameo.
- `route_map_showcase`: Floating golden-trimmed map viewer framing a clean route map image with smooth pan/zoom camera tour across sequential waypoint spotlights, a live animated elevation profile infographic strip, bilingual stop callout cards, optional map disclaimer badge, and peeking Nepte mascot cameo.
- `feature_grid`: Frosted dark-emerald studio backdrop with an animated 2×2 infographic card grid (custom vector icons, Nepali + English labels), sequential golden spotlight pulses synced with audio pops, peeking Nepte mascot cameo + summary strip, and active bilingual callout card.
- `journey_flow`: Animated 4-step vertical timeline infographic with a live-filling golden progress rail, pulsing circular step nodes, sequential active step card illumination, and peeking Nepte mascot note strip.
- `comparison_card`: Data-infographic Before-vs-After comparison scene with side-by-side stat cards (animated strikethrough on old value, golden transition arrow, pulsing new value), animated horizontal comparison bar chart, peeking Nepte note strip, and optional verification disclaimer pill.
- `end_card`: Deep NepTrails forest-green radial studio backdrop with subtle topographic rings, official white-text logo scaling in, pulsing golden CTA capsule (`neptrails.com`), tagline, and Nepte/Nepti cameo.

## Local Nepali & English Voiceover (`agent/tts_indic_mio.py`)

Primary expressive voiceover uses **`SPRINGLab/Indic-Mio`** (Apache-2.0, 0.6B neural speech LLM) + **`Aratako/MioCodec-25Hz-24kHz`** (MIT) stored 100% offline inside the git-ignored `agent/tools/` directory (`agent/tools/tts-venv/` and `agent/tools/models/`). It supports **Nepali (`--lang ne`)**, **English (`--lang en`)**, seamless Nepali-English code-switching, emotion tags (`<happy>`, `<surprise>`), and zero-shot voice cloning (`--ref-audio`).

```sh
# 1. Synthesize expressive local Nepali voiceover (100% offline)
agent/tools/tts-venv/Scripts/python.exe -B agent/tts_indic_mio.py agent/storyboards/owner-invitation-v001.json --output drafts/voice/owner-invitation-ne-mio-v001.wav --lang ne --voice female --emotion happy

#    Or English voiceover from the exact same storyboard:
agent/tools/tts-venv/Scripts/python.exe -B agent/tts_indic_mio.py agent/storyboards/owner-invitation-v001.json --output drafts/voice/owner-invitation-en-mio-v001.wav --lang en --voice female --emotion happy

# 2. Render new Reel version with automatic lookahead music ducking (~-12 dB during speech)
python -B agent/reel_studio.py agent/storyboards/owner-invitation-v001.json --output-dir outputs/owner-invitation-v003 --voice drafts/voice/owner-invitation-ne-mio-v001.wav
```

*(A lighter CPU-only fallback, `agent/tts_voiceover.py`, is also preserved in `agent/` supporting Nepali via `ampixa/real-nepali-v0.2-kala` (`--lang ne`) and offline English via `hexgrad/Kokoro-82M` (`--lang en --speaker bm_lewis`, using `KModel` + `misaki.espeak` without `spacy`).)*

`reel_audio.py` automatically measures the voice activity envelope with lookahead and ducks the background soundtrack smoothly during speech while keeping transition whooshes and UI pops intact.

## Optional ElevenLabs Voiceover (`agent/tts_elevenlabs.py`)

When explicitly authorized by the user, you can also generate Nepali (`--lang ne`) or English (`--lang en`) voiceovers via ElevenLabs (`eleven_v3` default):

1. Paste your scoped API key into the git-ignored `Content/Video Development/Infographics/.env` (see `.env.example`).
2. Estimate character cost locally before calling the API:
   ```sh
   python -B agent/tts_elevenlabs.py agent/storyboards/owner-invitation-v001.json --lang ne --estimate
   ```
3. List account voices (if `Voices: Read` is enabled) or pass `--voice-id` directly, generate the WAV, and render with `reel_studio.py --voice`:
   ```sh
   python -B agent/tts_elevenlabs.py --list-voices
   python -B agent/tts_elevenlabs.py agent/storyboards/owner-invitation-v001.json --output drafts/voice/owner-invitation-ne-11l-v001.wav --lang ne --voice-id YOUR_VOICE_ID
   python -B agent/reel_studio.py agent/storyboards/owner-invitation-v001.json --output-dir outputs/owner-invitation-v004 --voice drafts/voice/owner-invitation-ne-11l-v001.wav
   ```

## Visual Continuity & Verification Rules

- The four immutable original Nepte and Nepti character reference binaries remain untouched in `../assets/characters/` and are verified via `../assets/manifest.json` (through `agent/infographics_paths.py`).
- All scene keyframes featuring Nepte and Nepti must be generated from the approved `nepte-master-v1` JPEG and `nepte-nepti-sample` PNG without AI-baked text or human hikers.
- Every render re-verifies all four immutable character hashes in `../assets/manifest.json`, decodes every output frame (`framemd5`), verifies AAC audio, and writes `reel-review-contact-sheet.png` and `render-manifest.json` for visual inspection before any user publication approval.
