"use client";

import { ErrorPage } from "@daviandrade/ui";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body>
        <ErrorPage language="en" digest={error.digest} onRetry={reset} homeHref="/" fullscreen />
      </body>
    </html>
  );
}
