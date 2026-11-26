# Website sheet import on November 20, 2026

Discovery receives records from both GIS sheets and website sheets. Record the actual source of each batch. For a website sheet, copy the supplied Listing ID into the profile’s Discovery ID field (`sourceDiscoveryId`) and mark its source as `WEBSITE`. Keep the system FID and internal profile ID separate. Match identifiers before applying an import. Shared property names or phone numbers alone do not establish identity.

The November 20 website export contained 63 distinct listing IDs. Discovery imported 57 profiles into the hosted database after the six requested exclusions. Their system FIDs run from 4588 through 4644. The Call info tab contains one Follow-Up Task per imported profile with the title “forget password since data collected from the field”.

The export supplied 124 photo links for 31 profiles. The private image store holds 114 distinct files because some links returned identical bytes. All 124 references were preserved on their respective profiles. The export supplied coordinates for 54 profiles and omitted the property name for one eligible campground. Eleven imported profiles shared a property name or phone number with an existing profile and were retained under their own source IDs.

The private import evidence is in `storage/imports/website-20261120-1a805cfb9289/verified.json`. Its `overlaps` list identifies candidates for manual review by FID.
