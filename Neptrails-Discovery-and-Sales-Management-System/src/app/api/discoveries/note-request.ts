import { z } from "zod";

const noteFields = {
  noteType: z.string().max(200).nullable().optional(),
  content: z.string().min(1).max(50_000),
};

export const createDiscoveryNoteRequestSchema = z
  .object(noteFields)
  .strict();

export const updateDiscoveryNoteRequestSchema = z
  .object({
    noteType: noteFields.noteType,
    content: noteFields.content.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);
