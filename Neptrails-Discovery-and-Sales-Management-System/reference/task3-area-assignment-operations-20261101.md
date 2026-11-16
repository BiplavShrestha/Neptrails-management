# Task 3: Area assignment operations

This application is standalone. Area detection uses the coordinates already stored
on Discovery records and does not call or synchronize with the main NepTrails app.

## Automatic assignment (updated 2026-11-02)

Saving coordinates queues a server-side reverse lookup at zoom 18, matching the
address detail used by the referenced onboarding flow. The worker selects the
neighbourhood, village, town, municipality, or wider administrative name from
the returned address; it can fall back to the readable address text. The nearest
OSM object does not have to be the locality itself. A successful result creates
or reuses an Area and immediately assigns it. Later coordinate changes replace
an OSM assignment automatically; explicitly manual overrides remain protected.

For a place extracted from a road/building address, `osmType`/`osmId` stay null.
The normalized name and geographic context identify the Area through
`osmContext.addressIdentityKey`. Catalogue creation is serialized by a database
advisory lock, and same-named places in different geographic contexts remain
separate. No fabricated OSM identity or additional coordinate column is used.

The Area cache uses the `area-address-v2` namespace. Valid positive legacy cache
entries remain usable; legacy negatives produced by `NO_NEPAL_LOCALITY_RESULT`
do not block the corrected lookup. New positive and negative responses are still
cached for 30 days. Real no-address responses use `NO_ADDRESS_RESULT`.

The Discovery form displays Area as automatic. Manual controls are under an
optional override in the assignment panel. The panel refreshes the Discovery
after an automatic result arrives. Discovery address source text is preserved.

`scripts/retry-area-addresses.ts` is a bounded one-time repair for records blocked
by the old rule. It defaults to a read-only preview. Applying requires an
authorized actor, the exact eligible count, and explicit `--public-one-time`
acknowledgment when using the public provider. It processes batches of 30 through
one worker and the shared four-requests-per-minute gate, keeping a resumable
receipt in `outputs/area-address-recovery-20261102.json`. `--keep-running` leaves
that same worker processing subsequent saves after repair. Use `--resume` with
the same actor and public-service acknowledgment after a deliberate stop; never
start a second copy while the first process is running.

## Worker and Nominatim configuration

The application queues work without calling a geocoder. For local development,
run the polling worker as a separate process after the database migration has
been reviewed and applied:

```sh
npm run area-detection-worker
```

The worker is safe to run in more than one process: job leases prevent duplicate
claims, and a PostgreSQL advisory lock plus a shared database gate controls
requests across all instances. It polls every second and exits cleanly on
SIGINT/SIGTERM.

For Vercel production, `vercel.json` calls `/api/cron/area-detection` once per
minute. The route authorizes the request with the server-only `CRON_SECRET`,
then calls `processNextAreaDetectionJob` once and returns. Existing lease,
retry, and shared rate-gate state continues to coordinate work. Vercel Cron runs
only on Production deployments; Hobby is limited to one invocation per day, so
the once-per-minute schedule requires Pro/Enterprise or another eligible plan.
Set the secret in the Vercel Production environment; Vercel sends it as a Bearer
authorization header. Keep the local polling command for development, and do
not run it concurrently against the same production workload as Vercel Cron.
No purge or cleanup schedule is configured.

The npm worker command loads `.env` explicitly. Jobs can queue without a worker,
but Areas will not fill until local polling or the production cron is enabled.

Nominatim is disabled by default. Before enabling it, configure a descriptive,
versioned application User-Agent with an operations contact, or set a contact
email. For example:

```dotenv
NOMINATIM_ENABLED=true
NOMINATIM_BASE_URL=https://nominatim.openstreetmap.org/
NOMINATIM_USER_AGENT=NeptrailsDiscoverySales/0.1.0 (ops@example.org)
NOMINATIM_CONTACT_EMAIL=ops@example.org
```

Use a real monitored contact address and identify the deployment accurately.
The worker validates that the endpoint is HTTPS, sends the identity/contact in
the request, times out slow requests, bounds response size, rejects results
outside Nepal, and caches positive and negative results for 30 days. The shared
public-service gate allows at most one request per second and applies a more
conservative four-request-per-minute ceiling when using the public Nominatim
service. `Retry-After` suspends all workers until the provider's requested time.
The UI displays OpenStreetMap attribution wherever detected Area data is shown.

The public Nominatim service has capacity and usage restrictions. Review its
[Usage Policy](https://operations.osmfoundation.org/policies/nominatim/) and
[Reverse API](https://nominatim.org/release-docs/latest/api/Reverse/) before
turning it on. The configured pacing is a safeguard, not permission for bulk
geocoding. For a large or recurring workload, arrange an approved provider or
self-hosted Nominatim service; do not treat the one-time backfill controls as
authorization to send unrestricted requests to the public endpoint.

## One-time backfill

Backfill is opt-in and never starts automatically. Leave both flags false until
an operator has reviewed the workload and confirmed provider suitability:

```dotenv
AREA_BACKFILL_ENABLED=false
AREA_BACKFILL_PUBLIC_CONFIRMED=false
```

The Area management screen previews the eligible record count. Starting requires
the exact current count and the confirmation text shown in the UI. The run takes
a fixed FID snapshot, persists its cursor, and queues small batches (10 records,
with at most 20 in-flight jobs). Operators can pause and resume an existing run;
the run cannot be restarted after completion or failure. The database gate and
30-day cache continue to apply to background jobs from both new records and
backfill.

For the public Nominatim endpoint, set
`AREA_BACKFILL_PUBLIC_CONFIRMED=true` only after evaluating the exact request
volume and current policy. If that evaluation does not support the workload,
keep backfill disabled or configure a suitable non-public provider. Actual run
status is available in Area management; the corrective address-lookup run is
tracked separately in its recovery receipt and log.

## Rollout checks

1. Run `npx prisma format` and `npx prisma validate`.
2. Inspect `prisma/migrations/20261101113000_task3_area_assignment/migration.sql`
   and `prisma/migrations/20261101114000_task3_area_admin_permission/migration.sql`.
   Apply them through the normal reviewed deployment process. The second migration
   grants `AREA_ADMIN` to the existing ADMIN and SUPER_ADMIN roles without
   rerunning the full seed. Do not reset the database.
3. Deploy with Nominatim disabled. Confirm queued jobs remain safe while the
   provider is disabled. For Vercel, set `CRON_SECRET` and confirm the schedule
   targets the Production route; keep the local worker for development only.
4. Configure the contact identity, review current provider policy, and enable
   the provider only for the planned workload.
5. Observe request logs, retries, cache hits, queue age, and notifications. Keep
   backfill disabled unless it has a separately reviewed workload and explicit
   operator confirmation.
