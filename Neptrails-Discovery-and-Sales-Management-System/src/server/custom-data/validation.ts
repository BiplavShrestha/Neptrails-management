import { AuthError } from "@/server/auth/errors";

export const FIELD_TYPES = [
  "TEXT", "LONG_TEXT", "INTEGER", "DECIMAL", "BOOLEAN", "DATE", "DATETIME",
  "PHONE", "EMAIL", "URL", "SELECT", "MULTI_SELECT",
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export type FieldDefinition = {
  key: string;
  label: string;
  fieldType: string;
  isRequired: boolean;
  isUnique: boolean;
  defaultValue: unknown;
  configuration: unknown;
  deletedAt: Date | null;
};

export type FieldConfiguration = {
  options?: string[];
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
};

const KEY_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const MAX_RECORD_BYTES = 50_000;

export function dataError(message: string, code: "VALIDATION_ERROR" | "INVALID_CUSTOM_RECORD" = "VALIDATION_ERROR") {
  return new AuthError(code, message, 400);
}

export function normalizeKey(value: string, label = "Key") {
  const key = value.trim().toLowerCase();
  if (!KEY_PATTERN.test(key)) throw dataError(`${label} must start with a letter and use only lowercase letters, digits, or underscores (64 characters maximum).`);
  return key;
}

export function validateFieldConfiguration(fieldType: string, value: unknown): FieldConfiguration {
  if (!FIELD_TYPES.includes(fieldType as FieldType)) throw dataError("Unsupported Custom Field type.");
  if (value === null || value === undefined) return {};
  if (!isPlainObject(value) || Object.keys(value).length > 4) throw dataError("Invalid field configuration.");
  const allowed = fieldType === "SELECT" || fieldType === "MULTI_SELECT"
    ? ["options"]
    : ["TEXT", "LONG_TEXT", "PHONE", "EMAIL", "URL"].includes(fieldType)
      ? ["minLength", "maxLength"]
      : ["INTEGER", "DECIMAL"].includes(fieldType) ? ["min", "max"] : [];
  if (Object.keys(value).some((key) => !allowed.includes(key))) throw dataError("Configuration keys do not match the field type.");
  const config = value as FieldConfiguration;
  if ("options" in value) {
    if (!Array.isArray(config.options) || config.options.length < 1 || config.options.length > 100 ||
      config.options.some((item) => typeof item !== "string" || !item.trim() || item.length > 200) ||
      new Set(config.options).size !== config.options.length) throw dataError("Select options must be 1–100 distinct nonempty strings of at most 200 characters.");
  }
  for (const key of ["minLength", "maxLength", "min", "max"] as const) {
    const number = config[key];
    if (number !== undefined && (typeof number !== "number" || !Number.isFinite(number) ||
      ((key === "minLength" || key === "maxLength") && (!Number.isInteger(number) || number < 0 || number > 10_000)))) {
      throw dataError("Invalid field configuration limit.");
    }
  }
  if (config.minLength !== undefined && config.maxLength !== undefined && config.minLength > config.maxLength) throw dataError("Minimum length exceeds maximum length.");
  if (config.min !== undefined && config.max !== undefined && config.min > config.max) throw dataError("Minimum value exceeds maximum value.");
  return config;
}

export function validateCustomRecord(
  fields: readonly FieldDefinition[],
  submitted: unknown,
  mode: "create" | "edit",
  existingData: unknown = {},
): Record<string, unknown> {
  if (!isPlainObject(submitted) || JSON.stringify(submitted).length > MAX_RECORD_BYTES) throw dataError("Record data must be a bounded JSON object.", "INVALID_CUSTOM_RECORD");
  if (Object.keys(submitted).length > 100) throw dataError("Record has too many fields.", "INVALID_CUSTOM_RECORD");
  const active = new Map(fields.filter((field) => !field.deletedAt).map((field) => [field.key, field]));
  for (const key of Object.keys(submitted)) {
    if (!active.has(key)) throw dataError(`Unknown or deleted field: ${key}.`, "INVALID_CUSTOM_RECORD");
  }
  const original = isPlainObject(existingData) ? existingData : {};
  const result: Record<string, unknown> = mode === "edit" ? { ...original } : {};
  for (const field of active.values()) {
    const supplied = Object.hasOwn(submitted, field.key);
    let value = supplied ? submitted[field.key] : mode === "create" ? field.defaultValue : undefined;
    if (supplied && (value === null || value === "")) value = null;
    if (value === undefined && mode === "edit") continue;
    if (value === null || value === undefined) {
      if (field.isRequired && (mode === "create" || supplied)) throw dataError(`${field.label} is required.`, "INVALID_CUSTOM_RECORD");
      if (supplied || mode === "create") result[field.key] = null;
      continue;
    }
    result[field.key] = validateFieldValue(field, value);
  }
  if (JSON.stringify(result).length > MAX_RECORD_BYTES) throw dataError("Record data exceeds the size limit.", "INVALID_CUSTOM_RECORD");
  return result;
}

export function validateFieldValue(field: Pick<FieldDefinition, "label" | "fieldType" | "configuration">, value: unknown): unknown {
  const config = validateFieldConfiguration(field.fieldType, field.configuration);
  const invalid = () => dataError(`${field.label} has an invalid value.`, "INVALID_CUSTOM_RECORD");
  if (field.fieldType === "BOOLEAN") {
    if (typeof value !== "boolean") throw invalid();
    return value;
  }
  if (field.fieldType === "INTEGER" || field.fieldType === "DECIMAL") {
    if (typeof value !== "number" || !Number.isFinite(value) ||
      (field.fieldType === "INTEGER" && !Number.isInteger(value)) ||
      (config.min !== undefined && value < config.min) ||
      (config.max !== undefined && value > config.max)) throw invalid();
    return value;
  }
  if (field.fieldType === "MULTI_SELECT") {
    if (!Array.isArray(value) || value.length > 100 || new Set(value).size !== value.length ||
      value.some((item) => typeof item !== "string" || !config.options?.includes(item))) throw invalid();
    return value;
  }
  if (typeof value !== "string") throw invalid();
  if (value.length > 10_000 || (config.minLength !== undefined && value.length < config.minLength) ||
    (config.maxLength !== undefined && value.length > config.maxLength)) throw invalid();
  if (field.fieldType === "TEXT" && value.length > 2_000) throw invalid();
  if (field.fieldType === "SELECT" && !config.options?.includes(value)) throw invalid();
  if (field.fieldType === "DATE" && !isIsoDate(value)) throw invalid();
  if (field.fieldType === "DATETIME" && (!/^\d{4}-\d{2}-\d{2}T/.test(value) || Number.isNaN(Date.parse(value)) || !/(Z|[+-]\d{2}:\d{2})$/.test(value))) throw invalid();
  if (field.fieldType === "EMAIL" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw invalid();
  if (field.fieldType === "PHONE" && !/^\+?[0-9 ()-]{3,30}$/.test(value)) throw invalid();
  if (field.fieldType === "URL") {
    try { const url = new URL(value); if (!(["http:", "https:"].includes(url.protocol))) throw invalid(); }
    catch { throw invalid(); }
  }
  return value;
}

export function parseCsvFieldValue(field: FieldDefinition, text: string): unknown {
  if (text === "") return null;
  if (field.fieldType === "BOOLEAN") {
    if (text.toLowerCase() === "true") return true;
    if (text.toLowerCase() === "false") return false;
    return text;
  }
  if (field.fieldType === "INTEGER" || field.fieldType === "DECIMAL") return Number(text);
  if (field.fieldType === "MULTI_SELECT") {
    try { return JSON.parse(text); } catch { return text; }
  }
  return text;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
