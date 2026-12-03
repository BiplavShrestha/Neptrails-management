# Expedition Stories handover

Source [NSS-327](https://neptrails.atlassian.net/browse/NSS-327) and the October 4 content workflow archive. Jira marks the handover Done. The component versions below establish a local baseline for further Daily Trail releases. Reel versions identify the complete edit.

| Component | Baseline | Inputs and output |
| --- | --- | --- |
| GIS intake | 1 | The shared prototype accepts GPX and separates display cleanup from measured statistics. Daily Trail reads a processed WGS84 GeoPackage and records the track layer, feature ID, geometry hash and stats. |
| Participant profiles | 1 | Three supplied 2D personas, presented with their separate 7.11 km recording. |
| Map and terrain | 1 | Georeferenced 2D Sentinel-2 raster and recorded GPS trace. The archive contains a separate 3D terrain implementation. |
| Route progress | 1 | GPS marker and distance scaled to the recorded tracker total. Evidence captures pause and resume frames. |
| Photo and video | 1 | Photos linked through waypoint layer, feature ID and photo slot. Other dates can use EXIF photo journals when route and notes are absent. |
| Motion graphics | 1 | Photo-led opening, satellite inset, participant card and four-stat close. |
| Logo hiker | 1 | Selected logo artwork with a 2D stride on the route marker. |
| Audio | 1 | Local instrumental mix. |
| Rendering | 1 | Python, Pillow, GDAL for satellite reprojection and FFmpeg for vertical H.264/AAC. |
| Verification | 1 | Match source IDs and stats, inspect framing and map transitions, decode both streams and preserve the evidence file. |

## GIS direction

NSS-327 identifies `ntdb_nt` as the intended canonical source, pending assessment. Evaluate a read-only episode export with a trip identifier, time zone, source track and waypoint IDs, waypoint notes, media references and attribution. Compare a sample with the verified file-based baseline before switching inputs. The 7.11 km and 10.43 km recordings remain independently identified.

## First follow-up

Advance photo and video to version 2 by varying the waypoint reveal. Reserve map zooms for the stops where location helps the story and use the persistent inset through faster photo beats. Use named places and trail observations only where the waypoint evidence supports them. Compare runtime, readability and pause/resume continuity against v009, and record the outcome in the new release evidence.
