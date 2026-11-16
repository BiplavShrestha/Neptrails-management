import readline from "node:readline";
import { createInterface } from "node:readline/promises";

import { PrismaClient } from "@prisma/client";

import {
  BootstrapAdminError,
  checkSuperAdminBootstrapAvailability,
  createInitialSuperAdmin,
  getSafeBootstrapErrorDiagnostic,
} from "../src/server/auth/bootstrap-super-admin";

class PromptCancelledError extends Error {
  constructor() {
    super("Bootstrap cancelled. No account was created.");
    this.name = "PromptCancelledError";
  }
}

async function promptLine(label: string): Promise<string> {
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    return await prompt.question(label);
  } finally {
    prompt.close();
  }
}

async function promptHidden(label: string): Promise<string> {
  const input = process.stdin;
  const output = process.stdout;

  if (!input.isTTY || !output.isTTY || typeof input.setRawMode !== "function") {
    throw new BootstrapAdminError(
      "Bootstrap requires an interactive terminal with hidden password input.",
      "INTERACTIVE_TERMINAL_REQUIRED",
    );
  }

  readline.emitKeypressEvents(input);
  output.write(label);

  return new Promise<string>((resolve, reject) => {
    let value = "";
    const wasRaw = Boolean(input.isRaw);

    const cleanup = () => {
      input.off("keypress", onKeypress);
      input.setRawMode(wasRaw);
      if (!wasRaw) {
        input.pause();
      }
    };

    const finish = (result: string) => {
      cleanup();
      output.write("\n");
      resolve(result);
    };

    const cancel = () => {
      cleanup();
      output.write("\n");
      reject(new PromptCancelledError());
    };

    function onKeypress(
      text: string,
      key: { ctrl?: boolean; meta?: boolean; name?: string },
    ) {
      if ((key.ctrl && key.name === "c") || key.name === "escape") {
        cancel();
        return;
      }

      if (key.name === "return" || key.name === "enter") {
        finish(value);
        return;
      }

      if (key.name === "backspace") {
        if (value.length > 0) {
          value = value.slice(0, -1);
          output.write("\b \b");
        }
        return;
      }

      if (key.ctrl || key.meta || key.name === "tab") {
        return;
      }

      if (text) {
        value += text;
        output.write("*".repeat([...text].length));
      }
    }

    input.setRawMode(true);
    input.resume();
    input.on("keypress", onKeypress);
  });
}

async function main(): Promise<void> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new BootstrapAdminError(
      "Bootstrap requires an interactive terminal.",
      "INTERACTIVE_TERMINAL_REQUIRED",
    );
  }

  const prisma = new PrismaClient();

  try {
    await checkSuperAdminBootstrapAvailability(prisma);

    const name = await promptLine("Name: ");
    const email = await promptLine("Email: ");
    const password = await promptHidden("Password: ");
    const confirmPassword = await promptHidden("Confirm Password: ");

    const result = await createInitialSuperAdmin(prisma, {
      name,
      email,
      password,
      confirmPassword,
    });

    process.stdout.write(
      `Super Admin created successfully.\nEmail: ${result.email}\n`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  if (error instanceof PromptCancelledError) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
    return;
  }

  const diagnostic = getSafeBootstrapErrorDiagnostic(error);
  const lines = [
    "Bootstrap failed.",
    `Error type: ${diagnostic.errorType}`,
    diagnostic.applicationCode
      ? `Application code: ${diagnostic.applicationCode}`
      : undefined,
    diagnostic.prismaCode ? `Prisma code: ${diagnostic.prismaCode}` : undefined,
    `Message: ${diagnostic.message}`,
  ].filter((line): line is string => Boolean(line));

  process.stderr.write(`${lines.join("\n")}\n`);
  process.exitCode = 1;
});
