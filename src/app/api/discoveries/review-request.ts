import { VerificationResult } from "@prisma/client";
import { z } from "zod";

const optionalText = (maximum: number) =>
  z.string().max(maximum).nullable().optional();
const optionalEmail = z.preprocess(
  (value) => typeof value === "string" ? (value.trim() || null) : value,
  z.string().email().max(320).nullable().optional(),
);

const verificationFields = {
  verificationType: z.string().min(1).max(200),
  result: z.enum(VerificationResult),
  notes: optionalText(20_000),
  verifiedAt: z.iso.datetime({ offset: true }).optional(),
};

export const createDiscoveryVerificationRequestSchema = z
  .object(verificationFields)
  .strict();

export const updateDiscoveryVerificationRequestSchema = z
  .object({
    verificationType: verificationFields.verificationType.optional(),
    result: verificationFields.result.optional(),
    notes: verificationFields.notes,
    verifiedAt: verificationFields.verifiedAt,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export const createDiscoveryClaimRequestSchema = z
  .object({
    requestedOwnerName: z.string().min(1).max(500),
    requestedOwnerPhone: optionalText(100),
    requestedOwnerEmail: optionalEmail,
    requestedOwnerRole: optionalText(500),
    requestNotes: optionalText(20_000),
  })
  .strict();

export const approveDiscoveryClaimRequestSchema = z
  .object({
    reviewNotes: optionalText(20_000),
    transitionToOwnershipTaken: z.boolean().default(false),
  })
  .strict();

export const rejectDiscoveryClaimRequestSchema = z
  .object({
    rejectionReason: z.string().min(1).max(10_000),
    reviewNotes: optionalText(20_000),
  })
  .strict();
