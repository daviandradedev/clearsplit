import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  appendBalancedJournalEntry,
  computeMemberBalances,
  memberAccountId,
  recordExpenseInLedger,
  reverseExpenseInLedger,
  simplifyDebts,
  type ExpenseRecord,
  type GroupState,
  type Member,
  type PaymentIntent,
  type PaymentIntentStatus,
  type PaymentMethod,
  type SecurityEventOutcome,
} from "@/lib/fintech/ledger";
import { MAX_AMOUNT_CENTS, MIN_AMOUNT_CENTS, splitEquallyCents } from "@/lib/fintech/money";
import { buildPixBrCode, validatePixKey } from "@/lib/fintech/pix";
import {
  canonicalJson,
  computeDestinationFingerprint,
  sha256Hex,
  signPaymentToken,
  signWebhookHeader,
  verifyPaymentToken,
  verifyWebhookSignature,
} from "@/lib/fintech/security";

export const INTENT_TTL_MS = 15 * 60 * 1000;

export const createExpenseSchema = z
  .object({
    title: z.string().trim().min(2).max(80),
    category: z.string().trim().min(2).max(32),
    paidByMemberId: z.string().trim().min(1).max(64),
    amountCents: z.number().int().min(MIN_AMOUNT_CENTS).max(MAX_AMOUNT_CENTS),
    participantIds: z.array(z.string().trim().min(1).max(64)).min(1).max(20),
  })
  .strict();

export const createPaymentIntentSchema = z
  .object({
    fromMemberId: z.string().trim().min(1).max(64),
    toMemberId: z.string().trim().min(1).max(64),
  })
  .strict();

export const webhookPayloadSchema = z
  .object({
    eventId: z.string().trim().min(4).max(128),
    type: z.enum(["payment.succeeded", "payment.refunded"]),
    intentId: z.string().trim().min(4).max(128),
    amountCents: z.number().int().min(MIN_AMOUNT_CENTS).max(MAX_AMOUNT_CENTS),
    receiverPixKey: z.string().trim().min(4).max(77),
    destinationFingerprint: z.string().regex(/^[0-9a-f]{64}$/i),
  })
  .strict();

export const updateLeaderSchema = z
  .object({
    pixKey: z.string().trim().min(4).max(77),
    name: z.string().trim().min(2).max(60).optional(),
  })
  .strict();

export const manualPaymentSchema = z
  .object({
    fromMemberId: z.string().trim().min(1).max(64),
    toMemberId: z.string().trim().min(1).max(64).optional(),
    amountCents: z.number().int().min(MIN_AMOUNT_CENTS).max(MAX_AMOUNT_CENTS),
    method: z.enum(["cash", "external_pix", "transfer"]),
  })
  .strict();

export const addMemberSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    pixKey: z.string().trim().max(77).optional(),
  })
  .strict();

export type EngineResult<T> =
  | { ok: true; status: number; data: T; replayed?: boolean; deduplicated?: boolean }
  | { ok: false; status: number; code: string; error: string };

function ok<T>(
  status: number,
  data: T,
  meta?: { replayed?: boolean; deduplicated?: boolean },
): EngineResult<T> {
  return { ok: true, status, data, ...meta };
}

function fail(status: number, code: string, error: string): EngineResult<never> {
  return { ok: false, status, code, error };
}

class KeyedLockManager {
  private readonly tails = new Map<string, Promise<void>>();

  async withLocks<T>(keys: string[], fn: () => Promise<T> | T): Promise<T> {
    const ordered = Array.from(new Set(keys)).sort((a, b) => a.localeCompare(b));
    const releases: Array<() => void> = [];

    for (const key of ordered) {
      const prev = this.tails.get(key) ?? Promise.resolve();
      let releaseCurrent!: () => void;
      const current = new Promise<void>((resolve) => {
        releaseCurrent = resolve;
      });
      this.tails.set(key, prev.then(() => current));
      await prev;
      releases.push(releaseCurrent);
    }

    try {
      return await fn();
    } finally {
      for (const release of releases.reverse()) {
        release();
      }
    }
  }
}

const lockManager = new KeyedLockManager();

function pushSecurityEvent(
  state: GroupState,
  code: string,
  outcome: SecurityEventOutcome,
  summary: string,
  nowMs = Date.now(),
) {
  state.securityEvents.unshift({
    id: `sec_${randomUUID().slice(0, 8)}`,
    code,
    outcome,
    summary,
    createdAt: new Date(nowMs).toISOString(),
  });
  if (state.securityEvents.length > 40) {
    state.securityEvents.length = 40;
  }
}

function validateIdempotencyKey(rawKey: string | null | undefined): string | null {
  const trimmed = rawKey?.trim() ?? "";
  return /^[A-Za-z0-9_-]{8,128}$/.test(trimmed) ? trimmed : null;
}

function resolveIdempotency<T>(
  state: GroupState,
  idemKey: string,
  requestHash: string,
  nowMs: number,
  label: string,
): EngineResult<T> | null {
  const existing = state.idempotencyKeys[idemKey];
  if (!existing) return null;
  if (existing.requestHash !== requestHash) {
    pushSecurityEvent(
      state,
      "IDEMPOTENCY_CONFLICT",
      "blocked",
      `Idempotency key ${idemKey.slice(0, 12)} reused with mismatched ${label} payload`,
      nowMs,
    );
    return fail(
      409,
      "IDEMPOTENCY_CONFLICT",
      "Idempotency key was already used with a different payload",
    );
  }
  pushSecurityEvent(
    state,
    "IDEMPOTENCY_REPLAY",
    "deduplicated",
    `Replayed cached response for ${label} key ${idemKey.slice(0, 12)}`,
    nowMs,
  );
  return ok(existing.statusCode, existing.responseBody as T, { replayed: true });
}

function expirePendingIntents(state: GroupState, nowMs?: number) {
  for (const intent of state.paymentIntents) {
    if (intent.status !== "pending") continue;
    if (nowMs === undefined || Date.parse(intent.expiresAt) <= nowMs) {
      intent.status = "expired";
    }
  }
}

export function appendSettlementEntry(
  state: GroupState,
  input: {
    id: string;
    type: "settlement" | "reversal";
    description: string;
    referenceId: string;
    reversesEntryId?: string | null;
    fromMemberId: string;
    toMemberId: string;
    amountCents: number;
    createdAt: string;
  },
) {
  const sign = input.type === "settlement" ? 1 : -1;
  return appendBalancedJournalEntry(state, {
    id: input.id,
    type: input.type,
    description: input.description,
    referenceId: input.referenceId,
    reversesEntryId: input.reversesEntryId ?? null,
    createdAt: input.createdAt,
    lines: [
      {
        accountId: memberAccountId(input.fromMemberId),
        memberId: input.fromMemberId,
        amountCents: sign * input.amountCents,
      },
      {
        accountId: memberAccountId(input.toMemberId),
        memberId: input.toMemberId,
        amountCents: -sign * input.amountCents,
      },
    ],
  });
}

export function createSignedIntentRecord(input: {
  intentId: string;
  groupId: string;
  fromMemberId: string;
  receiver: Member;
  receiverPixKey?: string;
  receiverPixKeyMasked?: string;
  amountCents: number;
  status: PaymentIntentStatus;
  paymentMethod?: PaymentMethod;
  createdAt: string;
  expiresAt: string;
  tokenExpiresAtMs: number;
  settledAt?: string | null;
  settlementEntryId?: string | null;
  paymentSecret: string;
}): PaymentIntent {
  const pixKey = input.receiverPixKey ?? input.receiver.pixKey;
  const pixKeyMasked = input.receiverPixKeyMasked ?? input.receiver.pixKeyMasked;
  const destinationFingerprint = computeDestinationFingerprint({
    intentId: input.intentId,
    groupId: input.groupId,
    fromMemberId: input.fromMemberId,
    toMemberId: input.receiver.id,
    amountCents: input.amountCents,
    receiverPixKey: pixKey,
    expiresAt: input.expiresAt,
  });

  const paymentToken = signPaymentToken(
    {
      intentId: input.intentId,
      groupId: input.groupId,
      destinationFingerprint,
      expiresAtMs: input.tokenExpiresAtMs,
    },
    input.paymentSecret,
  );

  const brCode = buildPixBrCode({
    pixKey,
    receiverName: input.receiver.name,
    amountCents: input.amountCents,
    txid: input.intentId,
  });

  return {
    id: input.intentId,
    groupId: input.groupId,
    fromMemberId: input.fromMemberId,
    toMemberId: input.receiver.id,
    amountCents: input.amountCents,
    currency: "BRL",
    receiverPixKeySnapshot: pixKey,
    receiverPixKeyMasked: pixKeyMasked,
    destinationFingerprint,
    paymentToken,
    brCode,
    status: input.status,
    paymentMethod: input.paymentMethod,
    createdAt: input.createdAt,
    expiresAt: input.expiresAt,
    settledAt: input.settledAt ?? null,
    refundedAt: null,
    settlementEntryId: input.settlementEntryId ?? null,
    refundEntryId: null,
  };
}

export async function addExpenseIdempotent(
  state: GroupState,
  rawPayload: unknown,
  idempotencyKeyHeader: string | null | undefined,
  nowMs = Date.now(),
): Promise<EngineResult<{ expense: ExpenseRecord }>> {
  const idemKey = validateIdempotencyKey(idempotencyKeyHeader);
  if (!idemKey) {
    return fail(400, "MISSING_IDEMPOTENCY_KEY", "Valid Idempotency-Key header is required");
  }

  const parsed = createExpenseSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return fail(400, "INVALID_PAYLOAD", "Expense payload failed strict validation");
  }

  const requestHash = sha256Hex(canonicalJson(parsed.data));

  return lockManager.withLocks([`group:${state.id}`, `idem:${idemKey}`], () => {
    const cached = resolveIdempotency<{ expense: ExpenseRecord }>(
      state,
      idemKey,
      requestHash,
      nowMs,
      "expense",
    );
    if (cached) return cached;

    const nowIso = new Date(nowMs).toISOString();
    const shares = splitEquallyCents(parsed.data.amountCents, parsed.data.participantIds);
    const expenseId = `exp_${randomUUID().slice(0, 8)}`;
    const entryId = `je_${randomUUID().slice(0, 8)}`;
    const expense = recordExpenseInLedger(state, {
      expenseId,
      entryId,
      title: parsed.data.title,
      category: parsed.data.category,
      paidByMemberId: parsed.data.paidByMemberId,
      amountCents: parsed.data.amountCents,
      shares,
      createdAt: nowIso,
    });

    const responseBody = { expense };
    state.idempotencyKeys[idemKey] = {
      key: idemKey,
      requestHash,
      statusCode: 201,
      responseBody,
      createdAt: nowIso,
    };

    pushSecurityEvent(
      state,
      "LEDGER_EXPENSE_APPENDED",
      "allowed",
      `Balanced double-entry ${entryId} recorded for ${parsed.data.title}`,
      nowMs,
    );

    return ok(201, responseBody);
  });
}

export async function updateExpenseById(
  state: GroupState,
  expenseId: string,
  rawPayload: unknown,
  nowMs = Date.now(),
): Promise<EngineResult<{ expense: ExpenseRecord }>> {
  const parsed = createExpenseSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return fail(400, "INVALID_PAYLOAD", "Expense payload failed strict validation");
  }

  return lockManager.withLocks([`group:${state.id}`], () => {
    const reversed = reverseExpenseInLedger(state, {
      expenseId,
      reversalEntryId: `je_rev_${randomUUID().slice(0, 8)}`,
      createdAt: new Date(nowMs).toISOString(),
    });
    if (!reversed) {
      return fail(404, "EXPENSE_NOT_FOUND", "Expense not found");
    }

    const shares = splitEquallyCents(parsed.data.amountCents, parsed.data.participantIds);
    const entryId = `je_${randomUUID().slice(0, 8)}`;
    const updated = recordExpenseInLedger(state, {
      expenseId,
      entryId,
      title: parsed.data.title,
      category: parsed.data.category,
      paidByMemberId: parsed.data.paidByMemberId,
      amountCents: parsed.data.amountCents,
      shares,
      createdAt: reversed.createdAt,
    });

    expirePendingIntents(state);
    pushSecurityEvent(
      state,
      "LEDGER_EXPENSE_UPDATED",
      "allowed",
      `Updated expense ${expenseId} via balanced reversal and ${entryId}`,
      nowMs,
    );

    return ok(200, { expense: updated });
  });
}

export async function deleteExpenseById(
  state: GroupState,
  expenseId: string,
  nowMs = Date.now(),
): Promise<EngineResult<{ deletedId: string }>> {
  return lockManager.withLocks([`group:${state.id}`], () => {
    const reversed = reverseExpenseInLedger(state, {
      expenseId,
      reversalEntryId: `je_del_${randomUUID().slice(0, 8)}`,
      createdAt: new Date(nowMs).toISOString(),
    });
    if (!reversed) {
      return fail(404, "EXPENSE_NOT_FOUND", "Expense not found");
    }

    expirePendingIntents(state);
    pushSecurityEvent(
      state,
      "LEDGER_EXPENSE_DELETED",
      "allowed",
      `Reversed and removed expense ${expenseId}`,
      nowMs,
    );

    return ok(200, { deletedId: expenseId });
  });
}

export async function createSignedPaymentIntent(
  state: GroupState,
  rawPayload: unknown,
  idempotencyKeyHeader: string | null | undefined,
  paymentSecret: string,
  nowMs = Date.now(),
): Promise<EngineResult<{ intent: PaymentIntent }>> {
  const idemKey = validateIdempotencyKey(idempotencyKeyHeader);
  if (!idemKey) {
    return fail(400, "MISSING_IDEMPOTENCY_KEY", "Valid Idempotency-Key header is required");
  }

  const parsed = createPaymentIntentSchema.safeParse(rawPayload);
  if (!parsed.success) {
    pushSecurityEvent(
      state,
      "PAYMENT_PAYLOAD_REJECTED",
      "blocked",
      "Rejected payment intent with invalid or unexpected client fields",
      nowMs,
    );
    return fail(
      400,
      "INVALID_PAYLOAD",
      "Client may only specify debtor and creditor IDs; amount and Pix destination are server-derived",
    );
  }

  const { fromMemberId, toMemberId } = parsed.data;
  if (fromMemberId === toMemberId) {
    return fail(400, "SELF_SETTLEMENT_FORBIDDEN", "Debtor and creditor cannot be the same member");
  }

  const requestHash = sha256Hex(canonicalJson(parsed.data));

  return lockManager.withLocks(
    [memberAccountId(fromMemberId), memberAccountId(toMemberId), `idem:${idemKey}`],
    () => {
      const cached = resolveIdempotency<{ intent: PaymentIntent }>(
        state,
        idemKey,
        requestHash,
        nowMs,
        "payment intent",
      );
      if (cached) return cached;

      const receiver = state.members.find((m) => m.id === toMemberId);
      const payer = state.members.find((m) => m.id === fromMemberId);
      if (!receiver || !payer) {
        return fail(404, "MEMBER_NOT_FOUND", "Group member not found");
      }

      const validatedPix = validatePixKey(receiver.pixKey);
      if (!validatedPix) {
        return fail(
          422,
          "INVALID_RECEIVER_PIX",
          "Receiver Pix key failed cryptographic/format validation",
        );
      }

      expirePendingIntents(state, nowMs);

      const debts = simplifyDebts(state.members, computeMemberBalances(state));
      const matchingDebt = debts.find(
        (d) => d.fromMemberId === fromMemberId && d.toMemberId === toMemberId,
      );
      if (!matchingDebt || matchingDebt.amountCents <= 0) {
        return fail(409, "NO_OUTSTANDING_DEBT", "No unsettled debt exists between these members");
      }

      const createdAt = new Date(nowMs).toISOString();
      const activePending = state.paymentIntents.find(
        (intent) =>
          intent.status === "pending" &&
          intent.fromMemberId === fromMemberId &&
          intent.toMemberId === toMemberId &&
          intent.amountCents === matchingDebt.amountCents,
      );
      if (activePending) {
        const responseBody = { intent: activePending };
        state.idempotencyKeys[idemKey] = {
          key: idemKey,
          requestHash,
          statusCode: 200,
          responseBody,
          createdAt,
        };
        return ok(200, responseBody, { replayed: true });
      }

      const intentId = `pi_${randomUUID().slice(0, 10)}`;
      const expiresAtMs = nowMs + INTENT_TTL_MS;
      const intent = createSignedIntentRecord({
        intentId,
        groupId: state.id,
        fromMemberId,
        receiver,
        receiverPixKey: validatedPix.normalized,
        receiverPixKeyMasked: validatedPix.masked,
        amountCents: matchingDebt.amountCents,
        status: "pending",
        paymentMethod: "pix",
        createdAt,
        expiresAt: new Date(expiresAtMs).toISOString(),
        tokenExpiresAtMs: expiresAtMs,
        paymentSecret,
      });

      state.paymentIntents.unshift(intent);
      const responseBody = { intent };
      state.idempotencyKeys[idemKey] = {
        key: idemKey,
        requestHash,
        statusCode: 201,
        responseBody,
        createdAt,
      };

      pushSecurityEvent(
        state,
        "PAYMENT_INTENT_SIGNED",
        "allowed",
        `Signed intent ${intentId} bound to ${receiver.name} (${validatedPix.masked})`,
        nowMs,
      );

      return ok(201, responseBody);
    },
  );
}

export async function processSignedWebhook(
  state: GroupState,
  rawBody: string,
  signatureHeader: string | null | undefined,
  webhookSecret: string,
  paymentSecret: string,
  nowMs = Date.now(),
): Promise<EngineResult<{ intent: PaymentIntent; eventId: string }>> {
  const sigCheck = verifyWebhookSignature(
    rawBody,
    signatureHeader,
    webhookSecret,
    Math.floor(nowMs / 1000),
  );
  if (!sigCheck.ok) {
    const code =
      sigCheck.reason === "replay_expired" ? "WEBHOOK_REPLAY_EXPIRED" : "WEBHOOK_INVALID_SIGNATURE";
    pushSecurityEvent(state, code, "blocked", `Blocked webhook delivery: ${sigCheck.reason}`, nowMs);
    return fail(401, code, `Webhook authentication failed (${sigCheck.reason})`);
  }

  let jsonPayload: unknown;
  try {
    jsonPayload = JSON.parse(rawBody);
  } catch {
    return fail(400, "MALFORMED_JSON", "Webhook payload is not valid JSON");
  }

  const parsed = webhookPayloadSchema.safeParse(jsonPayload);
  if (!parsed.success) {
    pushSecurityEvent(
      state,
      "WEBHOOK_SCHEMA_REJECTED",
      "blocked",
      "Webhook payload failed strict schema validation",
      nowMs,
    );
    return fail(400, "INVALID_WEBHOOK_PAYLOAD", "Webhook payload failed strict schema validation");
  }

  const event = parsed.data;

  return lockManager.withLocks([`intent:${event.intentId}`, `group:${state.id}`], () => {
    const existingEvent = state.webhookEvents[event.eventId];
    if (existingEvent) {
      const existingIntent = state.paymentIntents.find((p) => p.id === existingEvent.intentId);
      pushSecurityEvent(
        state,
        "WEBHOOK_DUPLICATE_IGNORED",
        "deduplicated",
        `Deduplicated repeat webhook event ${event.eventId}`,
        nowMs,
      );
      if (!existingIntent) {
        return fail(404, "INTENT_NOT_FOUND", "Payment intent not found");
      }
      return ok(200, { intent: existingIntent, eventId: event.eventId }, { deduplicated: true });
    }

    const intent = state.paymentIntents.find((p) => p.id === event.intentId);
    if (!intent) {
      return fail(404, "INTENT_NOT_FOUND", "Payment intent not found");
    }

    const tokenCheck = verifyPaymentToken(
      intent.paymentToken,
      paymentSecret,
      event.type === "payment.refunded" ? 0 : nowMs,
    );
    if (!tokenCheck.ok) {
      if (tokenCheck.reason === "expired" && intent.status === "pending") {
        intent.status = "expired";
      }
      pushSecurityEvent(
        state,
        "PAYMENT_TOKEN_REJECTED",
        "blocked",
        `Payment token check failed for ${intent.id}: ${tokenCheck.reason}`,
        nowMs,
      );
      return fail(409, "PAYMENT_TOKEN_INVALID", `Signed payment token invalid (${tokenCheck.reason})`);
    }

    const expectedFingerprint = computeDestinationFingerprint({
      intentId: intent.id,
      groupId: intent.groupId,
      fromMemberId: intent.fromMemberId,
      toMemberId: intent.toMemberId,
      amountCents: intent.amountCents,
      receiverPixKey: intent.receiverPixKeySnapshot,
      expiresAt: intent.expiresAt,
    });

    const tampered =
      event.amountCents !== intent.amountCents ||
      event.receiverPixKey !== intent.receiverPixKeySnapshot ||
      event.destinationFingerprint !== expectedFingerprint ||
      tokenCheck.payload.destinationFingerprint !== expectedFingerprint;

    if (tampered) {
      pushSecurityEvent(
        state,
        "PAYMENT_TAMPER_DETECTED",
        "blocked",
        `Blocked destination or amount tampering attempt on ${intent.id}`,
        nowMs,
      );
      return fail(
        409,
        "PAYMENT_TAMPER_DETECTED",
        "Payment amount or destination does not match cryptographic fingerprint",
      );
    }

    const nowIso = new Date(nowMs).toISOString();
    const payer = state.members.find((m) => m.id === intent.fromMemberId);
    const receiver = state.members.find((m) => m.id === intent.toMemberId);
    const isSettlement = event.type === "payment.succeeded";

    if (isSettlement && intent.status !== "pending") {
      pushSecurityEvent(
        state,
        "DOUBLE_SETTLEMENT_BLOCKED",
        "blocked",
        `Blocked illegal settlement transition (${intent.status} -> settled) on ${intent.id}`,
        nowMs,
      );
      return fail(
        409,
        "INVALID_STATE_TRANSITION",
        `Cannot settle payment intent in status ${intent.status}`,
      );
    }

    if (!isSettlement && (intent.status !== "settled" || !intent.settlementEntryId)) {
      pushSecurityEvent(
        state,
        "INVALID_REFUND_BLOCKED",
        "blocked",
        `Blocked illegal refund transition (${intent.status} -> refunded) on ${intent.id}`,
        nowMs,
      );
      return fail(
        409,
        "INVALID_STATE_TRANSITION",
        `Cannot refund payment intent in status ${intent.status}`,
      );
    }

    const entryId = `je_${randomUUID().slice(0, 8)}`;
    const payerLabel = payer?.name ?? intent.fromMemberId;
    const receiverLabel = receiver?.name ?? intent.toMemberId;
    appendSettlementEntry(state, {
      id: entryId,
      type: isSettlement ? "settlement" : "reversal",
      description: isSettlement
        ? `Pix settlement: ${payerLabel} -> ${receiverLabel}`
        : `Pix reversal: ${payerLabel} <- ${receiverLabel}`,
      referenceId: intent.id,
      reversesEntryId: isSettlement ? null : intent.settlementEntryId,
      fromMemberId: intent.fromMemberId,
      toMemberId: intent.toMemberId,
      amountCents: intent.amountCents,
      createdAt: nowIso,
    });

    if (isSettlement) {
      intent.status = "settled";
      intent.settledAt = nowIso;
      intent.settlementEntryId = entryId;
    } else {
      intent.status = "refunded";
      intent.refundedAt = nowIso;
      intent.refundEntryId = entryId;
    }

    state.webhookEvents[event.eventId] = {
      eventId: event.eventId,
      intentId: intent.id,
      type: event.type,
      processedAt: nowIso,
    };

    pushSecurityEvent(
      state,
      isSettlement ? "PAYMENT_SETTLED_VERIFIED" : "PAYMENT_REVERSED_IMMUTABLY",
      "allowed",
      isSettlement
        ? `Verified HMAC + fingerprint and settled ${intent.id} via ${entryId}`
        : `Appended immutable reversal ${entryId} for ${intent.id}`,
      nowMs,
    );

    return ok(200, { intent, eventId: event.eventId });
  });
}

export async function addGroupMember(
  state: GroupState,
  rawPayload: unknown,
  nowMs = Date.now(),
): Promise<EngineResult<{ memberId: string }>> {
  const parsed = addMemberSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return fail(400, "INVALID_PAYLOAD", "Invalid member name");
  }

  return lockManager.withLocks([`group:${state.id}`], () => {
    if (state.members.length >= 20) {
      return fail(400, "MEMBER_LIMIT_REACHED", "Group member limit reached");
    }

    const rawPix = parsed.data.pixKey?.trim() ?? "";
    const validated = rawPix.length > 0 ? validatePixKey(rawPix) : null;
    if (rawPix.length > 0 && !validated) {
      return fail(422, "INVALID_PIX_KEY", "Invalid Pix key format");
    }

    const memberId = `m_${randomUUID().slice(0, 8)}`;
    state.members.push({
      id: memberId,
      name: parsed.data.name,
      email: "",
      role: "member",
      pixKey: validated?.normalized ?? `member_${randomUUID().slice(0, 8)}@clearsplit.sim`,
      pixKeyKind: validated?.kind ?? "email",
      pixKeyMasked: validated?.masked ?? "-",
    });

    pushSecurityEvent(state, "MEMBER_ADDED", "allowed", `Added participant ${memberId}`, nowMs);
    return ok(201, { memberId });
  });
}

export async function removeGroupMember(
  state: GroupState,
  memberId: string,
  nowMs = Date.now(),
): Promise<EngineResult<{ removedId: string }>> {
  return lockManager.withLocks([`group:${state.id}`], () => {
    const index = state.members.findIndex((m) => m.id === memberId);
    if (index === -1) {
      return fail(404, "MEMBER_NOT_FOUND", "Member not found");
    }
    if (state.members[index]!.role === "leader") {
      return fail(400, "CANNOT_REMOVE_LEADER", "Cannot remove group leader");
    }
    if ((computeMemberBalances(state)[memberId] ?? 0) !== 0) {
      return fail(409, "MEMBER_HAS_BALANCE", "Member still has pending balance");
    }
    const usedInExpense = state.expenses.some(
      (exp) => exp.paidByMemberId === memberId || memberId in exp.shares,
    );
    if (usedInExpense) {
      return fail(409, "MEMBER_IN_BILLS", "Member is linked to existing bills");
    }

    state.members.splice(index, 1);
    pushSecurityEvent(state, "MEMBER_REMOVED", "allowed", `Removed participant ${memberId}`, nowMs);
    return ok(200, { removedId: memberId });
  });
}

export async function updateLeaderSettings(
  state: GroupState,
  rawPayload: unknown,
  nowMs = Date.now(),
): Promise<EngineResult<{ memberId: string }>> {
  const parsed = updateLeaderSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return fail(400, "INVALID_PAYLOAD", "Invalid leader settings");
  }
  const validated = validatePixKey(parsed.data.pixKey);
  if (!validated) {
    return fail(422, "INVALID_PIX_KEY", "Invalid Pix key format");
  }

  return lockManager.withLocks([`group:${state.id}`], () => {
    const leader = state.members.find((m) => m.role === "leader") ?? state.members[0];
    if (!leader) {
      return fail(404, "LEADER_NOT_FOUND", "Group leader not found");
    }

    leader.pixKey = validated.normalized;
    leader.pixKeyKind = validated.kind;
    leader.pixKeyMasked = validated.masked;
    if (parsed.data.name) {
      leader.name = parsed.data.name;
    }

    expirePendingIntents(state);
    pushSecurityEvent(
      state,
      "LEADER_PIX_UPDATED",
      "allowed",
      `Updated leader Pix key (${validated.kind})`,
      nowMs,
    );

    return ok(200, { memberId: leader.id });
  });
}

export async function recordManualPayment(
  state: GroupState,
  rawPayload: unknown,
  paymentSecret: string,
  nowMs = Date.now(),
): Promise<EngineResult<{ intent: PaymentIntent }>> {
  const parsed = manualPaymentSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return fail(400, "INVALID_PAYLOAD", "Invalid manual payment payload");
  }

  return lockManager.withLocks([`group:${state.id}`], () => {
    const leader = state.members.find((m) => m.role === "leader") ?? state.members[0];
    const toMemberId = parsed.data.toMemberId ?? leader?.id ?? "";
    const { fromMemberId, amountCents, method } = parsed.data;

    if (fromMemberId === toMemberId) {
      return fail(400, "SELF_SETTLEMENT_FORBIDDEN", "Payer and receiver cannot be the same member");
    }

    const payer = state.members.find((m) => m.id === fromMemberId);
    const receiver = state.members.find((m) => m.id === toMemberId);
    if (!payer || !receiver) {
      return fail(404, "MEMBER_NOT_FOUND", "Group member not found");
    }

    const nowIso = new Date(nowMs).toISOString();
    const intentId = `pm_${randomUUID().slice(0, 10)}`;
    const entryId = `je_${randomUUID().slice(0, 8)}`;

    appendSettlementEntry(state, {
      id: entryId,
      type: "settlement",
      description: `Manual payment (${method}): ${payer.name} -> ${receiver.name}`,
      referenceId: intentId,
      fromMemberId,
      toMemberId,
      amountCents,
      createdAt: nowIso,
    });

    const intent = createSignedIntentRecord({
      intentId,
      groupId: state.id,
      fromMemberId,
      receiver,
      amountCents,
      status: "settled",
      paymentMethod: method,
      createdAt: nowIso,
      expiresAt: nowIso,
      tokenExpiresAtMs: nowMs + INTENT_TTL_MS,
      settledAt: nowIso,
      settlementEntryId: entryId,
      paymentSecret,
    });

    state.paymentIntents.unshift(intent);
    expirePendingIntents(state);
    pushSecurityEvent(
      state,
      "MANUAL_PAYMENT_RECORDED",
      "allowed",
      `Recorded ${method} payment ${intentId} from ${payer.name}`,
      nowMs,
    );

    return ok(201, { intent });
  });
}

export async function runConcurrencyStressTest(
  state: GroupState,
  intentId: string,
  webhookSecret: string,
  paymentSecret: string,
  nowMs = Date.now(),
) {
  const intent = state.paymentIntents.find((p) => p.id === intentId);
  if (!intent) {
    return { ok: false as const, error: "Payment intent not found" };
  }

  const attempts = Array.from({ length: 5 }, (_, idx) => {
    const rawBody = JSON.stringify({
      eventId: `evt_race_${intent.id}_${idx}_${randomUUID().slice(0, 6)}`,
      type: "payment.succeeded",
      intentId: intent.id,
      amountCents: intent.amountCents,
      receiverPixKey: intent.receiverPixKeySnapshot,
      destinationFingerprint: intent.destinationFingerprint,
    });
    const header = signWebhookHeader(rawBody, Math.floor(nowMs / 1000), webhookSecret);
    return processSignedWebhook(state, rawBody, header, webhookSecret, paymentSecret, nowMs);
  });

  const results = await Promise.all(attempts);
  return {
    ok: true as const,
    totalAttempts: attempts.length,
    succeeded: results.filter((r) => r.ok && !r.deduplicated).length,
    blocked: results.filter((r) => !r.ok).length,
    results,
  };
}
