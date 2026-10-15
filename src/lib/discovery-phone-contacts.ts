import type { DiscoveryStatus } from "@prisma/client";
import { z } from "zod";

export const PHONE_CONTACT_SLOTS = [
  { key: "ownerPrimary", label: "Owner · Primary" },
  { key: "ownerSecondary", label: "Owner · Secondary" },
  { key: "hotelPrimary", label: "Hotel · Primary" },
  { key: "hotelSecondary", label: "Hotel · Secondary" },
  // Stable legacy keys preserve saved contacts, pending reviews and Undo receipts.
  { key: "primary", label: "Other 1 / unassigned (previously Primary)" },
  { key: "secondary", label: "Other 2 / unassigned (previously Secondary)" },
  { key: "third", label: "Other 3 / unassigned (previously Third)" },
  { key: "fourth", label: "Other 4 / unassigned (previously Fourth)" },
] as const;
export type PhoneContactSlot = (typeof PHONE_CONTACT_SLOTS)[number]["key"];
export const PHONE_SLOT_KEYS = PHONE_CONTACT_SLOTS.map(({ key }) => key) as [PhoneContactSlot, ...PhoneContactSlot[]];
// Retain legacy keys for saved data, historical reviews and exact Undo receipts.
// They are no longer offered as empty rows or new-number destinations.
export const ACTIVE_PHONE_CONTACT_SLOTS = PHONE_CONTACT_SLOTS.filter(({ key }) => key !== "third" && key !== "fourth");
export const RETIRED_PHONE_CONTACT_SLOTS = PHONE_CONTACT_SLOTS.filter(({ key }) => key === "third" || key === "fourth");

const contactSchema = z.object({
  number: z.string().max(100).trim(),
  info: z.string().max(500).trim(),
  whatsapp: z.boolean().nullable().default(null),
  viber: z.boolean().nullable().default(null),
  otherApps: z.string().trim().max(100).default(""),
}).strict().refine((contact) => contact.number || (!contact.info && contact.whatsapp == null && contact.viber == null && !contact.otherApps), {
  message: "Enter a number for any contact with information.", path: ["number"],
});

export const phoneContactsSchema = z.object({
  ownerPrimary: contactSchema.default({ number: "", info: "", whatsapp: null, viber: null, otherApps: "" }),
  ownerSecondary: contactSchema.default({ number: "", info: "", whatsapp: null, viber: null, otherApps: "" }),
  hotelPrimary: contactSchema.default({ number: "", info: "", whatsapp: null, viber: null, otherApps: "" }),
  hotelSecondary: contactSchema.default({ number: "", info: "", whatsapp: null, viber: null, otherApps: "" }),
  primary: contactSchema,
  secondary: contactSchema,
  third: contactSchema,
  fourth: contactSchema,
}).strict();
export type DiscoveryPhoneContacts = z.infer<typeof phoneContactsSchema>;
export function phoneReviewSlots(contacts: DiscoveryPhoneContacts) {
  return PHONE_CONTACT_SLOTS.filter(({ key }) => key !== "third" && key !== "fourth" || Boolean(contacts[key].number));
}
export type PhoneContactPart = keyof DiscoveryPhoneContacts[PhoneContactSlot];
export function setPhoneContactValue(contacts: DiscoveryPhoneContacts, slot: PhoneContactSlot, part: PhoneContactPart, value: string) {
  if (part === "whatsapp" || part === "viber") contacts[slot][part] = value === "" ? null : value === "true";
  else contacts[slot][part] = value;
}

export const phoneContactsUpdateSchema = z.object({
  contacts: phoneContactsSchema,
  expectedContacts: phoneContactsSchema,
}).strict();
export type PhoneContactsUpdate = z.infer<typeof phoneContactsUpdateSchema>;

export function emptyPhoneContacts(): DiscoveryPhoneContacts {
  return phoneContactsSchema.parse({ primary: { number: "", info: "" }, secondary: { number: "", info: "" }, third: { number: "", info: "" }, fourth: { number: "", info: "" } });
}

export function readPhoneContacts(stored: unknown, sourcePhone: string | null): DiscoveryPhoneContacts {
  if (stored == null) {
    const contacts = emptyPhoneContacts();
    contacts.primary.number = sourcePhone?.trim() ?? "";
    return contacts;
  }
  // Read only the approved shape. An explicitly cleared directory stays cleared.
  const parsed = phoneContactsSchema.safeParse(stored);
  if (!parsed.success) throw new Error("Stored contacts have an unsupported format. Saving is blocked to preserve them.");
  return parsed.data;
}

export function countPhoneContacts(contacts: DiscoveryPhoneContacts): number {
  return PHONE_CONTACT_SLOTS.filter(({ key }) => Boolean(contacts[key].number)).length;
}

export function changedPhoneSlots(before: DiscoveryPhoneContacts, after: DiscoveryPhoneContacts): PhoneContactSlot[] {
  return PHONE_CONTACT_SLOTS.filter(({ key }) => (["number", "info", "whatsapp", "viber", "otherApps"] as const).some((part) => before[key][part] !== after[key][part])).map(({ key }) => key);
}

export type DiscoveryPhoneContactsResponse = {
  discovery: { id: string; fid: number; name: string | null; propertyName: string | null; ownerContactName?: string | null; sourcePhone: string | null; status: DiscoveryStatus };
  contacts: DiscoveryPhoneContacts;
  usingSourcePhone: boolean;
};
