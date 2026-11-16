import type { Prisma } from "@prisma/client";
import { AuthError } from "@/server/auth/errors";
import { PHONE_CONTACT_SLOTS } from "@/lib/discovery-phone-contacts";

export type DiscoverySearchMode = "auto" | "fid" | "phone" | "text" | "sourceFid";

export function discoverySearchWhere(search: string | undefined, mode: DiscoverySearchMode = "auto"): Prisma.DiscoveryWhereInput {
  const value = search?.trim().slice(0, 500);
  if (!value) return {};
  if (mode === "fid" || (mode === "auto" && /^\d+$/.test(value))) {
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < 1 || Number(value) > 2_147_483_647) {
      throw new AuthError("VALIDATION_ERROR", "Enter a valid FID. Choose Phone to search phone numbers.", 400);
    }
    return { fid: Number(value) };
  }
  const directoryNumbers: Prisma.DiscoveryWhereInput[] = PHONE_CONTACT_SLOTS.map(({ key }) => ({
    phoneContacts: { path: [key, "number"], string_contains: value },
  }));
  if (mode === "phone") return { OR: [{ phone: { contains: value, mode: "insensitive" } }, ...directoryNumbers] };
  if (mode === "sourceFid") return { finalpointFid: { equals: value, mode: "insensitive" } };
  if (mode !== "auto" && mode !== "text") throw new AuthError("VALIDATION_ERROR", "Invalid search mode.", 400);
  return { OR: [
    { propertyName: { contains: value, mode: "insensitive" } },
    { name: { contains: value, mode: "insensitive" } },
    { ownerContactName: { contains: value, mode: "insensitive" } },
    { phone: { contains: value, mode: "insensitive" } },
    { address: { contains: value, mode: "insensitive" } },
    { finalpointFid: { contains: value, mode: "insensitive" } },
    ...directoryNumbers,
  ] };
}
