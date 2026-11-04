import { z } from "zod";
import { transcriptionLanguageSchema, type GroqTranscriptionConfig, type TranscriptionLanguage } from "@/lib/contact-call-contract";
import { AuthError } from "@/server/auth/errors";
import { readBoundedBody } from "./request";

// Fixed provider/model: no paid fallback, redirects, or automatic retries.
export const GROQ_TRANSCRIPTION_MODEL = "whisper-large-v3";
export const GROQ_MAX_AUDIO_BYTES = 25_000_000;
export const GROQ_TIMEOUT_MS = 90_000;
export const TRANSCRIPTION_LEASE_MS = 120_000;
export const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/audio/transcriptions";

export function groqTranscriptionConfig(env: Record<string, string | undefined> = process.env): GroqTranscriptionConfig {
  const reason = env.GROQ_FREE_PLAN_CONFIRMED !== "true"
    ? "Disabled until the administrator confirms this key belongs to a Groq Free Plan account."
    : !env.GROQ_API_KEY?.trim()
      ? "A server-side GROQ_API_KEY is required. Never paste the key into this page or chat."
      : "Groq Free Plan confirmed by administrator. No automatic retry or paid fallback.";
  return { enabled: env.GROQ_FREE_PLAN_CONFIRMED === "true" && Boolean(env.GROQ_API_KEY?.trim()), reason, model: GROQ_TRANSCRIPTION_MODEL, maxAudioBytes: GROQ_MAX_AUDIO_BYTES };
}

export const TRANSCRIPTION_ERRORS: Record<string, string> = {
  RATE_LIMITED: "Groq's free quota is currently unavailable. No paid fallback was used. Wait until the retry time, then try manually.",
  CONFIGURATION: "Groq rejected the key or access. Ask the administrator to check the Free Plan account and model permissions.",
  INVALID_AUDIO: "Groq could not process this audio. Try a supported, shorter recording under 25 MB.",
  INVALID_RESPONSE: "Groq returned no usable transcript. Listen to the recording before deciding whether to retry.",
  LANGUAGE_MISMATCH: "Groq returned a different language from the one selected. Choose Nepali or English to match the recording, then retry manually.",
  TIMEOUT: "The transcription request timed out. It was not automatically retried. Groq may have processed the audio already.",
  PROVIDER_ERROR: "Groq transcription was unavailable. No automatic retry or paid fallback was used.",
};
export class GroqTranscriptionError extends Error {
  constructor(public readonly code: keyof typeof TRANSCRIPTION_ERRORS, public readonly retryAfterSeconds = 0) {
    super(TRANSCRIPTION_ERRORS[code]);
  }
}
const responseSchema = z.object({ text: z.string().trim().min(1).max(150_000), language: z.string().trim().min(1).max(100).optional() });
export type GroqTranscript = z.infer<typeof responseSchema>;

export async function transcribeWithGroq(
  audio: { bytes: Buffer; mime: string; extension: string },
  language: TranscriptionLanguage,
  fetcher: typeof fetch = fetch,
): Promise<GroqTranscript> {
  const config = groqTranscriptionConfig();
  if (!config.enabled) throw new AuthError("CONTACT_CALL_TRANSCRIPTION_UNAVAILABLE", config.reason, 503);
  if (!transcriptionLanguageSchema.safeParse(language).success) throw new AuthError("VALIDATION_ERROR", "Select Nepali or English as the recording language.", 400);
  if (!audio.bytes.length || audio.bytes.length > GROQ_MAX_AUDIO_BYTES) throw new AuthError("VALIDATION_ERROR", "Groq free transcription accepts recordings up to 25 MB. The original upload is preserved.", 413);
  const body = new FormData();
  body.set("file", new File([new Uint8Array(audio.bytes)], `recording.${audio.extension}`, { type: audio.mime }));
  body.set("model", GROQ_TRANSCRIPTION_MODEL);
  body.set("response_format", "verbose_json");
  body.set("temperature", "0");
  body.set("language", language);
  // Do not send contact identities, filenames, Discovery values, or prompts.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GROQ_TIMEOUT_MS);
  try {
    const response = await fetcher(GROQ_ENDPOINT, {
      method: "POST", headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY!.trim()}` }, body,
      signal: controller.signal, redirect: "error", cache: "no-store",
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 429) {
        const seconds = Number(response.headers.get("retry-after"));
        throw new GroqTranscriptionError("RATE_LIMITED", Number.isFinite(seconds) && seconds > 0 ? Math.min(Math.ceil(seconds), 86_400) : 60);
      }
      if ([401, 403].includes(response.status)) throw new GroqTranscriptionError("CONFIGURATION");
      if ([400, 413, 422].includes(response.status)) throw new GroqTranscriptionError("INVALID_AUDIO");
      throw new GroqTranscriptionError("PROVIDER_ERROR");
    }
    let transcript: GroqTranscript;
    try {
      const bytes = await readBoundedBody(response, 2_097_152);
      transcript = responseSchema.parse(JSON.parse(bytes.toString("utf8")));
    } catch {
      if (controller.signal.aborted) throw new GroqTranscriptionError("TIMEOUT");
      throw new GroqTranscriptionError("INVALID_RESPONSE");
    }
    const reportedLanguage = transcript.language?.toLowerCase();
    const expectedLanguages = language === "ne" ? ["ne", "nepali"] : ["en", "english"];
    if (reportedLanguage && !expectedLanguages.includes(reportedLanguage)) throw new GroqTranscriptionError("LANGUAGE_MISMATCH");
    return transcript;
  } catch (error) {
    if (error instanceof GroqTranscriptionError) throw error;
    throw new GroqTranscriptionError(controller.signal.aborted ? "TIMEOUT" : "PROVIDER_ERROR");
  } finally { clearTimeout(timeout); }
}
