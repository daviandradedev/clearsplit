import { Car, Compass, Home, Sparkles, Utensils } from "lucide-react";
import type { DebtTransfer, PaymentMethod } from "@/lib/fintech/ledger";
import type { PublicPaymentIntent, PublicWorkspaceSnapshot } from "@/lib/fintech/store";
import type { TranslationKey } from "@/lib/i18n";

export type TranslateFn = (key: TranslationKey) => string;

export type PixCardItem =
  | {
      key: string;
      kind: "pending";
      fromMemberId: string;
      toMemberId: string;
      amountCents: number;
      debt: DebtTransfer;
    }
  | {
      key: string;
      kind: "paid";
      fromMemberId: string;
      toMemberId: string;
      amountCents: number;
      intent: PublicPaymentIntent;
    }
  | {
      key: string;
      kind: "leader";
      fromMemberId: string;
      toMemberId: string;
      amountCents: number;
    }
  | {
      key: string;
      kind: "covered";
      fromMemberId: string;
      toMemberId: string;
      amountCents: number;
    };

const SEED_EXPENSE_KEYS: Record<string, TranslationKey> = {
  exp_cabin: "seedExpCabin",
  exp_bbq: "seedExpBbq",
  exp_fuel: "seedExpFuel",
  exp_guide: "seedExpGuide",
};

const CATEGORY_VISUALS = {
  Food: { tone: "amber", Icon: Utensils },
  Lodging: { tone: "sky", Icon: Home },
  Transport: { tone: "violet", Icon: Car },
  Activity: { tone: "emerald", Icon: Compass },
} as const;

const PAYMENT_METHOD_KEYS: Record<PaymentMethod, TranslationKey> = {
  pix: "methodPix",
  cash: "methodCash",
  external_pix: "methodExternalPix",
  transfer: "methodTransfer",
};

const STATUS_KEYS: Record<PublicPaymentIntent["status"], TranslationKey> = {
  pending: "statusPending",
  settled: "statusSettled",
  refunded: "statusRefunded",
  expired: "statusExpired",
};

export function createClientUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function memberInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]!.charAt(0)}${parts[1]!.charAt(0)}`.toUpperCase();
}

export function memberToneIndex(memberId: string): number {
  let hash = 0;
  for (let i = 0; i < memberId.length; i += 1) {
    hash = (hash * 31 + memberId.charCodeAt(i)) % 4;
  }
  return Math.abs(hash) % 4;
}

export function categoryVisual(category: string) {
  return (
    CATEGORY_VISUALS[category as keyof typeof CATEGORY_VISUALS] ?? {
      tone: "stone",
      Icon: Sparkles,
    }
  );
}

export function localizeExpenseTitle(
  expenseId: string,
  fallbackTitle: string,
  t: TranslateFn,
): string {
  const key = SEED_EXPENSE_KEYS[expenseId];
  return key ? t(key) : fallbackTitle;
}

export function centsToInputValue(amountCents: number, language: "pt" | "en"): string {
  const raw = (amountCents / 100).toFixed(2);
  return language === "pt" ? raw.replace(".", ",") : raw;
}

export function paymentMethodLabel(method: PaymentMethod | undefined, t: TranslateFn): string {
  return t(PAYMENT_METHOD_KEYS[method ?? "pix"]);
}

export function paymentStatusLabel(status: PublicPaymentIntent["status"], t: TranslateFn): string {
  return t(STATUS_KEYS[status]);
}

export function buildPixCards(
  snapshot: PublicWorkspaceSnapshot,
  organizerId: string,
  ownerShareCents: number,
): PixCardItem[] {
  const { group, balances, debts } = snapshot;
  const cards: PixCardItem[] = [];

  for (const member of group.members) {
    const memberDebts = debts.filter((d) => d.fromMemberId === member.id);
    const memberSettled = group.paymentIntents.filter(
      (pi) => pi.fromMemberId === member.id && pi.status === "settled",
    );

    if (member.id === organizerId && memberDebts.length === 0 && ownerShareCents > 0) {
      cards.push({
        key: `leader:${member.id}`,
        kind: "leader",
        fromMemberId: member.id,
        toMemberId: organizerId,
        amountCents: ownerShareCents,
      });
    }

    for (const debt of memberDebts) {
      cards.push({
        key: `debt:${debt.id}`,
        kind: "pending",
        fromMemberId: debt.fromMemberId,
        toMemberId: debt.toMemberId,
        amountCents: debt.amountCents,
        debt,
      });
    }

    for (const intent of memberSettled) {
      cards.push({
        key: `paid:${intent.id}`,
        kind: "paid",
        fromMemberId: intent.fromMemberId,
        toMemberId: intent.toMemberId,
        amountCents: intent.amountCents,
        intent,
      });
    }

    if (
      member.id !== organizerId &&
      memberDebts.length === 0 &&
      memberSettled.length === 0 &&
      (balances[member.id] ?? 0) <= 0
    ) {
      const shareCents = group.expenses.reduce(
        (acc, exp) => acc + (exp.shares[member.id] ?? 0),
        0,
      );
      if (shareCents > 0) {
        cards.push({
          key: `covered:${member.id}`,
          kind: "covered",
          fromMemberId: member.id,
          toMemberId: organizerId,
          amountCents: shareCents,
        });
      }
    }
  }

  return cards;
}

export async function requestWorkspaceApi<T extends Record<string, unknown>>(
  url: string,
  init: RequestInit,
): Promise<{ ok: boolean; data: (T & { snapshot?: PublicWorkspaceSnapshot }) | null }> {
  try {
    const res = await fetch(url, init);
    const data = (await res.json().catch(() => null)) as
      | (T & { snapshot?: PublicWorkspaceSnapshot })
      | null;
    return { ok: res.ok, data };
  } catch {
    return { ok: false, data: null };
  }
}
