import type { Language } from "@/lib/i18n";

export type Theme = "light" | "dark";

export function parseLanguage(value: string | undefined | null): Language | null {
  if (!value) return null;
  const lower = value.toLowerCase();
  if (lower.startsWith("pt")) return "pt";
  if (lower.startsWith("en")) return "en";
  return null;
}

export function parseTheme(value: string | undefined | null): Theme | null {
  if (value === "light" || value === "dark") return value;
  return null;
}

export function cookieDomainAttribute(): string {
  if (typeof window === "undefined") return "";
  const host = window.location.hostname.toLowerCase();
  if (host === "daviandrade.dev" || host.endsWith(".daviandrade.dev")) {
    return "; domain=.daviandrade.dev";
  }
  return "";
}

export function writePreferenceCookie(name: "language" | "theme", value: string) {
  if (typeof document === "undefined") return;
  const maxAge = 60 * 60 * 24 * 365;
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax${cookieDomainAttribute()}`;
}
