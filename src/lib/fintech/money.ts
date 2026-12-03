export const MIN_AMOUNT_CENTS = 1;
export const MAX_AMOUNT_CENTS = 100_000_000;

export function assertValidCents(amountCents: number): number {
  if (!Number.isSafeInteger(amountCents)) {
    throw new Error("Amount must be a safe integer in cents");
  }
  if (amountCents < MIN_AMOUNT_CENTS || amountCents > MAX_AMOUNT_CENTS) {
    throw new Error("Amount out of allowed range");
  }
  return amountCents;
}

export function parseCurrencyInputToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/[R$\s]/g, "");
  if (!cleaned) return null;
  const normalized = cleaned.includes(",")
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [wholePart, decimalPart = ""] = normalized.split(".");
  const paddedDecimals = decimalPart.padEnd(2, "0");
  const cents = Number(wholePart) * 100 + Number(paddedDecimals);
  if (!Number.isSafeInteger(cents) || cents < MIN_AMOUNT_CENTS || cents > MAX_AMOUNT_CENTS) {
    return null;
  }
  return cents;
}

export function formatBRL(amountCents: number, language: "pt" | "en" = "pt"): string {
  const sign = amountCents < 0 ? "-" : "";
  const abs = Math.abs(amountCents) / 100;
  const formatted = new Intl.NumberFormat(language === "pt" ? "pt-BR" : "en-US", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return `${sign}${formatted}`;
}

export function splitEquallyCents(
  totalCents: number,
  participantIds: readonly string[],
): Record<string, number> {
  assertValidCents(totalCents);
  const uniqueIds = Array.from(new Set(participantIds));
  if (uniqueIds.length === 0) {
    throw new Error("At least one participant is required");
  }
  const baseShare = Math.floor(totalCents / uniqueIds.length);
  let remainder = totalCents - baseShare * uniqueIds.length;
  const shares: Record<string, number> = {};
  for (const id of uniqueIds) {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder -= 1;
    shares[id] = baseShare + extra;
  }
  return shares;
}
