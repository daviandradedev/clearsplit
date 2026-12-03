export const PROD_APP_URL = "https://clearsplit.daviandrade.dev";
export const PROD_AUTH_HUB_URL = "https://auth.daviandrade.dev";
export const LOCAL_APP_URL = "http://localhost:3400";
export const LOCAL_AUTH_HUB_URL = "http://localhost:3100";

function cleanUrl(value: string | undefined) {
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

export function isLocalHost(host?: string | null) {
  if (!host) return false;
  const normalized = host.toLowerCase();
  return normalized.startsWith("localhost") || normalized.startsWith("127.0.0.1");
}

export function appBaseUrlForHost(host?: string | null) {
  if (host) {
    if (isLocalHost(host)) return `http://${host}`;
    if (host.toLowerCase().endsWith(".daviandrade.dev")) return `https://${host}`;
  }
  const configured = cleanUrl(process.env.NEXT_PUBLIC_APP_URL);
  if (configured && !(process.env.NODE_ENV === "production" && configured.includes("localhost"))) {
    return configured.replace(/\/$/, "");
  }
  return process.env.NODE_ENV === "production" ? PROD_APP_URL : LOCAL_APP_URL;
}

export function authHubUrlForHost(host?: string | null) {
  if (host && isLocalHost(host)) {
    return cleanUrl(process.env.NEXT_PUBLIC_AUTH_URL).replace(/\/$/, "") || LOCAL_AUTH_HUB_URL;
  }
  const configured = cleanUrl(process.env.NEXT_PUBLIC_AUTH_URL);
  if (configured && !(process.env.NODE_ENV === "production" && configured.includes("localhost"))) {
    return configured.replace(/\/$/, "");
  }
  return process.env.NODE_ENV === "production" ? PROD_AUTH_HUB_URL : LOCAL_AUTH_HUB_URL;
}

export function sanitizeRelativeNextPath(raw: string | null | undefined, fallback = "/") {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed, "https://clearsplit.daviandrade.dev");
    if (parsed.origin !== "https://clearsplit.daviandrade.dev") return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
