import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { listAuditLogs } from "@/server/audit/audit-log";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const optionalText = (maximum: number) =>
  z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.string().max(maximum).optional(),
  );

const auditListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    search: optionalText(500),
    action: optionalText(200),
    entityType: optionalText(200),
    actorId: z.preprocess(
      (value) => (value === "" || value === null ? undefined : value),
      z.string().uuid().optional(),
    ),
    entityId: optionalText(500),
    dateFrom: z.iso.datetime({ offset: true }).optional(),
    dateTo: z.iso.datetime({ offset: true }).optional(),
    sortBy: z.enum(["createdAt", "action", "entityType"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict()
  .refine(
    (value) =>
      !value.dateFrom ||
      !value.dateTo ||
      new Date(value.dateFrom) <= new Date(value.dateTo),
  );

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const parsed = auditListQuerySchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams.entries()),
    );
    if (!parsed.success) {
      throw new AuthError(
        "VALIDATION_ERROR",
        "Invalid Audit list query.",
        400,
      );
    }

    return noStoreJson(
      await listAuditLogs(prisma, actor, {
        ...parsed.data,
        dateFrom: parsed.data.dateFrom
          ? new Date(parsed.data.dateFrom)
          : undefined,
        dateTo: parsed.data.dateTo ? new Date(parsed.data.dateTo) : undefined,
      }),
    );
  } catch (error) {
    return authErrorResponse(error);
  }
}
