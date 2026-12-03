"use client";

import { authHubUrlForHost } from "@/lib/auth-public";

export function redirectToAuthLogin() {
  const host = typeof window !== "undefined" ? window.location.host : undefined;
  const hub = authHubUrlForHost(host);
  const callbackURL = typeof window !== "undefined" ? window.location.href : "";
  const url = new URL("/", hub);
  if (callbackURL) url.searchParams.set("callbackURL", callbackURL);
  window.location.assign(url.toString());
}
