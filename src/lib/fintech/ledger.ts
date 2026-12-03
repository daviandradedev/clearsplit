import { assertValidCents } from "@/lib/fintech/money";
import type { PixKeyKind } from "@/lib/fintech/pix";
import { canonicalJson, sha256Hex } from "@/lib/fintech/security";

export const GENESIS_HASH = "0".repeat(64);

export type Member = {
  id: string;
  name: string;
  email: string;
  role: "leader" | "member";
  pixKey: string;
  pixKeyKind: PixKeyKind;
  pixKeyMasked: string;
};

export type LedgerLine = {
  accountId: string;
  memberId: string | null;
  amountCents: number;
};

export type JournalEntryType = "expense" | "settlement" | "reversal";

export type JournalEntry = {
  id: string;
  sequence: number;
  type: JournalEntryType;
  description: string;
  referenceId: string;
  reversesEntryId: string | null;
  createdAt: string;
  lines: LedgerLine[];
  prevHash: string;
  entryHash: string;
};

export type ExpenseRecord = {
  id: string;
  title: string;
  category: string;
  paidByMemberId: string;
  amountCents: number;
  shares: Record<string, number>;
  journalEntryId: string;
  createdAt: string;
};

export type PaymentIntentStatus = "pending" | "settled" | "refunded" | "expired";
export type PaymentMethod = "pix" | "cash" | "external_pix" | "transfer";

export type PaymentIntent = {
  id: string;
  groupId: string;
  fromMemberId: string;
  toMemberId: string;
  amountCents: number;
  currency: "BRL";
  receiverPixKeySnapshot: string;
  receiverPixKeyMasked: string;
  destinationFingerprint: string;
  paymentToken: string;
  brCode: string;
  status: PaymentIntentStatus;
  paymentMethod?: PaymentMethod;
  createdAt: string;
  expiresAt: string;
  settledAt: string | null;
  refundedAt: string | null;
  settlementEntryId: string | null;
  refundEntryId: string | null;
};

export type WebhookEventRecord = {
  eventId: string;
  intentId: string;
  type: "payment.succeeded" | "payment.refunded";
  processedAt: string;
};

export type IdempotencyRecord = {
  key: string;
  requestHash: string;
  statusCode: number;
  responseBody: unknown;
  createdAt: string;
};

export type SecurityEventOutcome = "allowed" | "blocked" | "deduplicated";

export type SecurityAuditEvent = {
  id: string;
  code: string;
  outcome: SecurityEventOutcome;
  summary: string;
  createdAt: string;
};

export type GroupState = {
  id: string;
  name: string;
  currency: "BRL";
  createdAt: string;
  members: Member[];
  expenses: ExpenseRecord[];
  journalEntries: JournalEntry[];
  paymentIntents: PaymentIntent[];
  webhookEvents: Record<string, WebhookEventRecord>;
  idempotencyKeys: Record<string, IdempotencyRecord>;
  securityEvents: SecurityAuditEvent[];
};

export type DebtTransfer = {
  id: string;
  fromMemberId: string;
  toMemberId: string;
  amountCents: number;
};

export function memberAccountId(memberId: string): string {
  return `member:${memberId}`;
}

export function computeJournalEntryHash(params: {
  prevHash: string;
  id: string;
  sequence: number;
  type: JournalEntryType;
  referenceId: string;
  reversesEntryId: string | null;
  createdAt: string;
  lines: LedgerLine[];
}): string {
  return sha256Hex(canonicalJson(params));
}

export function appendBalancedJournalEntry(
  state: GroupState,
  input: {
    id: string;
    type: JournalEntryType;
    description: string;
    referenceId: string;
    reversesEntryId?: string | null;
    createdAt: string;
    lines: LedgerLine[];
  },
): JournalEntry {
  if (input.lines.length < 2) {
    throw new Error("Double-entry journal requires at least two ledger lines");
  }
  let sum = 0;
  for (const line of input.lines) {
    if (!Number.isSafeInteger(line.amountCents) || line.amountCents === 0) {
      throw new Error("Ledger line amount must be a non-zero safe integer in cents");
    }
    sum += line.amountCents;
  }
  if (sum !== 0) {
    throw new Error(`Unbalanced ledger entry: sum=${sum}`);
  }

  const last = state.journalEntries[state.journalEntries.length - 1];
  const prevHash = last ? last.entryHash : GENESIS_HASH;
  const sequence = last ? last.sequence + 1 : 1;
  const reversesEntryId = input.reversesEntryId ?? null;
  const entryHash = computeJournalEntryHash({
    prevHash,
    id: input.id,
    sequence,
    type: input.type,
    referenceId: input.referenceId,
    reversesEntryId,
    createdAt: input.createdAt,
    lines: input.lines,
  });

  const entry: JournalEntry = {
    id: input.id,
    sequence,
    type: input.type,
    description: input.description,
    referenceId: input.referenceId,
    reversesEntryId,
    createdAt: input.createdAt,
    lines: input.lines,
    prevHash,
    entryHash,
  };
  state.journalEntries.push(entry);
  return entry;
}

export function recordExpenseInLedger(
  state: GroupState,
  input: {
    expenseId: string;
    entryId: string;
    title: string;
    category: string;
    paidByMemberId: string;
    amountCents: number;
    shares: Record<string, number>;
    createdAt: string;
  },
): ExpenseRecord {
  assertValidCents(input.amountCents);
  const memberSet = new Set(state.members.map((m) => m.id));
  if (!memberSet.has(input.paidByMemberId)) {
    throw new Error("Payer does not belong to this group");
  }

  let shareSum = 0;
  const netByMember = new Map<string, number>();
  netByMember.set(input.paidByMemberId, input.amountCents);

  for (const [memberId, shareCents] of Object.entries(input.shares)) {
    if (!memberSet.has(memberId)) {
      throw new Error("Participant does not belong to this group");
    }
    assertValidCents(shareCents);
    shareSum += shareCents;
    netByMember.set(memberId, (netByMember.get(memberId) ?? 0) - shareCents);
  }

  if (shareSum !== input.amountCents) {
    throw new Error("Split shares do not sum to expense total");
  }

  const lines: LedgerLine[] = [];
  for (const [memberId, delta] of Array.from(netByMember.entries()).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (delta !== 0) {
      lines.push({
        accountId: memberAccountId(memberId),
        memberId,
        amountCents: delta,
      });
    }
  }

  if (lines.length === 0) {
    lines.push(
      {
        accountId: memberAccountId(input.paidByMemberId),
        memberId: input.paidByMemberId,
        amountCents: input.amountCents,
      },
      {
        accountId: `expense:${input.expenseId}`,
        memberId: null,
        amountCents: -input.amountCents,
      },
    );
  }

  appendBalancedJournalEntry(state, {
    id: input.entryId,
    type: "expense",
    description: input.title,
    referenceId: input.expenseId,
    createdAt: input.createdAt,
    lines,
  });

  const expense: ExpenseRecord = {
    id: input.expenseId,
    title: input.title,
    category: input.category,
    paidByMemberId: input.paidByMemberId,
    amountCents: input.amountCents,
    shares: input.shares,
    journalEntryId: input.entryId,
    createdAt: input.createdAt,
  };
  state.expenses.unshift(expense);
  return expense;
}

export function reverseExpenseInLedger(
  state: GroupState,
  input: {
    expenseId: string;
    reversalEntryId: string;
    createdAt: string;
  },
): ExpenseRecord | null {
  const index = state.expenses.findIndex((e) => e.id === input.expenseId);
  if (index === -1) return null;
  const expense = state.expenses[index]!;
  const original = state.journalEntries.find((entry) => entry.id === expense.journalEntryId);
  if (!original) return null;

  appendBalancedJournalEntry(state, {
    id: input.reversalEntryId,
    type: "reversal",
    description: `Reversal: ${expense.title}`,
    referenceId: expense.id,
    reversesEntryId: original.id,
    createdAt: input.createdAt,
    lines: original.lines.map((line) => ({
      ...line,
      amountCents: -line.amountCents,
    })),
  });

  state.expenses.splice(index, 1);
  return expense;
}

export function computeMemberBalances(state: GroupState): Record<string, number> {
  const balances: Record<string, number> = {};
  for (const member of state.members) {
    balances[member.id] = 0;
  }
  for (const entry of state.journalEntries) {
    for (const line of entry.lines) {
      if (line.memberId && line.memberId in balances) {
        balances[line.memberId] = (balances[line.memberId] ?? 0) + line.amountCents;
      }
    }
  }
  return balances;
}

export function simplifyDebts(
  members: readonly Member[],
  balances: Record<string, number>,
): DebtTransfer[] {
  const debtors: Array<{ id: string; amount: number }> = [];
  const creditors: Array<{ id: string; amount: number }> = [];

  for (const member of members) {
    const net = balances[member.id] ?? 0;
    if (net < 0) debtors.push({ id: member.id, amount: -net });
    else if (net > 0) creditors.push({ id: member.id, amount: net });
  }

  debtors.sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));
  creditors.sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));

  const transfers: DebtTransfer[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i]!;
    const creditor = creditors[j]!;
    const settled = Math.min(debtor.amount, creditor.amount);
    if (settled > 0) {
      transfers.push({
        id: `${debtor.id}->${creditor.id}`,
        fromMemberId: debtor.id,
        toMemberId: creditor.id,
        amountCents: settled,
      });
    }
    debtor.amount -= settled;
    creditor.amount -= settled;
    if (debtor.amount === 0) i += 1;
    if (creditor.amount === 0) j += 1;
  }

  return transfers;
}

export type LedgerIntegrityReport = {
  valid: boolean;
  entryCount: number;
  lineCount: number;
  totalDebitsCents: number;
  totalCreditsCents: number;
  netSumCents: number;
  hashChainIntact: boolean;
  errors: string[];
};

export function verifyLedgerIntegrity(state: GroupState): LedgerIntegrityReport {
  const errors: string[] = [];
  let lineCount = 0;
  let totalDebitsCents = 0;
  let totalCreditsCents = 0;
  let hashChainIntact = true;
  let expectedPrevHash = GENESIS_HASH;

  state.journalEntries.forEach((entry, index) => {
    if (entry.sequence !== index + 1) {
      errors.push(`Sequence mismatch at entry ${entry.id}`);
    }
    if (entry.prevHash !== expectedPrevHash) {
      hashChainIntact = false;
      errors.push(`Broken hash chain link before entry ${entry.id}`);
    }
    const recomputed = computeJournalEntryHash({
      prevHash: entry.prevHash,
      id: entry.id,
      sequence: entry.sequence,
      type: entry.type,
      referenceId: entry.referenceId,
      reversesEntryId: entry.reversesEntryId,
      createdAt: entry.createdAt,
      lines: entry.lines,
    });
    if (recomputed !== entry.entryHash) {
      hashChainIntact = false;
      errors.push(`Tampered hash detected in entry ${entry.id}`);
    }
    expectedPrevHash = entry.entryHash;

    let entrySum = 0;
    for (const line of entry.lines) {
      lineCount += 1;
      entrySum += line.amountCents;
      if (line.amountCents < 0) totalDebitsCents += -line.amountCents;
      else totalCreditsCents += line.amountCents;
    }
    if (entrySum !== 0) {
      errors.push(`Unbalanced entry ${entry.id}: sum=${entrySum}`);
    }
  });

  const netSumCents = totalCreditsCents - totalDebitsCents;
  if (netSumCents !== 0) {
    errors.push(`Global ledger imbalance: net=${netSumCents}`);
  }

  return {
    valid: errors.length === 0,
    entryCount: state.journalEntries.length,
    lineCount,
    totalDebitsCents,
    totalCreditsCents,
    netSumCents,
    hashChainIntact,
    errors,
  };
}
