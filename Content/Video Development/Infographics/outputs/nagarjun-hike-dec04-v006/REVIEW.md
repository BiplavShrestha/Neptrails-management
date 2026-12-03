# December 4 Nagarjun hike · Destination transitions

The satellite camera eases into the next stop as the gold line finishes its recorded section. It holds the centered waypoint for 14–17 frames (0.47–0.57 seconds). A five-frame dissolve and a shared place label carry the viewer from the satellite image into the next full-screen picture.

| Map landing | First picture after the map |
| --- | --- |
| NepTrails office | The 10 a.m. Sitapaila meetup invitation over a Nagarjun sunrise photograph. The Kathmandu Valley aerial follows. |
| Tergar Osel Ling | Original footage of the monastery façade. |
| White Gumba View Spot | The credited 2013 Seto Gumba photograph, followed by the separately labeled Nagarjun hillside footage. |
| Batase Dada | The November 18 footage from near the ridge. |
| Monkey Trail Junction | A return-route caption over a woodland image identified as Nagarjun trail scenery. |
| NepTrails office | The December 4 free-hike invitation and ten-person limit. |

The camera centers the destination marker independently of the final measured GPS vertex. Any gap between the recording and the waypoint remains visible. The route metadata lists the source vertex ranges and measured endpoint distances. [Arrival measurements](arrival-checks.json)

## Verification

FFmpeg decoded the complete 49.37-second portrait MP4 and stereo audio. FFprobe counted 1,481 H.264 video frames at 1080 × 1920, 30 fps. Three decoded frames per transition were reviewed: the settled destination, the dissolve and the following picture. The v005 and v006 soundtracks produced the same SHA-256 when decoded to PCM: `be518d70a7e14f2f3edb766f26f516ff9ab3ee9bf58c1ab60a9f067798e3e7ea`.

MP4 SHA-256 `2306942f467f0cdaf12703022f0d9ba0938f2e49d0a2b01a170bb4642e357859`

[Six cut sequences](map-to-location-cuts.jpg) · [Source and reuse credits](MEDIA-CREDITS.md) · [Video metadata](video-info.json) · [Editable renderer](../../agent/render_nagarjun_dec04_v006.py)
