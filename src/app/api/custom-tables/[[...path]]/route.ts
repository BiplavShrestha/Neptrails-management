import { CustomRelationType } from "@prisma/client";
import { z } from "zod";

import { prisma } from "@/lib/db/prisma";
import { authErrorResponse, noStoreJson } from "@/server/auth/api-response";
import { AuthError } from "@/server/auth/errors";
import { requireSameOrigin } from "@/server/auth/origin";
import { getAuthenticatedRequestUser } from "@/server/auth/request-user";
import { getCookieValue } from "@/server/auth/session";
import { SESSION_COOKIE_NAME } from "@/server/auth/config";
import { softDeleteEntity, type SoftDeleteTarget } from "@/server/deletion/recoverable-deletion";
import { confirmCustomImport, exportCustomCsv, inspectCustomImportHeaders, previewCustomImport, streamCustomCsv } from "@/server/custom-data/csv";
import { createCustomField, createCustomRecord, createCustomRelation, createCustomRelationValue, createCustomTable, getCustomRecord, getCustomTable, listCustomFields, listCustomRecords, listCustomRelations, listCustomRelationValues, listCustomTables, updateCustomField, updateCustomRecord, updateCustomRelation, updateCustomTable } from "@/server/custom-data/custom-data";
import { dataError } from "@/server/custom-data/validation";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Context = { params: Promise<{ path?: string[] }> };
const uuid = z.string().uuid();
const text = z.string().min(1).max(200);
const optionalDescription = z.string().max(10_000).nullable().optional();
const pagination = z.object({ page: z.coerce.number().int().min(1).max(100_000).default(1), search: z.string().max(200).optional() }).strict();
const recordPagination = pagination.extend({ filterKey: z.string().max(64).optional(), filterValue: z.string().max(10_000).optional() });
const tableCreate = z.object({ name: text, slug: text, description: optionalDescription }).strict();
const tableEdit = z.object({ name: text.optional(), description: optionalDescription, isActive: z.boolean().optional() }).strict();
const fieldCreate = z.object({ key: text, label: text, fieldType: z.string().min(1).max(30), description: optionalDescription, isRequired: z.boolean().optional(), isUnique: z.boolean().optional(), isSearchable: z.boolean().optional(), isFilterable: z.boolean().optional(), isVisible: z.boolean().optional(), sortOrder: z.number().int().min(-100_000).max(100_000).optional(), defaultValue: z.unknown().optional(), configuration: z.unknown().optional() }).strict();
const fieldEdit = fieldCreate.omit({ key: true, fieldType: true, isUnique: true }).partial().strict();
const relationCreate = z.object({ name: text, targetTableId: uuid, relationType: z.nativeEnum(CustomRelationType), description: optionalDescription }).strict();
const relationEdit = z.object({ name: text.optional(), description: optionalDescription, isActive: z.boolean().optional() }).strict();
const relationValueCreate = z.object({ sourceRecordId: uuid, targetRecordId: uuid }).strict();
const recordData = z.object({ data: z.record(z.string().max(64), z.unknown()) }).strict();
const importBody = z.object({ csv: z.string().max(2_000_000), mapping: z.record(z.string().max(10_000), z.string().max(64).nullable()) }).strict();
const importConfirmBody = importBody.extend({ previewToken: z.string().max(100) });

async function segments(context: Context) {
  const path = (await context.params).path ?? [];
  if (path.length > 5 || path.some((segment) => !segment || segment.length > 100)) throw dataError("Invalid Custom Data path.");
  if (path[0] && !uuid.safeParse(path[0]).success) throw dataError("Invalid Custom Table identifier.");
  if (path[2] && ["fields", "records", "relations"].includes(path[1] ?? "") && !uuid.safeParse(path[2]).success) throw dataError("Invalid Custom Data identifier.");
  return path;
}

async function body(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 2_200_000) throw dataError("Request is too large.");
  if (!request.body) throw dataError("Invalid JSON request.");
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let content = "";
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 2_200_000) throw dataError("Request is too large.");
      content += decoder.decode(chunk.value, { stream: true });
    }
    content += decoder.decode();
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  }
  try { return JSON.parse(content); } catch { throw dataError("Invalid JSON request."); }
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw dataError("Invalid Custom Data request.");
  return parsed.data;
}

export async function GET(request: Request, context: Context) {
  try {
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const path = await segments(context);
    const query = Object.fromEntries(new URL(request.url).searchParams.entries());
    if (path.length === 0) return noStoreJson(await listCustomTables(prisma, actor, parse(pagination, query)));
    const tableId = path[0]!;
    if (path.length === 1) return noStoreJson({ table: await getCustomTable(prisma, actor, tableId) });
    if (path.length === 2 && path[1] === "fields") return noStoreJson({ fields: await listCustomFields(prisma, actor, tableId) });
    if (path.length === 2 && path[1] === "records") return noStoreJson(await listCustomRecords(prisma, actor, tableId, parse(recordPagination, query)));
    if (path.length === 3 && path[1] === "records") return noStoreJson({ record: await getCustomRecord(prisma, actor, tableId, path[2]!) });
    if (path.length === 2 && path[1] === "relations") return noStoreJson({ relations: await listCustomRelations(prisma, actor, tableId) });
    if (path.length === 4 && path[1] === "relations" && path[3] === "values") return noStoreJson(await listCustomRelationValues(prisma, actor, tableId, path[2]!, parse(pagination, query).page));
    if (path.length === 2 && path[1] === "export") {
      const { filename, fields } = await exportCustomCsv(prisma, actor, tableId);
      const iterator = streamCustomCsv(prisma, tableId, fields);
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async pull(controller) {
          try {
            const next = await iterator.next();
            if (next.done) controller.close(); else controller.enqueue(encoder.encode(next.value));
          } catch (error) { controller.error(error); }
        },
        async cancel() { await iterator.return(undefined); },
      });
      return new Response(stream, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
    }
    throw dataError("Unknown Custom Data endpoint.");
  } catch (error) { return authErrorResponse(error); }
}

export async function POST(request: Request, context: Context) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const path = await segments(context);
    const value = await body(request);
    if (path.length === 0) return noStoreJson({ table: await createCustomTable(prisma, actor, parse(tableCreate, value)) }, 201);
    const tableId = path[0]!;
    if (path.length === 2 && path[1] === "fields") return noStoreJson({ field: await createCustomField(prisma, actor, tableId, parse(fieldCreate, value)) }, 201);
    if (path.length === 2 && path[1] === "records") return noStoreJson({ record: await createCustomRecord(prisma, actor, tableId, parse(recordData, value).data) }, 201);
    if (path.length === 2 && path[1] === "relations") {
      const input = parse(relationCreate, value);
      return noStoreJson({ relation: await createCustomRelation(prisma, actor, { ...input, sourceTableId: tableId }) }, 201);
    }
    if (path.length === 4 && path[1] === "relations" && path[3] === "values") {
      const input = parse(relationValueCreate, value);
      return noStoreJson({ value: await createCustomRelationValue(prisma, actor, tableId, path[2]!, input.sourceRecordId, input.targetRecordId) }, 201);
    }
    if (path.length === 3 && path[1] === "import" && path[2] === "headers") {
      const input = parse(z.object({ csv: z.string().max(2_000_000) }).strict(), value);
      return noStoreJson(await inspectCustomImportHeaders(prisma, actor, tableId, input.csv));
    }
    if (path.length === 3 && path[1] === "import" && (path[2] === "preview" || path[2] === "confirm")) {
      const input = path[2] === "confirm" ? parse(importConfirmBody, value) : parse(importBody, value);
      const sessionToken = getCookieValue(request.headers.get("cookie"), SESSION_COOKIE_NAME) ?? "";
      const result = path[2] === "preview"
        ? await previewCustomImport(prisma, actor, tableId, input.csv, input.mapping, sessionToken)
        : await confirmCustomImport(prisma, actor, tableId, input.csv, input.mapping, sessionToken, (input as z.infer<typeof importConfirmBody>).previewToken);
      return noStoreJson(result);
    }
    throw dataError("Unknown Custom Data endpoint.");
  } catch (error) { return authErrorResponse(error); }
}

export async function PATCH(request: Request, context: Context) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const path = await segments(context);
    const value = await body(request);
    if (path.length === 1) return noStoreJson({ table: await updateCustomTable(prisma, actor, path[0]!, parse(tableEdit, value)) });
    if (path.length === 3 && path[1] === "fields") return noStoreJson({ field: await updateCustomField(prisma, actor, path[0]!, path[2]!, parse(fieldEdit, value)) });
    if (path.length === 3 && path[1] === "records") return noStoreJson({ record: await updateCustomRecord(prisma, actor, path[0]!, path[2]!, parse(recordData, value).data) });
    if (path.length === 3 && path[1] === "relations") return noStoreJson({ relation: await updateCustomRelation(prisma, actor, path[0]!, path[2]!, parse(relationEdit, value)) });
    throw dataError("Unknown Custom Data endpoint.");
  } catch (error) { return authErrorResponse(error); }
}

export async function DELETE(request: Request, context: Context) {
  try {
    requireSameOrigin(request);
    const actor = await getAuthenticatedRequestUser(request, prisma);
    const path = await segments(context);
    let target: SoftDeleteTarget;
    if (path.length === 1) target = { entityType: "CustomTable", entityId: path[0]! };
    else if (path.length === 3 && path[1] === "fields") target = { entityType: "CustomField", entityId: path[2]!, tableId: path[0]! };
    else if (path.length === 3 && path[1] === "records") target = { entityType: "CustomRecord", entityId: path[2]!, tableId: path[0]! };
    else if (path.length === 3 && path[1] === "relations") {
      const relation = await prisma.customRelation.findFirst({ where: { id: path[2]!, deletedAt: null, OR: [{ sourceTableId: path[0]! }, { targetTableId: path[0]! }] }, select: { sourceTableId: true } });
      if (!relation) throw new AuthError("CUSTOM_RELATION_NOT_FOUND", "Custom Relation was not found.", 404);
      target = { entityType: "CustomRelation", entityId: path[2]!, tableId: relation.sourceTableId };
    }
    else if (path.length === 5 && path[1] === "relations" && path[3] === "values" && uuid.safeParse(path[4]).success) {
      const relation = await prisma.customRelation.findFirst({ where: { id: path[2]!, deletedAt: null, OR: [{ sourceTableId: path[0]! }, { targetTableId: path[0]! }] }, select: { id: true } });
      if (!relation) throw new AuthError("CUSTOM_RELATION_NOT_FOUND", "Custom Relation was not found.", 404);
      target = { entityType: "CustomRelationValue", entityId: path[4]!, relationId: relation.id };
    }
    else throw dataError("Unknown Custom Data endpoint.");
    return noStoreJson({ deletion: await softDeleteEntity(prisma, actor, target) });
  } catch (error) { return authErrorResponse(error); }
}
