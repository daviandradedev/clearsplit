"use client";

import { Mail } from "lucide-react";
import { BrandIcon } from "@daviandrade/ui";
import { usePreferences } from "@/components/preferences";
import { EMAIL_URL, GITHUB_URL, LINKEDIN_URL, PORTFOLIO_URL } from "@/lib/site-links";

export function SiteFooter() {
  const { t } = usePreferences();
  const year = new Date().getFullYear();

  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-grid">
          <p className="site-footer-copy">
            © {year} {t("footerCredit")}
          </p>
          <nav className="site-footer-links" aria-label={t("footerSocial")}>
            <a
              href={PORTFOLIO_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="daviandrade.dev"
              aria-label={`daviandrade.dev. ${t("opensInNewTab")}`}
              className="site-footer-home"
            >
              <BrandIcon size={16} />
              <span className="sr-only">daviandrade.dev</span>
            </a>
            <a
              href={LINKEDIN_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="LinkedIn"
              aria-label={`LinkedIn. ${t("opensInNewTab")}`}
              className="site-footer-linkedin"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
                <rect width="4" height="12" x="2" y="9" />
                <circle cx="4" cy="4" r="2" />
              </svg>
              <span className="sr-only">LinkedIn</span>
            </a>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="GitHub"
              aria-label={`GitHub. ${t("opensInNewTab")}`}
              className="site-footer-github"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4" />
                <path d="M9 18c-4.51 2-5-2-7-2" />
              </svg>
              <span className="sr-only">GitHub</span>
            </a>
            <a href={EMAIL_URL} className="site-footer-mail" title="E-mail">
              <Mail size={16} aria-hidden="true" />
              <span className="sr-only">E-mail</span>
            </a>
          </nav>
        </div>
      </div>
    </footer>
  );
}
