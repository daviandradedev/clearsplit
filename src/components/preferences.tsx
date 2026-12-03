"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import { translate, type Language, type TranslationKey } from "@/lib/i18n";
import { writePreferenceCookie, type Theme } from "@/lib/preferences";

type PreferencesContextValue = {
  language: Language;
  theme: Theme;
  setLanguage: (next: Language) => void;
  setTheme: (next: Theme) => void;
  t: (key: TranslationKey) => string;
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({
  initialLanguage,
  initialTheme,
  children,
}: {
  initialLanguage: Language;
  initialTheme: Theme;
  children: ReactNode;
}) {
  const [language, setLanguageState] = useState<Language>(initialLanguage);
  const [theme, setThemeState] = useState<Theme>(initialTheme);

  function setLanguage(next: Language) {
    setLanguageState(next);
    writePreferenceCookie("language", next);
    if (typeof document !== "undefined") {
      document.documentElement.lang = next === "pt" ? "pt-BR" : "en";
    }
  }

  function setTheme(next: Theme) {
    setThemeState(next);
    writePreferenceCookie("theme", next);
    if (typeof document !== "undefined") {
      document.documentElement.classList.toggle("dark", next === "dark");
    }
  }

  return (
    <PreferencesContext.Provider
      value={{
        language,
        theme,
        setLanguage,
        setTheme,
        t: (key) => translate(language, key),
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (ctx) return ctx;
  return {
    language: "pt" as Language,
    theme: "light" as Theme,
    setLanguage: () => {},
    setTheme: () => {},
    t: (key: TranslationKey) => translate("pt", key),
  };
}

export function LanguageToggle() {
  const { language, setLanguage, t } = usePreferences();
  const isPt = language === "pt";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isPt}
      aria-label={isPt ? t("switchToEn") : t("switchToPt")}
      className="preference-toggle"
      onClick={() => setLanguage(isPt ? "en" : "pt")}
    >
      <span className="preference-thumb" data-state={isPt ? "right" : "left"} />
      <span className="preference-labels" aria-hidden="true">
        <span className="preference-mark preference-mark-emoji">🇺🇸</span>
        <span className="preference-mark preference-mark-emoji">🇧🇷</span>
      </span>
    </button>
  );
}

export function ThemeToggle() {
  const { theme, setTheme, t } = usePreferences();
  const isDark = theme === "dark";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? t("switchToLight") : t("switchToDark")}
      className="preference-toggle"
      onClick={() => setTheme(isDark ? "light" : "dark")}
    >
      <span className="preference-thumb" data-state={isDark ? "right" : "left"} />
      <span className="preference-labels" aria-hidden="true">
        <span className={`preference-mark ${isDark ? "preference-icon-muted" : "preference-icon-sun"}`}>
          <Sun size={15} />
        </span>
        <span className={`preference-mark ${isDark ? "preference-icon-moon" : "preference-icon-muted"}`}>
          <Moon size={15} />
        </span>
      </span>
    </button>
  );
}
