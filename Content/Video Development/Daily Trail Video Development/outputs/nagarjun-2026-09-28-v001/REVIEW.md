# Nagarjun pilot review

**Ready for review** · 28 September 2026 · 29 seconds

The reel opens on the stone steps, animates the recorded route, then follows
four photographs from the Redmi recording in waypoint timestamp order. They
show the city at first light, the stone steps, the forest path, and a temple.
These photo stops cover part of the recording. The map and end-card figures
cover the full recording.

| Reel figure | Source |
| --- | --- |
| 10.43 km recorded distance | Geo Tracker length of 10,433.77 m. Independent horizontal sum over 966 track points gives 10,439.56 m. |
| 4 h 43 min elapsed | Geo Tracker duration of 16,968.671 seconds, rounded to minutes. |
| 1,527 m highest GPS elevation | The maximum recorded GPS altitude of 1,527.2 m. |
| 5:00 AM Nepal time | Local rendering of tracker creation time 05:00:44 GMT+05:45. |

The route is feature 1 of the September 28 Redmi raw track layer in
`Geopackage/NSS256.gpkg`. The second Nord track feature contains the same
geometry. This review uses that geometry once. The stats exclude cumulative
climb because summing the raw altitude changes is sensitive to GPS noise.

The four chosen waypoints link directly to their photo files and exactly
coincide with sampled track points. See [source evidence](evidence.json) for
the layer IDs, picture paths, timestamps, and raw numbers.

The photographed scenes, route and end card were checked on the visual
preview. The render decoded successfully with video and audio. FFprobe
confirmed H.264/AAC, 1080 × 1920, 30 fps, 870 frames, and 29 seconds.
