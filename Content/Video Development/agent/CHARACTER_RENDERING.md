# Free local character video rendering

The current pipeline animates Nepte and Nepti themselves. It uses original reference pixels as 2D puppet parts, with alternating leg rotations, leg lifts, body bounce, a Nepti wave and a smaller Nepte gesture. The fictional mountain-trail background is drawn separately and moves with parallax.

## Run

From `Video Development`, with Python 3.9+ and Pillow:

```sh
python3 -B agent/render_characters.py --output-dir outputs/character-travel-v002
```

Use a new output directory for each finished version. Existing MP4s are protected against overwrite. To inspect poses before rendering:

```sh
python3 -B agent/render_characters.py --output-dir outputs/character-travel-v002 --previews
```

On this workspace, the macOS system Python has no Pillow. The bundled Python used for the completed render is:

```sh
/Users/biplavshrestha_office/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3 -B agent/render_characters.py --output-dir outputs/character-travel-v002
```

## Steps and editable sources

1. Verify all four unchanged originals against `assets/manifest.json`.
2. `prepare_characters.py` builds antialiased cutouts from manually traced masks. Nepte uses the approved master JPEG; Nepti uses the joint-character sample with clear boots. It separates bodies, left legs, right legs and raised arms, saving the source crop, hashes and pivots under `assets/rigs/<version>/`.
3. Package `character-travel-brief.json`, `scripts/03-character-travel-15s.md` and the associated storyboard/caption in a new written review.
4. Synthesize a 15-second stereo instrumental locally from harmonic sine waves. There are no downloaded music samples or voice services.
5. Compile `animate_characters.swift`, animate the puppets and scenery, and draw 450 frames at 1080 × 1920. Edit this source for timing, scene composition, gait and captions. The rig geometry is in `prepare_characters.py`.
6. Pipe raw frames to FFmpeg's `libx264` encoder and encode music as AAC in an MP4.
7. Decode all 450 video frames and the audio track; verify duration, size and frame rate. Save previews, checksums, source hashes and a render manifest.

`render_characters.py` orchestrates these steps. Its `--previews` mode writes six frames covering different gait and wave phases without an MP4. Watch the final file and compare the rendered poses before approving external use.

## Dependencies and cost

- Python 3.9+ and the free Pillow library for masks and cutouts.
- Swift and the macOS graphics/text frameworks included with the OS. The Swift compiler comes with Xcode Command Line Tools.
- FFmpeg for free software encoding. The project-local binary is supplied by `imageio-ffmpeg==0.8.1` under `agent/tools/python/`.
- No API keys, paid models, generation credits or external accounts.

To install project-local packages on another machine using Python 3.10+:

```sh
python3 -m pip install --target agent/tools/python Pillow imageio-ffmpeg==0.8.1
PYTHONPATH=agent/tools/python python3 -B agent/render_characters.py --output-dir outputs/character-travel-v002
```

Alternatively, put an FFmpeg executable on PATH or set `IMAGEIO_FFMPEG_EXE`. The [imageio-ffmpeg project](https://github.com/imageio/imageio-ffmpeg) documents the executable override. Package license files remain with the local installations; binaries and compiler caches are ignored by Git.

An early cutout experiment used the free U²-Net model and ONNX Runtime, downloaded into `agent/tools/`. The completed rig uses the deterministic hand-traced masks in `prepare_characters.py` and has no model dependency or network step. The initial native H.264 encoder was unavailable, so completed exports use FFmpeg software encoding.

## Output and limits

Each output folder contains the MP4, original WAV, decoded preview PNGs, media metadata, decoded-frame checksums and `render-manifest.json`. Original character images are never overwritten. The character animation keeps the supplied views, faces, props and outfits; it does not generate a 3D rig, unseen views, speech or lip-sync. Nepti's reference has sample status, not a separately approved master. The output is a review draft and does not publish or access Sales records.

The old `render_travel.py` and `render_travel.swift` are preserved for the earlier poster slideshow. Running them produces camera movement over posters rather than the character animation requested in the correction.
