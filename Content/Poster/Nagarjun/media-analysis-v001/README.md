# Nagarjun field videos and GPS waypoints

Three route videos have camera coordinates embedded by the phone. The Tergar footage shows the monastery exterior. The Batase clip shows a hazy morning ridge near the summit waypoint. The file named “Whitegumba Viewspot” shows a hillside panorama from about **728 m** away from the mapped viewpoint. That difference matters when pairing the footage with a map pin or caption.

[Camera and waypoint layer for QGIS](video-captures-and-waypoints.geojson) · [Twelve timecoded review frames](media-contact-sheet.jpg) · [Source GeoPackage](../Trip_week2.gpkg)

## Original camera files

Positions in the table use latitude, longitude in degrees, WGS 84. The GeoJSON uses **[longitude, latitude]**. Altitude and horizontal accuracy come from phone metadata. Coordinates in the MOV files have four decimal places. Keep that precision when reporting an original location.

| ID and original | Capture time, Nepal time | Camera latitude, longitude | Phone altitude / horizontal accuracy | Distance to same-name survey waypoint | Nearest recorded line |
| --- | --- | --- | --- | --- | --- |
| NG-M01 · [TergarOselLing.mov](../TergarOselLing.mov) | Nov 27, 2026 · 11:37:14 | 27.7177, 85.2770 | 1,507.97 m / 14.0 m | 66.7 m to NG-W02 | 87.7 m to track feature 4 |
| NG-M02 · [BataseDada.MOV](../BataseDada.MOV) | Nov 18, 2026 · 07:36:02 | 27.7287, 85.2553 | 1,594.25 m / 4.4 m | 102.6 m to NG-W04 | 10.5 m to track feature 5 |
| NG-M03 · [Whitegumba Viewspot.mov](<../Whitegumba Viewspot.mov>) | Nov 27, 2026 · 15:49:36 | 27.7241, 85.2663 | 1,540.37 m / 4.7 m | 727.8 m to NG-W05 | 50.9 m to track feature 5 |

## Editing selections

| Media ID | Source length and framing | Selection for future posts |
| --- | --- | --- |
| NG-M01 | 4.42 s · portrait · HEVC HDR with audio | Use 0.6–3.9 s as the main Tergar shot. The pan brings the columns and roofline into the center. For a still, start at 2.3 s. Give the original portrait the full frame or a tall window. |
| NG-M02 | 14.21 s · landscape · H.264 SDR with audio | Use 0.4–6.0 s. The low sun, tree silhouettes and foreground rooftops establish the ridge. A still at 3.8 s preserves that context. The late zoom fills the frame with haze. Keep a landscape window in a vertical layout. Caption as a morning view near Batase, recorded Nov 18. |
| NG-M03 | 3.36 s · portrait · HEVC HDR without an audio stream | Use 0.2–2.8 s as “Nagarjun hillside view.” The pan moves past a wooded hill above the valley. A still at 1.85 s shows the slope and skyline. Keep titles in the open sky. The footage alone does not identify the White Monastery. |

The two portrait MOVs store 1920 × 1080 frames with a −90° display rotation and HLG transfer characteristics. Apply the rotation and check HDR-to-SDR tone mapping for a standard Reel export. The Batase video is already 1920 × 1080 landscape in BT.709.

## Changes to consider for the December 4 v002 edit

- **Tergar, 4.33–8.90 s.** Enlarge NG-M01 to show the façade across the portrait frame. The 2017 archive inset can be removed when the shot is about the recent hike.
- **Ichangu, 8.90–12.70 s.** These three MOVs contain no confirmed temple or tower shot. The latest poster’s route list omits the two sights. If the new cut follows that poster, use its White Gumba chapter here and select imagery independently verified for that subject.
- **Batase, 12.70–15.57 s.** NG-M02 is already suitable. Keep the summit elevation of 1,611 m as a waypoint figure. The phone recorded 1,594 m at the camera.
- **White Gumba, 15.57–20.17 s.** Replace the current inset caption “At the viewpoint.” NG-M03 works as an area panorama. A building-specific caption needs a verified building image. Separate the camera pin from the waypoint pin.
- **Route map, 20.17–24.40 s.** Review the [latest local poster](../NagarjunHikePoster-GIS-v005.png) alongside the [v002 production source](<../../../Video Development/Infographics/agent/render_nagarjun_dec04_v002.py>). Poster v005 places Tergar before White Gumba, then Batase and Monkey Trail before returning to the office. The poster distinguishes the approximately 11 km full hike from the three supplied GPS segments. The old narration and on-screen sequence would both need a matching edit.

## GIS provenance and timestamp checks

The GeoJSON includes three `video_capture` features and six `survey_waypoint` features. Use the `role` field in QGIS to style or filter them. Each camera record retains its original ISO 6709 string, device capture time, container timestamp, phone altitude, nearest-line distance and file SHA-256. Keep `elevation_m` with its feature when labeling points. The camera’s position gives no sightline or bearing to a distant building.

The source `waypoints_nagarjun__waypoints` layer contains Sitapaila Chowk, Tergar Osel Ling, NepTrails, Batase Dada, White Gumba View Spot and Monkey Trail. This video collection has no footage assigned to Sitapaila Chowk, the NepTrails office or Monkey Trail. Their waypoint geometries remain available for mapping. Camera positions for them and for the Ichangu temple and tower are unknown in these MOVs.

Poster v005 shifts the Sitapaila Chowk marker to the lower Ring Road landmark at 27.707712283 N, 85.2826885979 E, about 296 m south of the GeoPackage’s NG-W01 marker. The layer in this bundle retains the original NG-W01 geometry. The [poster source](../NagarjunHikePoster-GIS-v005.svg) documents its replacement.

The `ntline` layer has four rows. Feature 1 has empty geometry. Features 2, 4 and 5 contain 226, 265 and 82 vertices. Their summed horizontal lengths are approximately 2.48 km, 4.12 km and 1.50 km, about 8.10 km overall. The GeoPackage stores WGS 84 features. Projected labels in the poster refer to its map layout.

Read `com.apple.quicktime.creationdate` with its +05:45 offset for the camera timestamp. All three container creation times are on Dec 1. The waypoint dates fall in May–June, and the line records carry September recording metadata. These time fields describe different captures, so matching the videos to the older track by timestamp would be misleading.

## Verification

FFprobe exposed the original Apple QuickTime ISO 6709, horizontal accuracy and capture time tags in all three MOVs. FFmpeg decoded all three video streams and supplied four visually inspected samples per file. The GeoPackage was read in SQLite immutable, read-only mode. Named-point distances use the WGS 84 coordinates and a spherical great-circle calculation. Nearest-line distances use local horizontal projection to each segment, rounded in metres. QGIS’s bundled OGR opened the resulting GeoJSON as a WGS 84 point layer and returned nine features.

Source GeoPackage SHA-256 `54f543c2b6a5c28eff947e914a626320cde7f17b564c192475529a926b2e76dc`.
