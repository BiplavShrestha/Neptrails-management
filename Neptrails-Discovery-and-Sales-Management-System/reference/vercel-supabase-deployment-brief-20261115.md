# Assignment: Prepare Discovery for Vercel and Supabase

- **Owner:** discovery
- **Requested by:** User, November 15, 2026
- **Objective:** Prepare the standalone Discovery application to run on Vercel with its own Supabase PostgreSQL/PostGIS database, and identify any work that still blocks a safe launch.
- **Write scope:** `Neptrails-Discovery-and-Sales-Management-System/` only. Add a deployment guide and update deployment-related configuration/docs as warranted by the audit. Do not change business schema or application behavior in this preparation task.
- **Inputs:** Inner `AGENTS.md`, `README.md`, source-of-truth `IMPLEMENTATION.md`, `DATABASE.md`, `AUTH.md`, `.env.example`, `prisma/schema.prisma`, plus current runtime and media-storage code.
- **Deliverables:** A source-grounded Vercel/Supabase deployment guide; actionable environment variable and migration setup; an inventory of Vercel incompatibilities and required follow-up work (especially private images/recordings, scheduled cleanup, and the area-detection worker); a short list of launch prerequisites.
- **Done when:** The guide describes a safe staged setup for a separate Supabase project and Vercel app, preserves PostGIS and existing data/auth rules, distinguishes setup from production migration, and documents what has not been migrated. Any local changes are reviewed and relevant checks are run.
- **Dependencies:** Supabase/Vercel project access and project-specific credentials are not provided in this assignment.
- **Constraints:** Preserve source data; remain standalone; PostgreSQL + PostGIS; no main NepTrails integration; no schema change, destructive action, production database access, or secret values in files/logs. Do not create accounts/projects, connect accounts, migrate production data, or publish the app from this local preparation.
- **External actions:** Local draft/setup preparation only. Live account connection, provisioning, migration, and publication require the user's applicable authorization and credentials.

## Owner's return

- **Status:** ready for review
- **Result:** Documented staged Vercel + Supabase setup and the runtime changes required before production. No external account actions or application behavior/schema changes were performed.
- **Outputs and changes:** Added `reference/vercel-supabase-deployment-20261115.md`; linked it from `README.md`; updated source-of-truth `neptrails-discovery-source-of-truth/IMPLEMENTATION.md` to record the selected providers; annotated Supabase URL and currently-unwired storage settings in `neptrails-discovery-source-of-truth/.env.example`.
- **Evidence:** Read the project instructions and deployment/database/auth source-of-truth docs, Prisma datasource/schema, initial PostGIS migration, media handlers, worker and purge scripts. Verified current guidance against official Supabase Prisma, database connections, PostGIS, Storage docs; Vercel runtime, limits, Cron docs and Terms of Service.
- **Open issues:** Vercel and Supabase accounts/projects, project region/domain, commercial-use Vercel plan, approved source database/data scope, role credentials, private bucket creation, and media migration remain dependencies. Subsequent media and Vercel Cron implementation briefs are complete and reviewed. No build, tests, Prisma validation, migrations, or external service actions were run for this documentation-only brief.
- **Handoff:** After the user selects/configures the Vercel and Supabase accounts, plan, region, domain, and approved source database, provision a separate staging environment, configure secrets and private buckets, validate PostGIS and migrations, run the media dry-run, and review a backed-up staging data/media migration before production publication.

Director review: accepted for deployment documentation; account provisioning, media implementation, data migration, and publication remain uncompleted.
