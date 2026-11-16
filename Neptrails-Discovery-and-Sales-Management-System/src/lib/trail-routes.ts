import { z } from "zod";

export const TRAIL_ROUTE_LABEL = "Trail Route";
export const MAX_TRAIL_ROUTES = 20;
export const MAX_TRAIL_ROUTE_LENGTH = 120;
export const TRAIL_ROUTES_HELP = "Enter one verified route name per line, up to 20 routes (120 characters each). Leave blank if not known. Area remains separate.";

// Legacy label parser retained for source-data compatibility/tests; current writes use IDs below.
export const trailRoutesSchema = z.array(
  z.string().max(500).transform((name) => name.normalize("NFC").trim().replace(/\s+/gu, " "))
    .pipe(z.string().min(1).max(MAX_TRAIL_ROUTE_LENGTH).refine((name) => !/[\u0000-\u001f\u007f]/u.test(name), "Route names cannot contain control characters.")),
).max(MAX_TRAIL_ROUTES).transform((names) => {
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
});

export function parseTrailRouteLines(text: string): string[] {
  const parsed = trailRoutesSchema.safeParse(text.split(/\r?\n/u).filter((line) => line.trim()));
  if (!parsed.success) throw new Error(TRAIL_ROUTES_HELP);
  return parsed.data;
}

// Current editable assignments reference the shared catalogue, never raw names.
export const trailRouteIdsSchema = z.array(z.string().uuid()).max(MAX_TRAIL_ROUTES)
  .transform((ids) => [...new Set(ids)]);
