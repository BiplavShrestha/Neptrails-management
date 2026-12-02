# NepTrails Owner Invitation Reel — Visual Review (v001)

20-second vertical `1080 × 1920` (30 fps) Studio Motion-Infographics Reel rendered locally and visually verified for user review.

- **Deliverable:** `outputs/owner-invitation-v001/neptrails-owner-invitation-reel.mp4` (`8,280,450` bytes, `H.264 / AAC`, `600/600` frames decoded cleanly).
- **Visual continuity:** All 3 custom 9:16 3D scene keyframes (`scene-01-lodge-welcome.jpg`, `scene-02-owner-workspace.jpg`, `scene-04-evening-hospitality.jpg`) were generated from `nepte-master-v1` and `nepte-nepti-sample` with zero human hikers and zero AI-baked text. Official transparent logos (`assets/brand/`) and the user-supplied Owner Dashboard screenshot (`assets/ui/owner-dashboard-v001.jpg`) are composited natively at 1080p.
- **Decoded frames inspected:** `preview-1.png` (`1.8 s`), `preview-2.png` (`6.2 s`), `preview-3.png` (`9.6 s`), `preview-4.png` (`11.4 s`), `preview-5.png` (`15.8 s`), `preview-6.png` (`19.0 s`), and `reel-review-contact-sheet.png`.
- **Checks passed:**
  - Zero text/mascot overlap (Nepte cameo cleared above Scene 3 callout card; Scene 1 bottom caption placed below mascot boots; Scene 2 cards spaced cleanly above hats).
  - Accurate Nepali Devanagari shaping (FFmpeg HarfBuzz + `Nirmala.ttc`) and English typography.
  - Sequential golden spotlight alignment verified over `Active Listings` + `Upcoming bookings`, `Total Revenue` + `Total Bookings`, and `Happening This Week` / `Happening Today`.
  - All 4 immutable character binaries verified unchanged via `assets/manifest.json`.
- **Voiceover readiness:** Bilingual Nepali & English voiceover cues are stored in `agent/storyboards/owner-invitation-v001.json`, and `agent/reel_studio.py --voice <wav>` supports automatic music ducking for Phase 2 local TTS.
- **Pending before publishing:** Explicit user approval of final video/copy/dashboard figures, Nepti master status confirmation, and optional Phase 2 Nepali/English voiceover.
