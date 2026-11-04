# Source Discovery ID import — 2026-10-28

## Completed change

The standalone local `neptrails_discovery` database now stores the reviewed CSV
`Discovery ID` separately from the application's internal `Discovery.id`, the
system `fid`, and the original `finalpointFid`.

- Source: `/Users/biplavshrestha_office/Documents/cleaned.csv`
- SHA-256: `57fd71ab0f909b8d78834c91329c494b7ba56c7c3287b5384efbfa84a3270e57`
- 242 CSV rows matched exactly one active Discovery by `finalpointFid`.
- 241 nullable `sourceDiscoveryId` values were added transactionally.
- FID 267 remained protected and unchanged. FID 4567 was absent from the CSV.
- 239 source IDs were present in the CSV. Three IDs intentionally repeat across
  two source FIDs each, so the new UUID column is indexed but not unique.
- FID 3271 maps to `6bb50297-395e-4d55-b818-9890a67e2c69`.
- 241 `DISCOVERY_SOURCE_ID_IMPORTED` audit records were created.
- A final dry run reported 241 already current, zero pending updates.

No fuzzy matching, Discovery creation, deletion, restoration, status change,
source-FID change, system-FID change, or internal UUID replacement was allowed.
Existing nonempty imported IDs would cause a conflict instead of being silently
overwritten.

## UI and API

Property information displays the source Discovery ID in a full-width code-style
row with Copy, Copied, and failure feedback. A missing value renders as an em
dash. The value is read-only and is not accepted by generic Discovery mutations.

## Recovery and safeguards

The additive migration creates nullable UUID column `source_discovery_id` and a
non-unique index. The importer is pinned to the source checksum, exact headers,
row count, standalone loopback database, and a reviewed plan digest. It locks
each affected Discovery and writes all record/audit changes in one Serializable
transaction.

Private, Git-ignored recovery snapshot:

`storage/imports/source-discovery-ids-20261028-d4a8f158-2004-492b-b106-87db9b8fc8db/`

The directory contains the exact source CSV, prior identifier snapshot, reviewed
plan, and committed result. Directory/file permissions are restricted. It must
not be committed or exposed publicly.
