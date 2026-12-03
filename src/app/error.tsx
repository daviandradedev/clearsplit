"use client";

import { ErrorPage } from "@daviandrade/ui";
import { usePreferences } from "@/components/preferences";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { language } = usePreferences();
  return <ErrorPage language={language} digest={error.digest} onRetry={reset} homeHref="/" />;
}
