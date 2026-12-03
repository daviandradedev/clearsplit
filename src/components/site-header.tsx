"use client";

import { useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import { Globe, LogIn, LogOut, Mail, Menu, User, X } from "lucide-react";
import { AuthUserChip, type HeaderUser } from "@/components/auth-user-chip";
import { BrandWordmark } from "@/components/brand-wordmark";
import { LanguageToggle, ThemeToggle, usePreferences } from "@/components/preferences";
import { authClient } from "@/lib/auth-client";
import { redirectToAuthLogin } from "@/lib/login-redirect";
import { CONTACT_URL, PORTFOLIO_URL } from "@/lib/site-links";

export function SiteHeader({ user }: { user: HeaderUser | null }) {
  const { language, t } = usePreferences();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const userLabel = user?.name?.trim() || user?.email || "";

  return (
    <>
      <header className="site-header">
        <div className="site-header-inner">
          <div className="site-header-row">
            <a
              href={PORTFOLIO_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`daviandrade.dev. ${t("opensInNewTab")}`}
              className="brand-lockup header-wordmark"
            >
              <BrandWordmark />
            </a>

            <Link href="/" className="project-brand">
              <span className="project-brand-initial">C</span>LEARSPLIT
            </Link>

            <div className="header-desktop-controls" role="group" aria-label={t("preferences")}>
              <a
                href={`${CONTACT_URL}?lang=${language}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${t("contact")}. ${t("opensInNewTab")}`}
                className="header-nav-link"
              >
                {t("contact")}
              </a>
              <LanguageToggle />
              <ThemeToggle />
              {user ? (
                <AuthUserChip user={user} />
              ) : (
                <button type="button" onClick={redirectToAuthLogin} className="header-nav-link">
                  {t("signIn")}
                </button>
              )}
            </div>

            <div className="header-mobile-controls">
              <button
                type="button"
                className="header-icon-btn"
                aria-label={menuOpen ? t("closeMenu") : t("openMenu")}
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((prev) => !prev)}
              >
                {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
      </header>

      {menuOpen ? (
        <div className="liquid-glass-overlay" role="dialog" aria-modal="true" aria-label="CLEARSPLIT">
          <button
            type="button"
            className="liquid-glass-backdrop"
            aria-label={t("closeMenu")}
            tabIndex={-1}
            onClick={() => setMenuOpen(false)}
          />
          <button
            type="button"
            className="liquid-glass-close"
            aria-label={t("closeMenu")}
            onClick={() => setMenuOpen(false)}
          >
            <X size={20} aria-hidden="true" />
          </button>

          <div className="liquid-glass-stack">
            <div className="liquid-glass-toggles-row" style={{ "--lg-i": 0 } as CSSProperties}>
              <LanguageToggle />
              <ThemeToggle />
            </div>

            <a
              href={`${CONTACT_URL}?lang=${language}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMenuOpen(false)}
              className="liquid-glass-pill"
              style={{ "--lg-i": 1 } as CSSProperties}
            >
              <span className="liquid-glass-icon" aria-hidden="true">
                <Mail size={15} />
              </span>
              <span className="liquid-glass-label">{t("contact")}</span>
            </a>

            <a
              href={PORTFOLIO_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setMenuOpen(false)}
              className="liquid-glass-pill"
              style={{ "--lg-i": 2 } as CSSProperties}
            >
              <span className="liquid-glass-icon" aria-hidden="true">
                <Globe size={15} />
              </span>
              <span className="liquid-glass-label">daviandrade.dev</span>
            </a>

            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    window.location.assign("/api/auth/handoff");
                  }}
                  className="liquid-glass-pill liquid-glass-section-gap"
                  style={{ "--lg-i": 3 } as CSSProperties}
                >
                  <span className="liquid-glass-icon" aria-hidden="true">
                    <User size={15} />
                  </span>
                  <span className="liquid-glass-label">{userLabel}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setMenuOpen(false);
                    await authClient.signOut();
                    window.location.reload();
                  }}
                  className="liquid-glass-pill"
                  style={{ "--lg-i": 4 } as CSSProperties}
                >
                  <span className="liquid-glass-icon" aria-hidden="true">
                    <LogOut size={15} />
                  </span>
                  <span className="liquid-glass-label">{t("signOut")}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  redirectToAuthLogin();
                }}
                className="liquid-glass-pill is-accent liquid-glass-section-gap"
                style={{ "--lg-i": 3 } as CSSProperties}
              >
                <span className="liquid-glass-icon" aria-hidden="true">
                  <LogIn size={15} />
                </span>
                <span className="liquid-glass-label">{t("signIn")}</span>
              </button>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
