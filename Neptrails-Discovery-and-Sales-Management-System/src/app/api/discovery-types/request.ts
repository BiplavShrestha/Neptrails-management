import { z } from "zod";

import { AuthError } from "@/server/auth/errors";

const descriptionSchema = z.string().max(10_000).nullable().optional();

export const discoveryTypeListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    search: z.preprocess(
      (value) => (value === "" || value === null ? undefined : value),
      z.string().max(200).optional(),
    ),
    status: z.enum(["all", "active", "inactive"]).default("all"),
    sortBy: z
      .enum(["name", "slug", "isActive", "createdAt", "updatedAt"])
      .default("name"),
    sortOrder: z.enum(["asc", "desc"]).default("asc"),
  })
  .strict();

export const createDiscoveryTypeRequestSchema = z
  .object({
    name: z.string().min(1).max(200),
    slug: z.string().min(1).max(200),
    description: descriptionSchema,
  })
  .strict();

export const updateDiscoveryTypeRequestSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    slug: z.string().min(1).max(200).optional(),
    description: descriptionSchema,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const discoveryTypeIdSchema = z.string().uuid();

export function parseDiscoveryTypeId(value: string): string {
  const parsed = discoveryTypeIdSchema.safeParse(value);
  if (!parsed.success) {
    throw validationError("Invalid Discovery Type identifier.");
  }
  return parsed.data;
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function validationError(message: string): AuthError {
  return new AuthError("VALIDATION_ERROR", message, 400);
}
