import assert from "node:assert/strict";
import test from "node:test";

import { AuthError } from "./errors";
import { requireSameOrigin } from "./origin";

const ENV_KEYS = [
  "NEXT_PUBLIC_APP_URL",
  "VERCEL_ENV",
  "VERCEL_URL",
  "VERCEL_BRANCH_URL",
] as const;

type OriginEnv = Partial<Record<(typeof ENV_KEYS)[number], string>>;

function withOriginEnv(values: OriginEnv, run: () => void): void {
  const previous = ENV_KEYS.map((key) => process.env[key]);

  try {
    for (const key of ENV_KEYS) {
      const value = values[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    run();
  } finally {
    ENV_KEYS.forEach((key, index) => {
      const value = previous[index];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
  }
}

function post(url: string, origin?: string): Request {
  return new Request(`${url}/api/auth/login`, {
    method: "POST",
    headers: origin === undefined ? undefined : { origin },
  });
}

function assertNotAuthorized(request: Request): void {
  assert.throws(
    () => requireSameOrigin(request),
    (error: unknown) =>
      error instanceof AuthError &&
      error.code === "NOT_AUTHORIZED" &&
      error.status === 403,
  );
}

test("Preview accepts exact deployment and branch origins despite a Production URL", () => {
  const deployment = "https://discovery-abc123.vercel.app";
  const branch = "https://discovery-git-preview.vercel.app";

  withOriginEnv(
    {
      NEXT_PUBLIC_APP_URL: "https://discovery.example",
      VERCEL_ENV: "preview",
      VERCEL_URL: new URL(deployment).host,
      VERCEL_BRANCH_URL: new URL(branch).host,
    },
    () => {
      assert.doesNotThrow(() => requireSameOrigin(post(deployment, deployment)));
      assert.doesNotThrow(() => requireSameOrigin(post(branch, branch)));

      assertNotAuthorized(post(deployment, branch));
      assertNotAuthorized(post(deployment, "https://discovery.example"));
      assertNotAuthorized(post("https://another-preview.vercel.app", "https://another-preview.vercel.app"));
      assertNotAuthorized(post(deployment, "https://attacker.example"));
      assertNotAuthorized(post(deployment));
      assertNotAuthorized(post(deployment, "null"));
      assertNotAuthorized(post(deployment, "not a valid URL"));
    },
  );
});

test("Preview fails closed without trusted Vercel hostnames", () => {
  withOriginEnv(
    {
      NEXT_PUBLIC_APP_URL: "https://discovery.example",
      VERCEL_ENV: "preview",
    },
    () => {
      assertNotAuthorized(post("https://discovery.example", "https://discovery.example"));
    },
  );
});

test("Preview ignores malformed Vercel hostnames", () => {
  withOriginEnv(
    {
      VERCEL_ENV: "preview",
      VERCEL_URL: "deployment.vercel.app@attacker.example",
    },
    () => {
      assertNotAuthorized(post("https://attacker.example", "https://attacker.example"));
    },
  );
});

test("Production keeps the configured origin and rejects Preview origins", () => {
  const production = "https://discovery.example";
  const preview = "https://discovery-abc123.vercel.app";

  withOriginEnv(
    {
      NEXT_PUBLIC_APP_URL: production,
      VERCEL_ENV: "production",
      VERCEL_URL: new URL(preview).host,
    },
    () => {
      assert.doesNotThrow(() => requireSameOrigin(post(production, production)));
      assertNotAuthorized(post(preview, preview));
    },
  );
});

test("Local requests use the request origin when no URL is configured", () => {
  withOriginEnv({}, () => {
    const local = "http://localhost:3000";
    assert.doesNotThrow(() => requireSameOrigin(post(local, local)));
    assertNotAuthorized(post(local, "https://attacker.example"));
  });
});
