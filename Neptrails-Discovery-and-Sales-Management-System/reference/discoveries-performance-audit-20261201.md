# Discoveries performance audit

December 1, 2026 · Discovery agent · Reviewed scope: hosted Discoveries list, with adjacent screens noted for follow-up.

The strongest deployment lead is a **Mumbai edge handing requests to a function in Washington, D.C.** The saved Supabase pooler configuration points to Mumbai. If the deployed function uses that same database region, every sequential database operation crosses regions. The application compounds that cost by loading the signed-in page shell first and waiting for browser hydration before it requests the rows. The representative first-page SQL ran in well under 1 ms locally on the saved snapshot. The reported five-second signed-in load still needs a production trace to attribute the time.

## Assignment

- **Owner:** Discovery, reporting to the Director.
- **Objective:** Explain the reported five-second-plus load, measure what is available, and prioritize changes with acceptance tests.
- **Inputs:** Current source at local HEAD `99996442`, the protected November 19 snapshot, hosting records, and the Director's signed-out production checks.
- **Scope:** Read-only investigation and this report. The affected route was assumed to be `/app/discoveries`. The user did not supply a route, device, or recording of the slow load.
- **Done when:** Each finding has source or measurement evidence, limits are stated, and implementation priorities are linked to before-and-after checks.

## What the tests showed

### 1. Production routing and public HTTP timing

The Director ran three sequential samples per route against `management.neptrails.com`. Times are full HTTP transfer times in seconds. The Discoveries document streamed an unauthenticated redirect to sign-in, which the browser followed. Both protected APIs returned 401 without a session.

| Route | Status | Total range |
| --- | --- | ---: |
| `/login` | 200 | 0.503–0.509 s |
| `/app/discoveries` document | 200, streamed sign-in redirect | 0.478–0.489 s |
| `/api/discoveries` | 401 | 0.422–1.630 s |
| `/api/discoveries/options` | 401 | 0.412–0.478 s |

Requests to `/app`, `/app/discoveries`, and both protected APIs showed `bom1::iad1` in the `x-vercel-id` header, identifying the Mumbai edge and Washington, D.C. execution region. The saved local Supabase pooler configuration indicates Mumbai (`ap-south-1`), port 6543, with `pgbouncer=true`. The live function's active database target and cold-start status still need verification. The signed-out samples exercise Vercel routing and its unauthenticated path. The session helper returns early without querying the database when the request has no session cookie. [Vercel request routing](https://vercel.com/blog/life-of-a-vercel-request-navigating-the-edge-network) · [Vercel regions](https://vercel.com/docs/regions) · [Supabase regions](https://supabase.com/docs/guides/platform/regions) · [Session implementation](../src/server/auth/session.ts#L72)

### 2. First-row request waterfall

1. The protected Next.js layout and list page resolve the current session and permissions. React request memoization shares that work within the server render.
2. The server supplies the client component with permissions and URL state. The client renders a skeleton until hydration and loads the list with a separate authenticated GET after hydration.
3. The list GET resolves the session and permissions again. It runs the page query and exact count concurrently. After both finish, it reads PostGIS coordinates for those IDs, converts them to a flag, and returns JSON for the browser to render.
4. The filter options and notification GETs also launch around mount. They authenticate independently and can contend for function and database capacity. The list can render without their responses. The list contains 20 rows by default and requests no gallery image bytes. [Page](../src/app/app/discoveries/page.tsx#L9) · [Request-scoped auth](../src/server/auth/page-access.ts#L93) · [Client loading](../src/components/discovery/discovery-management.tsx#L152) · [List API](../src/app/api/discoveries/route.ts#L20) · [List service](../src/server/discoveries/discovery-management.ts#L183) · [Notifications](../src/components/app-shell/area-notifications.tsx#L25)

The list service shares its wide selection with the detail page. It reads details, ownership values and image metadata before mapping them to a summary. The management list, navigation search, and Recent Discoveries component do not display the resulting location flag or image summary. The API contract exposes additional fields to authorized users, so start with a dedicated or opt-in projection while checking compatibility. Nested Prisma relation selections can issue additional SQL statements. Capture the actual count per request before estimating the savings. [Shared selection](../src/server/discoveries/discovery-management.ts#L39) · [Summary mapping](../src/server/discoveries/discovery-management.ts#L787) · [List cells](../src/components/discovery/discovery-management.tsx#L274) · [Global search](../src/components/app-shell/global-discovery-search.tsx#L184) · [Recent Discoveries](../src/components/analytics/recent-discoveries.tsx#L119)

### 3. Offline PostgreSQL execution and payload sizing

The local Docker daemon and PostgreSQL port `55432` were unavailable. Discovery used `pg_restore 18.4` and cached PGlite 0.4.3 to load six relevant tables and 41 B-tree and primary-key indexes from the protected November 19 PostgreSQL backup into an in-memory PostgreSQL instance. The backup contained 266 Discovery rows, 259 eligible for the current list. This snapshot predates the 57-profile November 20 website import. After running `ANALYZE`, each representative SQL shape was timed with `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` five times for warm-up and 20 times for measurement. Values are PostgreSQL executor time in milliseconds. PGlite uses WebAssembly on this machine. The test isolated base SQL shapes and excluded Prisma, hosting, actual database transport, and browser rendering. Geography was copied as text in the isolated probe, so the geography comparison tests ID matching and presence only. [Website import](website-sheet-import-20261120.md) · [PostGIS lookup](../src/server/discoveries/discovery-gis.ts#L77)

| SQL shape | p50 | p95 | Observed plan |
| --- | ---: | ---: | --- |
| Broad default page, 20 base rows | 0.248 ms | 0.277 ms | Sequential scan, sort, limit |
| Lean default page, 20 base rows | 0.178 ms | 0.203 ms | Sequential scan, sort, limit |
| Exact count for the default filters | 0.104 ms | 0.114 ms | Sequential scan and aggregate |
| Illustrative text contains search across text fields and one JSON phone slot | 0.447 ms | 0.516 ms | Sequential scan, sort, limit |
| Exact FID lookup | 0.004 ms | 0.008 ms | Unique FID index scan |
| Existing text-cast ID comparison, geography presence only | 0.057 ms | 0.070 ms | Sequential scan |
| Typed UUID ID comparison, geography presence only | 0.035 ms | 0.039 ms | Sequential scan |
| Active area options | 0.031 ms | 0.034 ms | Sequential scan and sort |

The broad 20-row base projection serialized to 16,963 bytes (3,357 gzip). A representative lean base projection serialized to 8,382 bytes (2,124 gzip). These measurements exclude relation results and the final API summary. The options payload for 9 Types, 37 eligible Areas, and 0 Trail Routes measured 7,220 bytes (1,877 gzip). Snapshot volume, sort, and aggregate execution were small in this probe. The default sort lacks a matching B-tree index, and broad text search checks multiple substring expressions, including eight JSON phone slots. Both can become more expensive as record count grows. Whether either matters on today's deployment depends on the real SQL plans and request spans. [Discovery indexes](../prisma/schema.prisma#L462) · [Search implementation](../src/server/discoveries/discovery-search.ts#L7)

### 4. Functional checks

- **128 passed** covering authentication and origin validation, app shell and page access, global search, list state, Discovery management, GIS, phone contacts, and trail routes. The first `npm run test:auth` attempt could not create the sandboxed `tsx` IPC socket. The direct run below used the local test origin. An intermediate direct run with the workspace `.env` hit an origin-test mismatch with the localhost test origin and the image test lacked the `server-only` test resolution.
- **4 image tests passed** with `NODE_PATH=./node_modules/next/dist/compiled node --conditions=react-server --import tsx --test src/server/discoveries/discovery-images.test.ts`.
- **9 dashboard and analytics tests passed** in the Director's run of `node --import tsx --test src/server/analytics/dashboard.test.ts src/server/analytics/operational-analytics.test.ts`.
- **Browser coverage:** The isolated production browser reached sign-in. Authenticated first-row rendering, client CPU profiles, sustained concurrency, database runtime and plan checks, and post-change validation remain open. The cached local production build was dated November 17 and was excluded as a baseline for the current source.

Run the 128-case check from the application directory.

```bash
NEXT_PUBLIC_APP_URL=http://localhost:3000 node --import tsx --test \
  src/server/auth/authentication.test.ts \
  src/server/auth/origin.test.ts \
  src/components/app-shell/navigation.test.ts \
  src/server/auth/page-access.test.ts \
  src/lib/global-discovery-search.test.ts \
  src/components/discovery/discovery-record.test.ts \
  src/components/discovery/discovery-labels.test.tsx \
  src/server/discoveries/discovery-gis.test.ts \
  src/server/discoveries/discovery-management.test.ts \
  src/server/discoveries/discovery-search.test.ts \
  src/lib/discovery-list-state.test.ts \
  src/lib/discovery-phone-contacts.test.ts \
  src/components/discovery/discovery-phone-contacts.test.tsx \
  src/lib/trail-routes.test.ts
```

## Changes in recommended order

| Priority | Change | How to verify it |
| --- | --- | --- |
| **1. Verify and align hosting regions** | Verify the live Deployment's function execution region, active DATABASE_URL pooler region, connection mode, and observed pool waits. If the database is in Mumbai, deploy a region-only comparison with DB-backed functions near Mumbai using supported Vercel settings. Retain the existing pooler behavior and compare with the same code and database. | From the same Nepal client, capture authenticated before-and-after first-row time, TTFB, session/list spans, function region, connection status and error rate. Confirm the execution region in headers/logs for the shell and APIs. |
| **2. Remove the hydration-to-GET dependency for the first page** | Load the authenticated first page through the service in the server route and stream meaningful rows inside a route boundary. Reuse the authorized actor in that request. Use the canonical URL for filter state and suppress the mount fetch when its result matches. Preserve bare-URL sessionStorage state, explicit query precedence, deep links, and scroll restoration. A first slice can cover explicit URL state while retaining the fallback for remembered bare-URL state. | Trace one initial result, first rows before the redundant GET would have begun, no duplicate request for matching state, correct remembered filters and return-from-detail behavior, and preserved list authorization. |
| **3. Reduce list query work and background load** | Introduce a dedicated lightweight list projection for the table, with row fields and status context it actually renders. Remove the sequential GIS lookup from that projection. For consumers needing location presence, use an appropriate typed UUID lookup or compute presence with the row query. Request status history only where the Rejected badge needs it if the measured plan benefits. Keep exact totals for current paging, and load catalog/notification data independently with explicit invalidation if reused. | Compare statement counts, connection/pool wait, per-stage duration, transfer size, and first-row time. Verify permissions, total and last-page behavior, phase labels, legacy phone slots, Trail Routes, photos, edit flows, catalog updates and navigation search. |
| **4. Tune only SQL and rendering shown to be slow** | Capture actual Prisma SQL and run read-only `EXPLAIN (ANALYZE, BUFFERS)` on a production-like copy. At larger row counts, evaluate a partial active-row index matching the stable `updatedAt DESC, id ASC` order, then consider measured filter/search indexes or a separately approved change in pagination semantics. Profile hydration and the table render before splitting code or changing its UI. | Compare the same representative queries, rows and buffers, query latency at realistic growth, write overhead, and browser long tasks. Keep deterministic order and all approved search modes. |

[Vercel function region configuration](https://vercel.com/docs/functions/configuring-functions/region) · [Deployment guide](vercel-supabase-deployment-20261115.md#L52) · [URL state and filter validation](../src/lib/discovery-list-state.ts#L54)

The dashboard fires four section requests plus staff and migration requests when authorized. Recent Discoveries can add another call to the full list API, and the app shell loads notifications. Detail waits for assignment options and its record in a shared `Promise.all`. The global search can fan a numeric query out to as many as three list API calls. Profile these entry points separately. On detail screens, protected thumbnails can add database auth, R2 reading and image transcoding per request, which warrants its own media timing. [Dashboard](../src/components/analytics/combined-dashboard.tsx#L154) · [Details](../src/components/discovery/discovery-detail.tsx#L75) · [Global search modes](../src/lib/global-discovery-search.ts#L30) · [Image service](../src/server/discoveries/discovery-images.ts#L30)

## Next test run and acceptance criteria

1. In a signed-in Nepal Chrome session, capture direct navigation, sidebar navigation, reload, page two, text/FID/phone filters, one detail page, and dashboard. Run desktop and representative mobile/throttled checks. Collect at least 30 comparable runs for the warm direct and sidebar baseline. Collect cold runs across separate verified cold invocations and report sample size, p50, p95 when there is enough data, and maximum. Classify cold starts from server instrumentation or function logs.
2. Measure from navigation or click to the first visible real row, or to a verified empty result. Save a sanitized waterfall with document/RSC and API timings, TTFB, encoded sizes, cache state and browser long tasks. Use correlated server timings or trace spans for the runtime, session read, connection/pool wait, row query, count, relations, GIS, and serialization. Collect operation names, durations and query counts. Exclude session values, contacts, and SQL parameters from telemetry.
3. Compare each change separately with the same profile, dataset, filters, role and traffic. Use a staging copy for concurrency testing and repeat at measured staff concurrency plus a controlled burst. Include permission changes, expired/revoked sessions, the absent-permission 403, no-store behavior, fast filter changes, retry/empty state, and refresh after edits. Confirm options or notification failures do not erase usable rows.
4. Proposed acceptance targets on the agreed Nepal profile are **p95 ≤2.5 s warm and ≤4.0 s cold** to first usable rows, with every observed run above 5 s investigated. Also target **p95 ≤500 ms server duration for the signed-in list API when warm** after aligning the regions. Retest on the production release and record the deployment identifier for before-and-after comparison.

## Owner's return to the Director

- **Status:** Diagnosis and recommendations ready for Director review. Authenticated production attribution remains an open validation item.
- **Outputs:** This report is the only durable change. The audit was read-only, with schema and migration work outside its scope.
- **Immediate handoff:** Capture an authenticated trace and verify both live regions, then run a region-only comparison. The browser waterfall changes can follow with their own measurements.

**Director review:** Accepted as an audit and validation plan.
