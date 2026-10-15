import { prisma } from "@/lib/db/prisma";
import { phoneContactsUpdateSchema } from "@/lib/discovery-phone-contacts";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { requireSameOrigin } from "@/server/auth/origin";
import { getDiscoveryPhoneContacts, updateDiscoveryPhoneContacts } from "@/server/discoveries/discovery-management";
import { readContactsBody } from "../../phone-contacts-request";
import { parseDiscoveryId, validationError } from "../../request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const id = parseDiscoveryId((await context.params).id);
    return noStoreJson(await getDiscoveryPhoneContacts(prisma, actor, id));
  } catch (error) { return authErrorResponse(error); }
}

export async function PUT(request: Request, context: Context) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const id = parseDiscoveryId((await context.params).id);
    const parsed = phoneContactsUpdateSchema.safeParse(await readContactsBody(request));
    if (!parsed.success) throw validationError("Enter valid numbers and information in the grouped contacts.");
    return noStoreJson(await updateDiscoveryPhoneContacts(prisma, actor, id, parsed.data));
  } catch (error) { return authErrorResponse(error); }
}

