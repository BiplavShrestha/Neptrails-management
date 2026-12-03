# Trekking Made Easier with NepTrails

[60-second MP4](outputs/NepTrails%20-%20Trekking%20Made%20Easier%20-%2060s%202D.mp4) · [Decoded contact sheet](outputs/decoded-contact-sheet.jpg) · [Script and product sources](SCRIPT.md) · [English audio](audio/REVIEW.md)

The 12-shot cut follows Nepte and Nepti from comparing trail distance, difficulty and elevation to reading the route and reopening a saved trail map without signal. Then they compare a hotel, campsite and camp stay against the route. They pick the campsite, check dates and guest count, and review the booking or contact options available on the listing.

The artwork uses the original flat 2D Nepte and Nepti character vectors, reference backgrounds and the official NepTrails logo from the Shorts Studio project. The phones show illustrated website screens and the location pins and route are fictional. The English voices use local speech synthesis. Twelve captions use Whisper timing and the script wording. [Production reference](../references/production.md) · [Audio handoff](audio/REVIEW.md)

## Export checks

- The skill’s `scripts/check_short.py` decoded 1,800 timestamped frames at 30 fps and 1080 × 1920. The video and audio each run 60 seconds.
- A second PyAV check confirmed H.264 video and AAC audio at 48 kHz in stereo. FFmpeg decoded both tracks through the end with no errors.
- Reviewed the 12 decoded captioned frames for legibility, stable start and finish points, the saved map state, continuity from the campsite pin to its listing, and the NepTrails.com end card.
- MP4 SHA-256 `c0817d5a42a159fcc397785ed67404f9202d41fa0fe31a113349030d88f8e104`.

## Rebuild a new version

Copy `source/`, `audio/`, `SCRIPT.md` and `narration-plan.json` into a fresh sibling version folder. Run the commands from that new version folder. The source uses the original Shorts Studio Python environment, character art and bundled FFmpeg. [resvg-js release](https://www.npmjs.com/package/%40resvg/resvg-js/v/2.6.2)

```sh
studio='/Users/biplavshrestha_office/Documents/test video/shorts-studio/shorts-studio'
deps="$(mktemp -d /tmp/neptrails-2d.XXXXXX)"
npm install --prefix "$deps" --cache "$deps/npm-cache" --ignore-scripts --no-audit --no-fund @resvg/resvg-js@2.6.2
"$studio/.venv/bin/python" -B source/render.py --work "$deps/render" --deps "$deps"
"$studio/.venv/bin/python" -B ../scripts/check_short.py \
  'outputs/NepTrails - Trekking Made Easier - 60s 2D.mp4' --seconds 60
"$studio/.venv/bin/python" -B source/review_export.py \
  'outputs/NepTrails - Trekking Made Easier - 60s 2D.mp4' \
  audio/captions.json outputs/decoded-contact-sheet.jpg
```
