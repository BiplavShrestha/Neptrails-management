# NepTrails production reference

## Find the existing project

Use the current workspace's `shorts-studio` app if it contains `shorts/neptrails-offline-map/2d/story.py`. On the original workstation, the app root is `/Users/biplavshrestha_office/Documents/test video/shorts-studio/shorts-studio`. Relative paths and examples below start there. Read the applicable `AGENTS.md` before editing.

| Asset or source | Location |
|---|---|
| 30-second offline-map script and timing | `shorts/neptrails-offline-map/2d/SCRIPT.md` and `story.py` in the same folder |
| Staging, phone screens and rendered export | `shorts/neptrails-offline-map/2d/offline_stage.py` and `render_offline.py` |
| Shared Nepte and Nepti artwork | `shorts/neptrails-mascots/vector.py` |
| Official logo used in the short | `shorts/neptrails-poon-hill/assets/neptrails_logo.png` |
| Handset, props and character cel rasterization | `shorts/neptrails-poon-hill/2d/stage2d.py` |
| Blender relief and compositing | `shorts/neptrails-offline-map/2d/terrain/blender_map.py`, `geometry.py`, and `insert.py` |
| Approved 2D baseline | `out/neptrails-offline-map/2d/NepTrails Offline Map - 30s 2D.mp4` |
| Blender terrain version | `out/neptrails-offline-map/2d/NepTrails Offline Map - 3D Terrain Cut.mp4` |

The user preferred the original flat 2D cut over the painted-background experiment titled `The Last Bar`. Use the approved 2D baseline for similar revisions unless the brief selects another cut. Earlier 60-second Poon Hill examples live in `shorts/neptrails-poon-hill/`. The phone controls and specific junction in the offline-map example are illustrative. The Blender relief is an editorial insert.

## Edit a shot or build a new short

Blend the product action into the story rather than spending the short on introductory copy. A useful shot progression is the trail problem, a quick flashback to the download, a readable saved confirmation, the saved map at the fork, the route clue, then the hikers following it. Use the user's platform and language brief. The reference export has English dialogue, burned-in captions, and portrait framing at 1080 × 1920 and 30 fps.

The offline-map reference uses 12 shots of 75 frames each. The 3D insert starts about 19 seconds in and uses 101 numbered Blender frames over the tail of the phone shot and the overhead shot. Shot IDs 7 and 8 are zero-based in the renderer. When adapting either shot length or timing, update the insert timing, caption ranges, and the Blender frame range together. Use the shared route and spur in `terrain/geometry.py` when aligning the 2D map and 3D relief. Inspect the blend in both directions and keep one steps callout on screen through the return to 2D.

## Render the offline-map reference

Resolve tools on the current host. The reference uses the app's `.venv/bin/python` with PyAV, Pillow, NumPy, SciPy, and faster-whisper. The renderer also uses the bundled macOS ARM FFmpeg under `node_modules/@remotion/compositor-darwin-arm64/`. Pass a working `resvg` or `rsvg-convert` executable as `--renderer`. For the terrain variant, use Blender with Workbench rendering and a working graphics device. On the original Mac the Blender executable is `/Applications/Blender.app/Contents/MacOS/Blender`. Prior temporary executables and Whisper model directories may have expired, so resolve these again instead of assuming a historical path.

Use a new working directory for each independent render. For a visual-only change, reuse the matching `mix.wav`, `captions.json`, and `activity.json` if available. For a change to the script or voice, record and align fresh audio. The local macOS voices are Samantha for narration, Daniel for Nepte, and Karen for Nepti in the reference. `--model` takes a local faster-whisper model directory, such as a cached `base.en` model with its `model.bin` and tokenizer files. If the original intermediates are gone and identical audio is part of the brief, use the approved MP4's audio track for the final mux and recover the captions and timings from that audio and the script.

Set `work`, `output`, `svg_renderer`, and, when used, `whisper_model` and `blender` to resolved paths before running the relevant commands. Use a fresh output directory for drafts so the renderer's fixed export names cannot overwrite the approved master.

```sh
short=shorts/neptrails-offline-map/2d

# Run this pair when creating fresh dialogue and timing data.
.venv/bin/python "$short/offline_voice.py" "$work" --record
.venv/bin/python "$short/offline_voice.py" "$work" --model "$whisper_model"

# Render the 2D cut.
.venv/bin/python "$short/render_offline.py" \
  --work "$work" --output "$output" --renderer "$svg_renderer"

# Render the terrain plates, then render and mux the hybrid variant.
"$blender" -b -t 6 --python-exit-code 1 \
  --python "$short/terrain/blender_map.py" -- "$work/relief"
.venv/bin/python "$short/render_offline.py" \
  --work "$work" --output "$output" --renderer "$svg_renderer" \
  --terrain-frames "$work/relief"
```

Inspect relief frames at the start, mid-tilt, and return to overhead. Blender creates `relief-0001.png` through `relief-0101.png` and `stairs.json` for the tracked label. Confirm the phone-to-map transition, the route tracing the correct fork, the readability of the stone steps callout, and the cut back to the walking characters.

## Review the actual export

Use the skill's `scripts/check_short.py` with the app's Python. It decodes the exported streams and can sample evenly across a chosen frame range into a contact sheet. For a map-only revision using the original encode settings, `--compare` with `--changed 525 675` checks encoded video continuity outside the two map shots and checks that the encoded audio is identical. Bounds are zero-based and the end is exclusive. Skip the packet comparison for intentionally re-encoded masters. Review those visually and use decoded audio if you need an equivalence check.

```sh
.venv/bin/python "$skill_dir/scripts/check_short.py" "$export" \
  --seconds 30 --compare "$approved_2d" --changed 525 675 \
  --sheet "$work/map-review.jpg" --sample 568 695
```

Delivery is the requested MP4, with the reviewed version identified by name. Link a script or representative still sheet when it helps the user review the work. Mention when phone screens or route geometry are illustrated.
