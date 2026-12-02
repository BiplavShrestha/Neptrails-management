# NepTrails Owner Invitation Reel — Nepali Voiced Review (v002)

21-second vertical `1080 × 1920` (30 fps) Studio Motion-Infographics Reel with **local offline Nepali voiceover** + auto-ducked procedural soundtrack & UI SFX.

- **Deliverable:** `outputs/owner-invitation-v002/neptrails-owner-invitation-reel.mp4` (`8,366,031` bytes, `21.000 s`, `H.264 / AAC`, `630/630` frames decoded cleanly).
- **Local Nepali TTS model:** `ampixa/real-nepali-v0.2-kala` (`kala-tts` ONNX, CC-BY-SA-4.0, speaker: `kala`), running 100% offline from git-ignored `agent/tools/models/kala-nepali/`. *(Note: `nayanbastakoti/kokoro-ne` returned `401 Repository Not Found` on Hugging Face and `kokoro`'s `spacy` dependency is blocked by Windows Application Control, so `kala-tts` was installed instead.)*
- **Audio & voiceover check:** Listened directly to both isolated voiceover (`drafts/voice/owner-invitation-ne-v002.wav`) and final mixed soundtrack (`outputs/owner-invitation-v002/soundtrack.wav`). Confirmed natural Kathmandu Nepali pronunciation of brand/UI terms (*NepTrails*, *Owner Dashboard*, *neptrails.com*), zero cue overlap across all 5 scenes, smooth lookahead music ducking during speech, and unclipped ending CTA.
- **Visual check:** Inspected `reel-review-contact-sheet.png` across all 6 timestamps (`1.8 s`, `6.2 s`, `9.6 s`, `11.4 s`, `15.8 s`, `19.0 s`). All 4 immutable character binaries pass SHA-256 verification.
- **Preserved drafts:** `outputs/owner-invitation-v001/` (instrumental version) and `drafts/voice/owner-invitation-ne-v001.wav` remain preserved.
- **Pending before publishing:** Explicit user review/approval of voiceover, visuals, and Dashboard numbers; Nepti master status confirmation.
