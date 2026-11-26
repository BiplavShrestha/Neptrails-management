# Free local video rendering

For the corrected request to animate Nepte and Nepti themselves, use [the character animation pipeline](CHARACTER_RENDERING.md): `render_characters.py`. The instructions below describe the preserved earlier poster montage.

Run from the `Video Development` folder:

```sh
python3 -B agent/render_travel.py --output-dir outputs/travel-15s-v003
```

Use a new output version for each finished render. The pipeline refuses to replace an existing MP4.

## What runs

1. Verify all four original asset hashes.
2. Package `travel-15s-brief.json` and its script, storyboard and caption in a new written review.
3. Generate a 15-second stereo instrumental locally from harmonic sine waves and plucked-note envelopes. There are no downloaded music samples or voice services.
4. Compile `render_travel.swift` and draw 450 frames with native text shaping, image camera movement, transitions and the caption layout.
5. Pipe the frames to FFmpeg's software `libx264` encoder and encode the music as AAC in an MP4.
6. Check the container duration, 1080 × 1920 dimensions, frame rate and audio. Decode all 450 video frames and the audio track, then save four preview frames.
7. Record inputs, source hashes, output hashes, tool versions and the rendered file in `render-manifest.json` and the written review's `production.json`.

The current compositor is intentionally fixed to the four-image, 15-second portrait format. The editable text and sequence are in `travel-15s-render.json`; timing or format changes also require changing the compositor's validation. This is a motion montage of existing pictures, not generative walking or speaking animation.

## Dependencies and cost

- Python 3.9+ runs the orchestration and audio code.
- The Swift compiler and the macOS CoreGraphics/CoreText frameworks draw the frames locally.
- FFmpeg provides free software encoding. This workspace has a project-local binary supplied by `imageio-ffmpeg==0.8.1` under `agent/tools/python/`; no system application was changed.
- No API keys, paid models, external accounts or generation credits are used.

To set up FFmpeg on another machine, use **Python 3.10 or newer** for the installer:

```sh
python3 -m pip install --no-deps --only-binary=:all: --target agent/tools/python imageio-ffmpeg==0.8.1
```

Alternatively, install FFmpeg yourself and put it on PATH, or set `IMAGEIO_FFMPEG_EXE` to its executable. The [imageio-ffmpeg project](https://github.com/imageio/imageio-ffmpeg) documents its bundled binary and executable override. The local binary and compilation caches are excluded by this folder's `.gitignore`; package license files are retained with the local installation.

The initial attempt to use the system's H.264 encoder was unavailable in this environment. The completed pipeline uses FFmpeg software encoding and has no dependency on that system encoder.

## Review and outputs

The MP4, original WAV, preview PNGs, `video-info.json`, decode checksums and render manifest stay together in each version folder. The source pictures remain unchanged in `assets/characters/`. Inspect the previews and watch the final file before any external use. The pipeline does not publish content or access Sales records.
