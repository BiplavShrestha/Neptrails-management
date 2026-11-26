# NepTrails Nagarjun Friday Free Hike Reel — User Human Voiceover Review (v005)

39.8-second vertical `1080 × 1920` (30 fps) Studio Motion-Infographics Reel featuring the **user's own studio-edited Nepali narration**, synced scene-by-scene and beat-by-beat with the **`Interested? Message Directly!`** end card and lookahead-ducked soundtrack & UI SFX.

- **Deliverable:** `outputs/nagarjun-hike-v005/neptrails-nagarjun-hike-reel.mp4` (`14,370,169` bytes, `39.800 s`, `H.264 / AAC`, `1,194/1,194` frames decoded cleanly).
- **Source voice & audio editing:** Derived from user-supplied `drafts/voice/nagarjun-hike-user-source-v001.mp4` (`WhatsApp_Audio_2026-11-26_at_16.22.48.mp4`), mastered to `drafts/voice/nagarjun-hike-user-edited-v001.wav`:
  - Removed leading mic tap/throat clear (`0.00–2.10 s`) and trailing handling noise (`44.64–46.14 s`).
  - Applied FFmpeg `90 Hz` rumble highpass, broadband `afftdn` noise reduction, warm vocal EQ (`+1.4 dB @ 210 Hz`, `+2.4 dB @ 3.1 kHz`), gentle de-essing (`-1.6 dB @ 6.8 kHz`), compression, per-block RMS leveling, and soft limiting.
  - Surgically spliced out the `0.44 s` mid-line false start in Block 4 (`22.34–22.80 s`) and smoothed pauses/hesitation in Blocks 3 & 8 with smooth crossfades.
  - Synced all 5 scene durations, all 3 Scene 2 stat card pops, and all 4 Scene 3 map spotlight beats in `agent/storyboards/nagarjun-hike-v004.json` directly to the user's exact spoken timestamps.
- **Audio & visual checks:** Listened directly to both isolated edited voice (`drafts/voice/nagarjun-hike-user-edited-v001.wav`) and final mixed soundtrack (`outputs/nagarjun-hike-v005/soundtrack.wav`), and inspected all 6 decoded stills on `reel-review-contact-sheet.png` (`2.6 s`, `12.2 s`, `15.8 s`, `23.4 s`, `31.2 s`, `36.8 s`). Confirmed seamless splices, clear vocal presence over lookahead-ducked music, synchronized SFX, zero text/mascot overlap, and all 4 immutable character assets unchanged.
- **Preserved prior versions:** `outputs/nagarjun-hike-v001/` (instrumental), `v002` (offline Kokoro English), `v003` (ElevenLabs English), and `v004` (ElevenLabs Nepali) remain preserved untouched.
- **Pending before publishing:** Explicit user approval of final video/audio; Nepti master status confirmation.
