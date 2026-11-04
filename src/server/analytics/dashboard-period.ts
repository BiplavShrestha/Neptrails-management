import { z } from "zod";

import { AuthError } from "@/server/auth/errors";

export const DASHBOARD_TIME_ZONE = "Asia/Kathmandu" as const;
const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60_000;
const DAY_MS = 86_400_000;
const MAX_CUSTOM_DAYS = 366;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const periodSchema = z.object({
  preset: z.enum(["thisMonth", "last7", "last30", "custom"]).default("thisMonth"),
  from: z.string().regex(ISO_DATE).optional(),
  to: z.string().regex(ISO_DATE).optional(),
}).strict();

export type DashboardPeriodPreset = z.infer<typeof periodSchema>["preset"];

export type DashboardPeriod = {
  preset: DashboardPeriodPreset;
  label: string;
  from: Date;
  toExclusive: Date;
  timeZone: typeof DASHBOARD_TIME_ZONE;
  fromDate: string;
  toDate: string;
  bucketSize: "day" | "week" | "month";
};

export type DashboardPeriodResponse = Omit<DashboardPeriod, "from" | "toExclusive"> & {
  from: string;
  toExclusive: string;
};

export function resolveDashboardPeriod(
  input: Record<string, unknown> = {},
  now = new Date(),
): DashboardPeriod {
  const parsed = periodSchema.safeParse(input);
  if (!parsed.success || Number.isNaN(now.getTime())) throw invalidPeriod();
  const { preset } = parsed.data;
  if (preset !== "custom" && (parsed.data.from || parsed.data.to)) throw invalidPeriod();

  const today = nepalDate(now);
  if (preset === "custom") {
    const fromDate = parsed.data.from;
    const toDate = parsed.data.to;
    if (!fromDate || !toDate) throw invalidPeriod();
    const from = nepalMidnight(fromDate);
    const afterTo = nepalMidnight(addDays(toDate, 1));
    if (!from || !afterTo || from >= afterTo || from >= now) throw invalidPeriod();
    const days = Math.round((afterTo.getTime() - from.getTime()) / DAY_MS);
    if (days > MAX_CUSTOM_DAYS) throw invalidPeriod();
    const effectiveToDate = toDate > today ? today : toDate;
    return makePeriod(preset, `${fromDate} to ${effectiveToDate}`, from, earlier(afterTo, now), fromDate, effectiveToDate, days);
  }

  if (preset === "thisMonth") {
    const fromDate = `${today.slice(0, 7)}-01`;
    const from = nepalMidnight(fromDate)!;
    const days = Math.round((nepalMidnight(addDays(today, 1))!.getTime() - from.getTime()) / DAY_MS);
    return makePeriod(preset, "This Month", from, now, fromDate, today, days);
  }

  const days = preset === "last7" ? 7 : 30;
  const fromDate = addDays(today, -(days - 1));
  return makePeriod(preset, `Last ${days} days`, nepalMidnight(fromDate)!, now, fromDate, today, days);
}

export function serializeDashboardPeriod(period: DashboardPeriod): DashboardPeriodResponse {
  return {
    ...period,
    from: period.from.toISOString(),
    toExclusive: period.toExclusive.toISOString(),
  };
}

export function nepalDate(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: DASHBOARD_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const part = (kind: "year" | "month" | "day") => parts.find(({ type }) => type === kind)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function addDays(value: string, amount: number): string {
  const parsed = parseCalendarDate(value);
  if (!parsed) throw invalidPeriod();
  return new Date(parsed + amount * DAY_MS).toISOString().slice(0, 10);
}

function nepalMidnight(value: string): Date | null {
  const parsed = parseCalendarDate(value);
  return parsed === null ? null : new Date(parsed - NEPAL_OFFSET_MS);
}

function parseCalendarDate(value: string): number | null {
  if (!ISO_DATE.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = Date.UTC(year!, month! - 1, day!);
  const normalized = new Date(parsed).toISOString().slice(0, 10);
  return normalized === value ? parsed : null;
}

function makePeriod(
  preset: DashboardPeriodPreset,
  label: string,
  from: Date,
  toExclusive: Date,
  fromDate: string,
  toDate: string,
  days: number,
): DashboardPeriod {
  return {
    preset,
    label,
    from,
    toExclusive,
    timeZone: DASHBOARD_TIME_ZONE,
    fromDate,
    toDate,
    bucketSize: days > 120 ? "month" : days > 45 ? "week" : "day",
  };
}

function earlier(first: Date, second: Date): Date {
  return first < second ? first : second;
}

function invalidPeriod(): AuthError {
  return new AuthError("VALIDATION_ERROR", "Invalid dashboard period (maximum 366 days).", 400);
}
