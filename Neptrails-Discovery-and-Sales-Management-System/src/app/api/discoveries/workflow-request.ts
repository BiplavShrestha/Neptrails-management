import { CURRENT_DISCOVERY_STATUSES } from "@/lib/discovery-workflow";
import { z } from "zod";

import { AuthError } from "@/server/auth/errors";

const optionalSourceText = (maximum: number) =>
  z.string().max(maximum).nullable().optional();
const optionalCollectedAt = z.iso.datetime({ offset: true }).nullable().optional();

const sourceFields = {
  sourceType: z.string().min(1).max(200),
  sourceUrl: optionalSourceText(2_048),
  externalReference: optionalSourceText(500),
  collectedAt: optionalCollectedAt,
  notes: optionalSourceText(20_000),
};

export const createDiscoverySourceRequestSchema = z
  .object(sourceFields)
  .strict();

export const updateDiscoverySourceRequestSchema = z
  .object({
    sourceType: sourceFields.sourceType.optional(),
    sourceUrl: sourceFields.sourceUrl,
    externalReference: sourceFields.externalReference,
    collectedAt: sourceFields.collectedAt,
    notes: sourceFields.notes,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export const changeDiscoveryStatusRequestSchema = z
  .object({
    status: z.enum(CURRENT_DISCOVERY_STATUSES),
    reason: z.string().max(10_000).nullable().optional(),
    previousHistoryId: z.string().uuid().optional(),
  })
  .strict();

const identifierSchema = z.string().uuid();

export function parseWorkflowIdentifier(
  value: string,
  label:
    | "Discovery"
    | "Discovery Source"
    | "Contact Log"
    | "Discovery Task"
    | "Discovery Verification"
    | "Discovery Claim"
    | "Discovery Note"
    | "Deleted Item",
): string {
  const parsed = identifierSchema.safeParse(value);
  if (!parsed.success) {
    throw new AuthError(
      "VALIDATION_ERROR",
      `Invalid ${label} identifier.`,
      400,
    );
  }
  return parsed.data;
}
