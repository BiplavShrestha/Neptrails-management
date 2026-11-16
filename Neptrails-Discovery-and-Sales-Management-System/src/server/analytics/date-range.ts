import { z } from "zod";

import { AuthError } from "@/server/auth/errors";

import type {
  AnalyticsBucketSize,
  AnalyticsDateRange,
  AnalyticsRangePreset,
  AnalyticsRangeResponse,
} from "./analytics-types";

const DAY_MS = 86_400_000;
const MAX_CUSTOM_DAYS = 366;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const querySchema = z
  .object({
    preset: z
      .enum(["last7", "last30", "last90", "thisYear", "custom"])
      .default("last30"),
    from: z.string().regex(ISO_DATE_PATTERN).optional(),
    to: z.string().regex(ISO_DATE_PATTERN).optional(),
  })
  .strict();

export function resolveAnalyticsDateRange(
  input: Record<string, unknown> = {},
  now = new Date(),
): AnalyticsDateRange {
  const parsed = querySchema.safeParse(input);
  if (!parsed.success || Number.isNaN(now.getTime())) throw rangeValidationError();
  const preset = parsed.data.preset;
  if (preset !== "custom" && (parsed.data.from || parsed.data.to)) {
    throw rangeValidationError();
  }
  if (preset === "custom") {
    if (!parsed.data.from || !parsed.data.to) throw rangeValidationError();
    const from = parseUtcDate(parsed.data.from);
    const toInclusive = parseUtcDate(parsed.data.to);
    if (!from || !toInclusive || from > toInclusive) throw rangeValidationError();
    const toExclusive = new Date(toInclusive.getTime() + DAY_MS);
    if (toExclusive.getTime() - from.getTime() > MAX_CUSTOM_DAYS * DAY_MS) {
      throw new AuthError(
        "VALIDATION_ERROR",
        `Custom analytics ranges may not exceed ${MAX_CUSTOM_DAYS} days.`,
        400,
      );
    }
    return makeRange(
      preset,
      `${parsed.data.from} to ${parsed.data.to}`,
      from,
      toExclusive,
      chooseBucket(from, toExclusive),
      parsed.data.from,
      parsed.data.to,
    );
  }

  const toExclusive = new Date(now);
  const today = startOfUtcDay(now);
  if (preset === "thisYear") {
    const from = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
    return makeRange(preset, "This year", from, toExclusive, "month");
  }
  const days = preset === "last7" ? 7 : preset === "last90" ? 90 : 30;
  const from = new Date(today.getTime() - (days - 1) * DAY_MS);
  return makeRange(
    preset,
    `Last ${days} days`,
    from,
    toExclusive,
    days > 45 ? "week" : "day",
  );
}

export function serializeAnalyticsRange(
  range: AnalyticsDateRange,
): AnalyticsRangeResponse {
  return {
    ...range,
    from: range.from.toISOString(),
    toExclusive: range.toExclusive.toISOString(),
  };
}

function makeRange(
  preset: AnalyticsRangePreset,
  label: string,
  from: Date,
  toExclusive: Date,
  bucketSize: AnalyticsBucketSize,
  customFrom: string | null = null,
  customTo: string | null = null,
): AnalyticsDateRange {
  return {
    preset,
    label,
    from,
    toExclusive,
    bucketSize,
    boundarySemantics: "UTC [from, toExclusive)",
    customFrom,
    customTo,
  };
}

function chooseBucket(from: Date, toExclusive: Date): AnalyticsBucketSize {
  const days = Math.ceil((toExclusive.getTime() - from.getTime()) / DAY_MS);
  return days > 180 ? "month" : days > 45 ? "week" : "day";
}

function parseUtcDate(value: string): Date | null {
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year!, month! - 1, day!));
  return parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month! - 1 &&
    parsed.getUTCDate() === day
    ? parsed
    : null;
}

function startOfUtcDay(value: Date) {
  return new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
  );
}

function rangeValidationError() {
  return new AuthError(
    "VALIDATION_ERROR",
    "Invalid analytics date range.",
    400,
  );
}
