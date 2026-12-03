# Trail map and stay booking · v001

**Ready for user review.** The Studio Motion-Infographics pipeline rendered a 33.4-second vertical MP4 at 1080 × 1920 and 30 fps.

- [Reel MP4](neptrails-trail-map-stay-booking-reel.mp4)
- [All-scenes review contact sheet](all-scenes-contact-sheet.png)
- [Stay page frame](preview-7.png) · [Dates and booking options frame](preview-8.png) · [End card frame](preview-9.png)
- [Editable storyboard](../../agent/storyboards/trail-map-stay-booking-v001.json) · [Script, narrated copy and source notes](../../scripts/11-trail-map-stay-booking-reel.md)
- [Render manifest](render-manifest.json) · [Media metadata](video-info.json)

The video goes from the trail start to example hotel, campsite and camp-stay pins, then walks through Explore, Trails, Stays, the map pin and the stay page. The booking guidance asks travelers to check the options offered on the listing. The route and pins are labeled examples, and both mascot scenes are illustrative.

The Director verified the live controls and one property booking example on December 2, 2026. The hotel listing shows booking options and date and guest inputs. The categories of hotel, campsite and camp stay came from the user's brief. [Homepage](https://www.neptrails.com/) · [Explore Trails](https://www.neptrails.com/explore?category=trail) · [Verified booking example](https://www.neptrails.com/listing/d914c699-2a9d-5106-a17e-a2cda761248f?guests=2).

## Render and review evidence

- The pipeline verified the four preserved original character references before and after encoding. It decoded all 1,002 video frames and the complete AAC audio track. The export is H.264 and AAC, with one video and one stereo audio track. Visual inspection covered nine final decoded frames, including all map highlights, the booking cards and the end card.
- The illustrated trail and stay artwork and mascot cutouts reuse the established Nepte master and Nepti sample references. The official logos were placed by the existing renderer. The fictional route diagram was drawn locally. [Map source](../../assets/ui/trail-map-stay-booking-v001/draw-example-map.py) · [Reference manifest](../../../assets/manifest.json).
- The audio is local procedural music and sound effects, with Nepali on-screen text. The narration script is saved with the storyboard. Indic-Mio's local runtime and model were absent on this Mac.
- This render used the existing Python/Pillow environment and the free FFmpeg 7.1 binary from imageio-ffmpeg 0.6.0. A temporary command wrapper omitted FFmpeg's unavailable optional drawtext flag while preserving HarfBuzz shaping. The final Nepali text was visually checked. The shared renderer and the original assets stayed untouched.
