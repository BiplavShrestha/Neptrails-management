import { CURRENT_DISCOVERY_STATUSES } from "@/lib/discovery-workflow";
import { z } from "zod";

const optionalText = (maximum: number) =>
  z.string().max(maximum).nullable().optional();
const optionalDateTime = z.iso.datetime({ offset: true }).nullable().optional();

const contactFields = {
  contactedAt: z.iso.datetime({ offset: true }),
  contactMode: z.string().min(1).max(200),
  contactNumber: optionalText(100),
  attemptState: optionalText(500),
  outcome: optionalText(500),
  purpose: optionalText(500),
  details: optionalText(20_000),
};

export const createContactLogRequestSchema = z
  .object({
    ...contactFields,
    status: z.enum(CURRENT_DISCOVERY_STATUSES).optional(),
    reason: z.string().max(10_000).nullable().optional(),
  })
  .strict()
  .refine((value) => value.status !== undefined || value.reason == null, {
    message: "A status is required when a transition reason is supplied.",
  });

export const updateContactLogRequestSchema = z
  .object({
    contactedAt: contactFields.contactedAt.optional(),
    contactMode: contactFields.contactMode.optional(),
    contactNumber: contactFields.contactNumber,
    attemptState: contactFields.attemptState,
    outcome: contactFields.outcome,
    purpose: contactFields.purpose,
    details: contactFields.details,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const taskFields = {
  title: z.string().min(1).max(500),
  description: optionalText(20_000),
  taskType: optionalText(200),
  assignedToId: z.string().uuid().nullable().optional(),
  dueAt: optionalDateTime,
};

export const createDiscoveryTaskRequestSchema = z
  .object(taskFields)
  .strict();

export const updateDiscoveryTaskRequestSchema = z
  .object({
    title: taskFields.title.optional(),
    description: taskFields.description,
    taskType: taskFields.taskType,
    assignedToId: taskFields.assignedToId,
    dueAt: taskFields.dueAt,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export const completeDiscoveryTaskRequestSchema = z
  .object({ completionNote: optionalText(20_000) })
  .strict();

export const cancelDiscoveryTaskRequestSchema = z.object({}).strict();
