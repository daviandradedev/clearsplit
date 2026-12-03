import { betterAuth } from "better-auth";
import { bearer, oneTimeToken } from "better-auth/plugins";
import type { Pool } from "pg";
import { appBaseUrlForHost, authHubUrlForHost } from "@/lib/auth-public";
import { getAuthPool } from "@/lib/db";

function cleanEnv(value: string | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return "";
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseOrigins(value: string | undefined) {
  return cleanEnv(value)
    .split(",")
    .map((origin) => cleanEnv(origin))
    .filter(Boolean);
}

function createAuth(pool: Pool) {
  const cookieDomain = cleanEnv(process.env.BETTER_AUTH_COOKIE_DOMAIN);
  const secret = cleanEnv(process.env.BETTER_AUTH_SECRET);
  const appUrl = appBaseUrlForHost();
  const authHubUrl = authHubUrlForHost();
  const trustedOrigins = Array.from(
    new Set([authHubUrl, appUrl, ...parseOrigins(process.env.BETTER_AUTH_TRUSTED_ORIGINS)]),
  );

  return betterAuth({
    database: pool,
    secret,
    baseURL: appUrl,
    trustedOrigins,
    advanced: cookieDomain
      ? {
          crossSubDomainCookies: {
            enabled: true,
            domain: cookieDomain,
          },
        }
      : undefined,
    session: {
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
    },
    account: {
      additionalFields: {
        issuer: {
          type: "string",
          required: false,
          defaultValue: "credential",
          input: false,
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
    },
    plugins: [bearer(), oneTimeToken()],
  });
}

const globalForAuth = globalThis as typeof globalThis & {
  __clearSplitAuth?: ReturnType<typeof createAuth>;
};

export function getAuth() {
  if (!cleanEnv(process.env.BETTER_AUTH_SECRET) || !cleanEnv(process.env.AUTH_DATABASE_URL)) {
    return null;
  }
  if (globalForAuth.__clearSplitAuth) return globalForAuth.__clearSplitAuth;
  const pool = getAuthPool();
  if (!pool) return null;
  const auth = createAuth(pool);
  globalForAuth.__clearSplitAuth = auth;
  return auth;
}
