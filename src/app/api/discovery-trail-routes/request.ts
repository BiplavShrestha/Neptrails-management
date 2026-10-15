import { z } from "zod";

import { AuthError } from "@/server/auth/errors";

const descriptionSchema = z.string().max(10_000).nullable().optional();

export const discoveryTrailRouteListQuerySchema = z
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

export const createDiscoveryTrailRouteRequestSchema = z
  .object({
    name: z.string().min(1).max(120),
    slug: z.string().min(1).max(200),
    description: descriptionSchema,
  })
  .strict();

export const updateDiscoveryTrailRouteRequestSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    slug: z.string().min(1).max(200).optional(),
    description: descriptionSchema,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const discoveryTrailRouteIdSchema = z.string().uuid();

export function parseDiscoveryTrailRouteId(value: string): string {
  const parsed = discoveryTrailRouteIdSchema.safeParse(value);
  if (!parsed.success) {
    throw validationError("Invalid Trail Route identifier.");
  }
  return parsed.data;
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    if (!request.body) return null;
    const reader = request.body.getReader(); const decoder = new TextDecoder();
    let size = 0; let body = "";
    try {
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        size += value.byteLength;
        if (size > 64 * 1024) { await reader.cancel(); throw validationError("Trail Route request is too large."); }
        body += decoder.decode(value, { stream: true });
      }
      return JSON.parse(body + decoder.decode());
    } finally { reader.releaseLock(); }
  } catch (error) {
    if (error instanceof AuthError) throw error;
    return null;
  }
}

export function validationError(message: string): AuthError {
  return new AuthError("VALIDATION_ERROR", message, 400);
}
