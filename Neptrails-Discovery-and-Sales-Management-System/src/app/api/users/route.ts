import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { createUser, listUsers } from "@/server/users/user-management";

export const runtime = "nodejs";

const userListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().max(100).optional(),
  status: z.enum(["all", "active", "inactive"]).default("all"),
  roleId: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.string().uuid().optional(),
  ),
  sortBy: z
    .enum(["name", "email", "createdAt", "lastLoginAt", "isActive"])
    .default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

const createUserSchema = z
  .object({
    name: z.string().min(1).max(200),
    email: z.string().min(1).max(320),
    phone: z.string().max(100).nullable().optional(),
    temporaryPassword: z.string().min(1).max(1_024),
    roleIds: z.array(z.string().uuid()).max(100).optional(),
  })
  .strict();

export async function GET(request: Request) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const url = new URL(request.url);
    const parsed = userListQuerySchema.safeParse(
      Object.fromEntries(url.searchParams.entries()),
    );

    if (!parsed.success) {
      throw validationError("Invalid User list query.");
    }

    const result = await listUsers(prisma, actor, {
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
      search: parsed.data.search,
      isActive:
        parsed.data.status === "all"
          ? undefined
          : parsed.data.status === "active",
      roleId: parsed.data.roleId,
      sortBy: parsed.data.sortBy,
      sortOrder: parsed.data.sortOrder,
    });
    return noStoreJson(result);
  } catch (error) {
    return authErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const parsed = createUserSchema.safeParse(await readJson(request));

    if (!parsed.success) {
      throw validationError("Enter valid User details.");
    }

    const user = await createUser(prisma, actor, parsed.data);
    return noStoreJson({ user }, 201);
  } catch (error) {
    return authErrorResponse(error);
  }
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function validationError(message: string): AuthError {
  return new AuthError("VALIDATION_ERROR", message, 400);
}
