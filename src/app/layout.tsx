import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { Toaster } from "sonner";
import { PreferencesProvider } from "@/components/preferences";
import { SessionKeepAlive } from "@/components/session-keep-alive";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { getServerSessionUser } from "@/lib/api/auth";
import { translate } from "@/lib/i18n";
import { parseLanguage, parseTheme } from "@/lib/preferences";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies();
  const requestHeaders = await headers();
  const acceptLang = requestHeaders.get("accept-language");
  const language =
    parseLanguage(cookieStore.get("language")?.value) ?? parseLanguage(acceptLang) ?? "pt";

  return {
    title: translate(language, "metaTitle"),
    description: translate(language, "metaDescription"),
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const cookieStore = await cookies();
  const requestHeaders = await headers();
  const acceptLang = requestHeaders.get("accept-language");
  const initialLanguage =
    parseLanguage(cookieStore.get("language")?.value) ?? parseLanguage(acceptLang) ?? "pt";
  const initialTheme = parseTheme(cookieStore.get("theme")?.value) ?? "light";
  const user = await getServerSessionUser();

  return (
    <html
      lang={initialLanguage === "pt" ? "pt-BR" : "en"}
      className={initialTheme === "dark" ? "dark" : undefined}
      suppressHydrationWarning
    >
      <body>
        <PreferencesProvider initialLanguage={initialLanguage} initialTheme={initialTheme}>
          <a href="#main-content" className="skip-link">
            {translate(initialLanguage, "skipToContent")}
          </a>
          <SessionKeepAlive signedIn={Boolean(user)} />
          <SiteHeader user={user} />
          {children}
          <SiteFooter />
          <Toaster
            position="bottom-right"
            richColors
            toastOptions={{
              className: "cs-glass-toast",
            }}
          />
        </PreferencesProvider>
      </body>
    </html>
  );
}
