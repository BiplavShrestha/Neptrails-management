# Daily Trail Video Development

Turn a day's processed GPS track and real trail photos into a vertical **Today on the Trail** reel. Each episode follows the recorded route in order. The map zooms into each selected waypoint, transitions to a full-screen photo scene, then zooms back out and continues from the same track point. Hike statistics close the reel. The September 28, 2026 Nagarjun v3 brief uses waypoint-linked photos from Redmi and Nord.

## Make an episode

### Design and review

Use the [Photo Development theme references](<../../Photo Development/themes/REFERENCE_NOTES.md>) to choose a visual direction before editing. Misty Minimalist works for quiet hikes with a strong atmospheric photo. Cinematic Full Bleed works when one subject can hold a vertical crop. Topo Map Diorama provides a reference for route emphasis and color hierarchy. Use the recorded geometry for factual route graphics.

Keep one episode brief with the story hook, selected theme references, exact overlay copy, and source IDs. Give each beat a purpose and vary its timing. Check framing and text at phone size, then review the exported reel with sound and check the GPS claims against its evidence file. Keep each revision in its own output folder with the MP4, preview and source evidence.

1. Run the existing GPX and photo processing workflow. Keep its GeoPackage and relative photo paths together in the export folder.
2. Copy `nagarjun-sept28.json` and set the date, place, track layer and feature ID, waypoint layer, and stop IDs. The renderer visits those stops in recorded route order. Use one recording. Review photos and match each caption to its selected waypoint's `PHOTO0` file.
3. With Python 3.10+, Pillow, and FFmpeg on PATH, run from this folder. Use `--font` to supply a TrueType font if Bahnschrift is unavailable.

```powershell
python -B render_daily.py nagarjun-sept28.json --source 'C:/Users/bibhu/Downloads/ntdds_nagarjun_qgis/ntdds_nagarjun_qgis' --output outputs/nagarjun-2026-09-28-v003
```

Each output folder is a new version. The renderer writes a 1080 × 1920 H.264/AAC MP4, scene preview, and JSON with source IDs, photo paths, waypoint proximity, pause and resume frame numbers, and statistics. It decodes the completed video and audio before promoting the MP4 to its final filename. The renderer uses the shared NepTrails logo and local instrumental audio generator from Infographics.

## How the statistics work

- **Recorded distance** uses the Geo Tracker distance when present. The pipeline also calculates horizontal distance from WGS84 coordinates within each segment as a cross-check or fallback.
- **Elapsed recording time** comes from the tracker duration and includes any stops within that period.
- **Highest GPS elevation** is the maximum recorded altitude sample. The GPS elevation is approximate.
- **Recording start** comes from the tracker creation timestamp and is converted to Nepal time.
- Photo stops use the photo explicitly attached to each processed waypoint. The route inset locates the waypoint on the nearest sampled track point. The evidence file records the distance between them.

The pipeline takes the processed GeoPackage as input. The source GPX is handled upstream. Current input support covers WGS84 tracks with XYZ or XY line geometry, point waypoints, and optional Geo Tracker metadata. Use the full preview and evidence to review nearby stops, duplicated recordings, and photo order before sharing.

## When the day has photos only

Use `render_photo_journal.py` when the export includes dated photos with GPS
in their EXIF data. Add an entry to `photo-journals.json` containing a title,
an opening index in capture order, and the selected source paths with
captions. The map highlights each independent photo location. The renderer
orders the stops by capture time and checks their date and coordinates.

```powershell
python -B render_photo_journal.py 2026-10-01 --source 'C:/Users/bibhu/Downloads/ntdds_nagarjun_qgis/ntdds_nagarjun_qgis' --output outputs/photo-journal-2026-10-01-v002
```

Each photo journal writes the review reel, preview, and evidence with capture
timestamps and coordinates for its selected photos.
