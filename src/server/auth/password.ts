import { argon2id, hash, verify } from "argon2";

export const MIN_PASSWORD_LENGTH = 12;

export class PasswordValidationError extends Error {
  constructor() {
    super(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
    this.name = "PasswordValidationError";
  }
}

export function validatePassword(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new PasswordValidationError();
  }
}

export async function hashPassword(password: string): Promise<string> {
  validatePassword(password);

  return hash(password, {
    type: argon2id,
  });
}

export async function verifyPassword(
  passwordHash: string,
  password: string,
): Promise<boolean> {
  if (!passwordHash || !password) {
    return false;
  }

  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}
