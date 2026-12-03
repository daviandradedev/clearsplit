"use client";

import { NotFoundPage } from "@daviandrade/ui";
import { usePreferences } from "@/components/preferences";

export default function NotFound() {
  const { language } = usePreferences();
  return <NotFoundPage language={language} homeHref="/" />;
}
