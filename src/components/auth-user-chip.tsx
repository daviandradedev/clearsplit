"use client";

import Image from "next/image";
import { LogOut } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { usePreferences } from "@/components/preferences";

export type HeaderUser = {
  email: string;
  name: string;
  image?: string | null;
};

function initialsFromName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]!.charAt(0)}${parts[1]!.charAt(0)}`.toUpperCase();
}

export function AuthUserChip({ user }: { user: HeaderUser }) {
  const { t } = usePreferences();
  const label = user.name?.trim() || user.email;

  return (
    <div className="header-account-menu">
      <button
        type="button"
        onClick={() => {
          window.location.assign("/api/auth/handoff");
        }}
        className="header-account-chip"
        title={t("profile")}
        aria-label={`${label}. ${t("profile")}`}
      >
        <span aria-hidden="true" className="header-account-avatar">
          {user.image ? (
            <Image src={user.image} alt="" width={28} height={28} className="h-full w-full object-cover" />
          ) : (
            initialsFromName(label)
          )}
        </span>
        <span className="header-account-name">{label}</span>
      </button>
      <div className="header-account-dropdown">
        <button
          type="button"
          onClick={async () => {
            await authClient.signOut();
            window.location.reload();
          }}
          className="header-account-signout"
          aria-label={t("signOut")}
        >
          <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t("signOut")}</span>
        </button>
      </div>
    </div>
  );
}
