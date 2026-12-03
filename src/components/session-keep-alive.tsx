"use client";

import { useEffect } from "react";
import { authClient } from "@/lib/auth-client";

const LAST_REFRESH_KEY = "clearsplit:last-session-refresh";
const DAY_MS = 24 * 60 * 60 * 1000;

export function SessionKeepAlive({ signedIn }: { signedIn: boolean }) {
  useEffect(() => {
    if (!signedIn) return;
    const last = Number(window.localStorage.getItem(LAST_REFRESH_KEY) ?? "0");
    if (Date.now() - last < DAY_MS) return;
    window.localStorage.setItem(LAST_REFRESH_KEY, String(Date.now()));
    void authClient.getSession();
  }, [signedIn]);

  return null;
}
