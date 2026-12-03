# Nagarjun Drive photo inventory

Reviewed December 2, 2026. The source is `GIS Data\Shares\Ujjwal-Bibhushan\Photos Nagarjun Trails`. The [machine-readable inventory](photo-inventory.json) gives the full source folder, a relative path, dimensions, EXIF fields and SHA-256 for each of 50 images. Use the file path and ID to retrieve the corresponding original.

## Photographs to use

| Subject | Photo IDs | Recommended placement |
| --- | --- | --- |
| Morning valley and hillside | NP-001, NP-003, NP-007, NP-008 | Use NP-001 or NP-008 on the opening card of the revised reel. NP-008 also appears on the older Nagarjun Trail cover. Label the area broadly. |
| Forest paths | NP-009, NP-010, NP-011 | Use portrait NP-009 for a vertical scene. NP-010 has a sunlit forest floor and NP-011 has a path overlooking the valley. These work for general trail scenery. |
| Terraces, flowers and houses | NP-004–NP-006, NP-012, NP-013 | Use as details in a carousel or intercut between verified route stops. |
| Ichangu Creek Trail photo series | NP-016–NP-028 | Use NP-025 or NP-027 for fields and a painted trail marker. Use NP-028 for the path by the fields, or NP-017 and NP-022 for wide floral views. Use the Ichangu Creek Trail area label. The temple, view tower and Monkey Trail each need imagery that verifies the specific location. |
| Stupa and prayer flags | NP-014 | Hold the location-specific caption until the stupa is identified. Its visual appearance and folder position are insufficient to assign a route waypoint. |

The inventory contains 26 source candidates, two named copies, 21 resized-folder items and one social-artwork file. Some exports contain text or are screenshots. The two copies of `DSC06048 copy.jpg` (NP-015 and NP-024) are byte-identical. NP-016 shows the same composition and has the same camera timestamp; prefer NP-016 for the original-filename selection. The second set of contact sheets makes alternate crops easy to spot.

## Photo coordinates

None of the 50 files has an EXIF GPS block. Twenty-eight have camera capture dates from November 2023 or May 2024, with the camera offset stored as `+05:30`. The 2026 GeoPackage does not supply a timestamp-matched track for either photo session. Camera coordinates remain empty in the inventory. Folder names such as “Ichangu Creek Trail” support a broad editorial label. A map pin needs a matching original track, a geotagged original or another verifiable location source. The three MOV GPS records and survey waypoints are in the [video GIS layer](../media-analysis-v001/video-captures-and-waypoints.geojson).

## Contact sheets

- [NP-001–012](contact-sheet-01.jpg) · [NP-013–024](contact-sheet-02.jpg) · [NP-025–036](contact-sheet-03.jpg)
- [NP-037–048](contact-sheet-04.jpg) · [NP-049–050](contact-sheet-05.jpg)

All 50 files opened and were reviewed in the contact sheets. The [inventory script](inventory_photos.py) reads the Drive originals and writes the inventory and review sheets locally.
