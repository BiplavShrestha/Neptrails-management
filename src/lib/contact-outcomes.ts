export const NO_ANSWER_ATTEMPT_STATE = "No Answer";
export const WRONG_NUMBER_OUTCOME = "Wrong Number";

export const CONTACT_ATTEMPT_STATES = [
  "Reached",
  NO_ANSWER_ATTEMPT_STATE,
  "Busy",
  "Voicemail",
  "Failed",
] as const;

export const CONTACT_OUTCOMES = [
  "Interested",
  "Follow Up",
  WRONG_NUMBER_OUTCOME,
  "Not Interested",
  "Information Collected",
] as const;

export function normalizeContactNumberKey(value: string): string {
  return value.replace(/\D/g, "").replace(/^00/, "");
}

export function isCanonicalContactValue(
  value: string | null | undefined,
  expected: string,
): boolean {
  return value?.trim().toLocaleLowerCase() === expected.toLocaleLowerCase();
}
