import { Pool } from "pg";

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

const globalForPools = globalThis as typeof globalThis & {
  __clearSplitAuthPool?: Pool;
  __clearSplitAppPool?: Pool;
};

export function getAuthPool() {
  const connectionString = cleanEnv(process.env.AUTH_DATABASE_URL);
  if (!connectionString) return null;
  if (!globalForPools.__clearSplitAuthPool) {
    globalForPools.__clearSplitAuthPool = new Pool({
      connectionString,
      max: 5,
      connectionTimeoutMillis: 10000,
    });
  }
  return globalForPools.__clearSplitAuthPool;
}

export function getAppPool() {
  const connectionString = cleanEnv(process.env.DATABASE_URL);
  if (!connectionString) return null;
  if (!globalForPools.__clearSplitAppPool) {
    globalForPools.__clearSplitAppPool = new Pool({
      connectionString,
      max: 10,
      connectionTimeoutMillis: 10000,
    });
  }
  return globalForPools.__clearSplitAppPool;
}
