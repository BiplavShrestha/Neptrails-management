# Nagarjun media and GIS reference

Reviewed December 2, 2026. Use this inventory when selecting material for Nagarjun posts, infographics and the December 4 reel revision.

## Source folders

- The supplied `GIS Data\Shares\Bibhushan-Ujjwal` opens in Google Drive for desktop. It contains the September Nagarjun handover and two November GIS pipeline handoffs. A recursive listing found no loose photo or video files. The attachment ZIP listed only a styles database.
- The neighboring `GIS Data\Shares\Ujjwal-Bibhushan\Photos Nagarjun Trails` contains the Nagarjun image collection, including an Ichangu Creek Trail subfolder and previously resized or designed assets. There were no video files in that adjacent share.
- Three original MOVs and the trip survey are in this folder. [Trip_week2.gpkg](Trip_week2.gpkg)

## Photo selections

The 50-image inventory includes contact sheets and selects by subject. NP-001 and NP-008 are wide sunrise views for an opening shot, and portrait NP-009 is a shaded forest path. The Ichangu Creek Trail group is useful for a separate route feature. None of the 50 images has embedded EXIF GPS. Their 2023–2024 capture sessions predate the 2026 track, so camera locations remain unresolved. [Photo analysis and contact sheets](photo-analysis/README.md)

## Using the route and footage together

Use the route sequence in [Nagarjun GIS poster v005](NagarjunHikePoster-GIS-v005.png) for the next edit. It starts at Sitapaila Chowk, walks to NepTrails, then visits Tergar Osel Ling, the White Gumba View Spot, Batase Dada and Monkey Trail before returning to NepTrails. This puts the White Gumba View Spot before Batase Dada. The marker in the source GeoPackage for Sitapaila Chowk differs from the Ring Road marker on the poster.

The GeoPackage contains three populated line features, one empty line feature and six waypoints in WGS 84. GeoJSON writes coordinates as longitude, latitude. The timestamps on the waypoint features refer to the survey, while embedded camera locations refer to media capture. The line layer has session names without per-vertex capture times. Use the geometry for a proximity check, with the date and source on every location.

The three local videos contain embedded GPS. `Whitegumba Viewspot.mov` shows a valley and ridge, and its GPS places the camera about 728 m from the survey waypoint with that name. Label it as a Nagarjun hillside view if used. Verify any photograph of the monastery separately before labeling it. Use the route map to show the survey viewpoint.

[Video analysis and editing selections](media-analysis-v001/README.md) · [Video capture points and trip waypoints](media-analysis-v001/video-captures-and-waypoints.geojson)
