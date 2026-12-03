# NepTrails Video Development

Create videos and supporting marketing drafts featuring Nepte and Nepti. Everything for this work lives in this folder.

The Content agent owns this project and reports to the [Director](../../Director/README.md).
The separate [Marketing project](../../Marketing/README.md) is planned for later;
direct video and content requests can continue here.

The latest deliverable is the [15-second character travel animation](outputs/character-travel-v001/neptrails-character-travel-15s.mp4). Nepte and Nepti are extracted from the supplied references and animated with separate legs and arms: they walk, pause for a wave, then continue along an illustrated mountain trail. It is a simple 2D puppet animation with Nepali captions and original synthesized music, made locally with free tools. See [the character script](scripts/03-character-travel-15s.md) and [rendering instructions](agent/CHARACTER_RENDERING.md).

The earlier [poster montage](outputs/travel-15s-v002/neptrails-travel-15s.mp4) is preserved as a previous draft. The user clarified that the characters themselves should move; the character animation implements that correction.

The earlier [30-second introduction script](scripts/01-meet-nepte-and-nepti.md) and [storyboard](drafts/01-storyboard.md) remain available as a separate draft concept.

## Folder guide

- [Daily Trail Video Development](<Daily Trail Video Development/README.md>) turns recorded hikes and real trip photos into review-ready vertical reels.
- [Infographics](Infographics/README.md) contains the motion-infographics studio.

```text
Video Development/
├── README.md
├── AGENTS.md                 # Scope and instructions for future work here
├── references/               # Internship handover and visual guidelines
├── assets/
│   ├── characters/           # Four unchanged original character images
│   ├── rigs/                 # Derived transparent bodies, limbs and pivot data
│   ├── manifest.json         # Original hashes, source and approval levels
│   └── README.md             # Which image to use for each character
├── agent/                    # Drafting, review helper and free local renderer
├── scripts/                  # Editable video scripts
├── drafts/                   # Storyboards, captions and versioned reviews
└── outputs/                  # Versioned MP4 exports, music and render evidence
```

## What is ready

- All four character images from the Internship marketing handover, with their original filenames and bytes.
- A video script, a five-shot storyboard and three Facebook caption drafts: Nepte, Nepti and both together.
- A Content production workflow in [agent/workflow.md](agent/workflow.md).
- A small Python helper that verifies references, checks the brief and saves a new review bundle without overwriting previous versions.
- A working local character-animation pipeline: Pillow cutouts, articulated Swift/CoreGraphics puppets and FFmpeg software encoding.
- A 1080 × 1920 MP4 lasting 15 seconds, with 450 decoded frames at 30 fps and an audio track.

The assistant or a person writes creative content. `prepare_review.py` packages the written drafts. `prepare_characters.py` extracts and separates the reference pixels; `render_characters.py` animates the puppet limbs and exports an MP4. The characters retain their original faces and outfits. The movement is 2D cutout animation, with no newly generated 3D views or lip-sync. No permanent background agent is running.

## Run the video pipeline

The local tools are already available for this workspace. Use Python with Pillow installed. From this folder, create another preserved version with:

```sh
python3 -B agent/render_characters.py --output-dir outputs/character-travel-v002
```

See [agent/CHARACTER_RENDERING.md](agent/CHARACTER_RENDERING.md) for the free dependencies, editable sources and output checks. The script refuses to overwrite a completed video.

## Use the local helper

Requires Python 3.9 or later; no packages or credentials need to be installed. Run these commands from this `Video Development` folder:

```sh
python3 agent/prepare_review.py --check-assets
python3 agent/prepare_review.py agent/example-brief.json
```

Each preparation creates `drafts/reviews/<campaign-id>_v001/`, then `v002`, and so on. It snapshots the brief and written drafts, records reference hashes and capabilities, and writes `qa.md`, `review.json` and `audit.jsonl`. Earlier reviews remain unchanged. All input paths in a brief are relative to this folder.

For a different video, copy and edit the example brief and create new script, storyboard and caption files. Ask the assistant to follow `agent/workflow.md` with that brief, or write the drafts yourself, then run the helper. Keep earlier versions whenever revising creative work.

```sh
python3 -B -m unittest discover -s agent/tests -v
```

## Reference and review rules

The JPEG is the approved **Nepte series master v1**. The three PNGs are supporting samples. Nepti's sample is usable for drafting but has no independently confirmed master designation. See [the asset guide](assets/README.md).

New character artwork must use the actual approved image inputs and receive a visual comparison with the master. A text description alone is insufficient. Original posters contain embedded text, logos and backgrounds; they are not transparent sprites, animation rigs or editable character models.

The local character renderer uses actual pixels from the approved Nepte master and the supplied joint reference for Nepti, recording the source hashes and rig data. The landscape is fictional. Narration is not configured. Review text, visuals and usage rights before any later publication. Renders belong in `outputs/` with source references and review notes. Publishing, account access, outreach and live Sales integration remain outside this local workflow.

Video production follows the user's November 14, 2026 scope: work inside this
folder, preserve the main application folder, and use the supplied Internship
character assets. The November 15, 2026 agent setup assigns this project to
Content under the outer Director. Shared coordination lives outside this folder;
video drafts and reviews continue using the existing versioned workflow.
