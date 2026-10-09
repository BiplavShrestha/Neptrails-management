const BASIC_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class EmailValidationError extends Error {
  constructor() {
    super("Enter a valid email address.");
    this.name = "EmailValidationError";
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function validateEmail(email: string): string {
  const normalizedEmail = normalizeEmail(email);

  if (!normalizedEmail || !BASIC_EMAIL_PATTERN.test(normalizedEmail)) {
    throw new EmailValidationError();
  }

  return normalizedEmail;
}
