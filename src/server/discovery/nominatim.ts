import { createHash } from "node:crypto";

import { AuthError } from "@/server/auth/errors";

export const NOMINATIM_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1_000;
export const NOMINATIM_PUBLIC_WINDOW_MS = 60_000;
export const NOMINATIM_PUBLIC_WINDOW_LIMIT = 4;
export const NOMINATIM_MIN_INTERVAL_MS = 1_000;
export const NOMINATIM_TIMEOUT_MS = 15_000;
export const NOMINATIM_MAX_RESPONSE_BYTES = 1_048_576;

const DEFAULT_NOMINATIM_BASE_URL = "https://nominatim.openstreetmap.org/";
const NEPAL_COORDINATE_ENVELOPE = {
  south: 26,
  north: 31,
  west: 79,
  east: 89,
} as const;

const LOCALITY_KEYS = [
  "neighbourhood",
  "suburb",
  "quarter",
  "city_district",
  "hamlet",
  "village",
  "town",
  "city",
  "locality",
  "municipality",
  "county",
  "state_district",
  "state",
] as const;

const LOCALITY_TYPES = new Set<string>(LOCALITY_KEYS);
const CONTEXT_KEYS = [
  "city",
  "town",
  "village",
  "municipality",
  "county",
  "state_district",
  "state",
] as const;

export type DiscoveryCoordinates = {
  latitude: number;
  longitude: number;
};

export type NominatimLocality = {
  osmType: "NODE" | "WAY" | "RELATION" | null;
  osmId: string | null;
  name: string;
  nameNe: string | null;
  localityType: string;
  geographicContext: string;
  context: Record<string, string>;
  countryCode: "np";
};

export type NominatimAddress = {
  address: string;
  displayName: string;
};

export type NominatimConfig = {
  baseUrl: URL;
  userAgent: string;
  contactEmail: string | null;
  providerKey: string;
  isPublicService: boolean;
};

export class NominatimError extends Error {
  constructor(
    public readonly code:
      | "CONFIGURATION"
      | "RATE_LIMITED"
      | "TEMPORARY_UNAVAILABLE"
      | "INVALID_RESPONSE"
      | "NO_RESULT",
    message: string,
    public readonly retryAfterUntil: Date | null = null,
    public readonly httpStatus: number | null = null,
  ) {
    super(message);
    this.name = "NominatimError";
  }
}

export function getNominatimConfig(
  env: Record<string, string | undefined> = process.env,
): NominatimConfig {
  if (env.NOMINATIM_ENABLED !== "true") {
    throw new NominatimError(
      "CONFIGURATION",
      "Area detection is disabled until the administrator enables a configured Nominatim service.",
    );
  }

  const userAgent = env.NOMINATIM_USER_AGENT?.trim();
  if (
    !userAgent || userAgent.length > 300 ||
    !/^[A-Za-z][A-Za-z0-9._ -]{2,80}\/\d+(?:\.\d+){0,2}(?: \([^()\r\n]{3,200}\))?$/.test(userAgent)
  ) {
    throw new NominatimError(
      "CONFIGURATION",
      "Set NOMINATIM_USER_AGENT to an identifiable application name and version.",
    );
  }

  let baseUrl: URL;
  try {
    baseUrl = new URL(env.NOMINATIM_BASE_URL?.trim() || DEFAULT_NOMINATIM_BASE_URL);
  } catch {
    throw new NominatimError("CONFIGURATION", "NOMINATIM_BASE_URL must be a valid HTTPS URL.");
  }
  if (
    baseUrl.protocol !== "https:" ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.search ||
    baseUrl.hash
  ) {
    throw new NominatimError(
      "CONFIGURATION",
      "NOMINATIM_BASE_URL must be an HTTPS service URL without credentials or query parameters.",
    );
  }
  if (!baseUrl.pathname.endsWith("/")) baseUrl.pathname += "/";

  const emailValue = env.NOMINATIM_CONTACT_EMAIL?.trim() || "";
  const contactEmail = emailValue && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue)
    ? emailValue
    : null;
  if (emailValue && !contactEmail) {
    throw new NominatimError("CONFIGURATION", "NOMINATIM_CONTACT_EMAIL must be a valid email address.");
  }
  if (!contactEmail && !/\([^()\r\n]{3,200}\)$/.test(userAgent)) {
    throw new NominatimError("CONFIGURATION", "Provide an application contact email or contact details in the Nominatim User-Agent.");
  }

  const isPublicService = baseUrl.hostname.toLowerCase() === "nominatim.openstreetmap.org";
  return {
    baseUrl,
    userAgent,
    contactEmail,
    providerKey: createHash("sha256").update(baseUrl.origin + baseUrl.pathname).digest("hex"),
    isPublicService,
  };
}

export function coordinateFingerprint(coordinates: DiscoveryCoordinates): string {
  const latitude = normalizeCoordinate(coordinates.latitude);
  const longitude = normalizeCoordinate(coordinates.longitude);
  return createHash("sha256").update(`${latitude},${longitude}`).digest("hex");
}

export function normalizedCoordinatePair(
  coordinates: DiscoveryCoordinates,
): DiscoveryCoordinates {
  return {
    latitude: Number(normalizeCoordinate(coordinates.latitude)),
    longitude: Number(normalizeCoordinate(coordinates.longitude)),
  };
}

export function isWithinNepalCoordinateEnvelope(
  coordinates: DiscoveryCoordinates,
): boolean {
  return (
    coordinates.latitude >= NEPAL_COORDINATE_ENVELOPE.south &&
    coordinates.latitude <= NEPAL_COORDINATE_ENVELOPE.north &&
    coordinates.longitude >= NEPAL_COORDINATE_ENVELOPE.west &&
    coordinates.longitude <= NEPAL_COORDINATE_ENVELOPE.east
  );
}

export function parseNominatimLocality(value: unknown): NominatimLocality | null {
  const result = asRecord(value);
  const address = asRecord(result?.address);
  if (!result || !address || text(address.country_code)?.toLowerCase() !== "np") return null;

  const selected = LOCALITY_KEYS
    .map((key) => ({ key, value: text(address[key]) }))
    .find((item) => item.value);
  const fallback = parseNominatimAddress(value);
  const localityName = selected?.value ?? fallback?.address;
  if (!localityName || normalizeName(localityName) === normalizeName(text(address.country) ?? "Nepal")) return null;

  const addresstype = text(result.addresstype)?.toLowerCase();
  const nameDetails = asRecord(result.namedetails);
  const responseName = text(result.name);
  const englishName = text(nameDetails?.["name:en"]);
  const nepaliName = text(nameDetails?.["name:ne"]);
  // A road/building response still supplies a usable Area in its address.
  // Retain an OSM identity only when it identifies the selected place itself.
  const identifiesLocality = Boolean(selected && addresstype && LOCALITY_TYPES.has(addresstype) &&
    addresstype === selected.key && [responseName, englishName, nepaliName].some(
      (candidate) => candidate && normalizeName(candidate) === normalizeName(localityName),
    ));
  const parsedOsmType = parseOsmType(result.osm_type);
  const parsedOsmId = parseOsmId(result.osm_id);
  const hasIdentity = identifiesLocality && parsedOsmType && parsedOsmId;
  const osmType = hasIdentity ? parsedOsmType : null;
  const osmId = hasIdentity ? parsedOsmId : null;
  const localityType = selected?.key ?? "address";
  const name = identifiesLocality ? englishName ?? responseName ?? localityName : localityName;
  const nameNe = identifiesLocality ? nepaliName : null;

  const context: Record<string, string> = {};
  for (const key of CONTEXT_KEYS) {
    const contextValue = text(address[key]);
    if (contextValue && normalizeName(contextValue) !== normalizeName(localityName)) {
      context[key] = contextValue;
    }
  }
  const contextNames = [...new Set(Object.values(context))];
  return {
    osmType,
    osmId,
    name: name.slice(0, 200),
    nameNe: nameNe?.slice(0, 200) ?? null,
    localityType,
    geographicContext: contextNames.slice(0, 4).join(", ").slice(0, 500),
    context,
    countryCode: "np",
  };
}

export function localityIdentityKey(locality: NominatimLocality): string {
  const context = Object.entries(locality.context).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => [key, normalizeName(value)]);
  return createHash("sha256").update(JSON.stringify([
    "np", locality.localityType, normalizeName(locality.name), context,
  ])).digest("hex");
}

export function areaGeocodeCacheKey(config: NominatimConfig): string {
  return createHash("sha256").update(`${config.providerKey}:area-address-v2`).digest("hex");
}

export async function reverseGeocodeNepalLocality(
  config: NominatimConfig,
  coordinates: DiscoveryCoordinates,
  fetcher: typeof fetch = fetch,
): Promise<NominatimLocality | null> {
  if (!isWithinNepalCoordinateEnvelope(coordinates)) return null;

  const normalized = normalizedCoordinatePair(coordinates);
  const url = new URL("reverse", config.baseUrl);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("lat", String(normalized.latitude));
  url.searchParams.set("lon", String(normalized.longitude));
  url.searchParams.set("zoom", "18");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("namedetails", "1");
  url.searchParams.set("accept-language", "en,ne");
  if (config.contactEmail) url.searchParams.set("email", config.contactEmail);

  const body = await requestNominatimJson(config, url, fetcher);
  return parseNominatimLocality(body);
}

export function parseNominatimAddress(value: unknown): NominatimAddress | null {
  const result = asRecord(value);
  const addressParts = asRecord(result?.address);
  if (!result || !addressParts || text(addressParts.country_code)?.toLowerCase() !== "np") return null;
  const displayName = text(result.display_name)?.slice(0, 2_000);
  if (!displayName) return null;
  // Match the onboarding address field: omit the closest object and the
  // last two display-name segments, retaining the readable middle address.
  const parts = displayName.split(", ").map((part) => part.trim()).filter(Boolean);
  const cleaned = parts.length > 3 ? parts.slice(1, -2).join(", ") : displayName;
  return { address: (cleaned || displayName).slice(0, 2_000), displayName };
}

async function requestNominatimJson(
  config: NominatimConfig,
  url: URL,
  fetcher: typeof fetch,
): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), NOMINATIM_TIMEOUT_MS);
  try {
    const response = await fetcher(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": config.userAgent,
      },
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });

    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 429 || response.status === 503) {
        throw new NominatimError(
          "RATE_LIMITED",
          "Nominatim asked the application to pause reverse-geocoding requests.",
          parseRetryAfter(response.headers.get("retry-after")),
          response.status,
        );
      }
      if (response.status >= 500) {
        throw new NominatimError(
          "TEMPORARY_UNAVAILABLE",
          "Nominatim is temporarily unavailable.",
          null,
          response.status,
        );
      }
      throw new NominatimError(
        "INVALID_RESPONSE",
        "Nominatim rejected the reverse-geocoding request.",
        null,
        response.status,
      );
    }

    return await readBoundedJson(response);
  } catch (error) {
    if (error instanceof NominatimError) throw error;
    throw new NominatimError(
      controller.signal.aborted ? "TEMPORARY_UNAVAILABLE" : "TEMPORARY_UNAVAILABLE",
      controller.signal.aborted
        ? "Nominatim did not respond before the request timeout."
        : "Nominatim could not be reached.",
    );
  } finally {
    clearTimeout(timeout);
  }
}

export function parseRetryAfter(value: string | null, now = new Date()): Date | null {
  if (!value?.trim()) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds > 0) {
    return new Date(now.getTime() + Math.min(Math.ceil(seconds), 7 * 24 * 60 * 60) * 1_000);
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return null;
  return new Date(Math.min(Math.max(parsed, now.getTime()), now.getTime() + 7 * 24 * 60 * 60 * 1_000));
}

async function readBoundedJson(response: Response): Promise<unknown> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > NOMINATIM_MAX_RESPONSE_BYTES) {
    await response.body?.cancel();
    throw new NominatimError("INVALID_RESPONSE", "Nominatim returned an oversized response.");
  }

  if (!response.body) throw new NominatimError("INVALID_RESPONSE", "Nominatim returned an empty response.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > NOMINATIM_MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new NominatimError("INVALID_RESPONSE", "Nominatim returned an oversized response.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  try {
    const textBody = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
    return JSON.parse(textBody) as unknown;
  } catch {
    throw new NominatimError("INVALID_RESPONSE", "Nominatim returned an invalid JSON response.");
  }
}

function normalizeCoordinate(value: number): string {
  if (!Number.isFinite(value)) {
    throw new AuthError("INVALID_COORDINATES", "Coordinates must be finite numbers.", 400);
  }
  return value.toFixed(6);
}

function parseOsmType(value: unknown): NominatimLocality["osmType"] | null {
  switch (text(value)?.toLowerCase()) {
    case "node": return "NODE";
    case "way": return "WAY";
    case "relation": return "RELATION";
    default: return null;
  }
}

function parseOsmId(value: unknown): string | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  if (typeof value === "string" && /^[1-9]\d{0,18}$/.test(value)) return value;
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const result = String(value).trim();
  return result || null;
}

function normalizeName(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase("en").replace(/\s+/g, " ");
}
