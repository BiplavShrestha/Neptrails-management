import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { noStoreJson } from "@/server/auth/api-response";
import { processNextAreaDetectionJob } from "@/server/discovery/area-detection-worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function cronAuthorization(request: Request): "authorized" | "unauthorized" | "unconfigured" {
  const secret = process.env.CRON_SECRET;
  if (!secret || !/^[A-Za-z0-9_-]{16,256}$/.test(secret)) return "unconfigured";
  const expected = Buffer.from(`Bearer ${secret}`, "utf8");
  const provided = Buffer.from(request.headers.get("authorization") ?? "", "utf8");
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return "unauthorized";
  return "authorized";
}

export async function GET(request: Request): Promise<Response> {
  const authorization = cronAuthorization(request);
  if (authorization === "unconfigured") return noStoreJson({ error: "Scheduled area detection is unavailable." }, 503);
  if (authorization === "unauthorized") return noStoreJson({ error: "Unauthorized." }, 401);

  try {
    const processed = await processNextAreaDetectionJob(prisma);
    return noStoreJson({ ok: true, processed, maxJobs: 1 });
  } catch {
    // The worker owns lease/retry state; do not expose internal database/provider errors.
    return noStoreJson({ error: "Area detection pass failed." }, 503);
  }
}
