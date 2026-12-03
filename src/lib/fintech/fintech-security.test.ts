import { describe, expect, it } from "vitest";
import {
  addExpenseIdempotent,
  addGroupMember,
  createSignedPaymentIntent,
  deleteExpenseById,
  processSignedWebhook,
  recordManualPayment,
  removeGroupMember,
  runConcurrencyStressTest,
  updateExpenseById,
  updateLeaderSettings,
} from "@/lib/fintech/engine";
import {
  computeMemberBalances,
  simplifyDebts,
  verifyLedgerIntegrity,
} from "@/lib/fintech/ledger";
import { parseCurrencyInputToCents, splitEquallyCents } from "@/lib/fintech/money";
import {
  buildPixBrCode,
  buildSimulatedPixBrCode,
  crc16Ccitt,
  validatePixKey,
} from "@/lib/fintech/pix";
import {
  signWebhookHeader,
  SlidingWindowRateLimiter,
  verifyPaymentToken,
} from "@/lib/fintech/security";
import { createProductionGroupState, createSeedGroupState } from "@/lib/fintech/seed";
import { buildWorkspaceSnapshot } from "@/lib/fintech/store";

const TEST_PAYMENT_SECRET = "test-payment-signing-secret-123456";
const TEST_WEBHOOK_SECRET = "test-webhook-hmac-secret-123456";

describe("fintech money & Pix validation", () => {
  it("distributes integer cent remainders deterministically without floating point drift", () => {
    const shares = splitEquallyCents(10_000, ["a", "b", "c"]);
    expect(shares).toEqual({ a: 3334, b: 3333, c: 3333 });
    expect(Object.values(shares).reduce((acc, v) => acc + v, 0)).toBe(10_000);
    expect(parseCurrencyInputToCents("R$ 1.250,75")).toBe(125_075);
    expect(parseCurrencyInputToCents("-50")).toBeNull();
  });

  it("validates real Pix key formats and blocks URL/injection payloads", () => {
    expect(validatePixKey("52998224725")?.kind).toBe("cpf");
    expect(validatePixKey("11111111111")).toBeNull();
    expect(validatePixKey("11222333000181")?.kind).toBe("cnpj");
    expect(validatePixKey("davi@clearsplit.sim")?.kind).toBe("email");
    expect(validatePixKey("+5571999112233")?.kind).toBe("phone");
    expect(validatePixKey("550e8400-e29b-41d4-a716-446655440000")?.kind).toBe("evp");
    expect(validatePixKey("https://evil.example/steal")).toBeNull();
    expect(validatePixKey("<script>alert(1)</script>")).toBeNull();
  });

  it("generates an EMVCo simulated Pix BR Code with a valid CRC16-CCITT checksum", () => {
    const code = buildSimulatedPixBrCode({
      pixKey: "davi@clearsplit.sim",
      receiverName: "Davi Andrade",
      amountCents: 24_300,
      txid: "pi_test_001",
    });
    const body = code.slice(0, -4);
    const crc = code.slice(-4);
    expect(code).toContain("SIMULATION ONLY");
    expect(crc).toBe(crc16Ccitt(body));
  });
});

describe("double-entry ledger, hash chain & debt simplification", () => {
  it("keeps the seeded ledger balanced and detects single-cent tampering in the SHA-256 chain", () => {
    const state = createSeedGroupState(1_765_000_000_000);
    const report = verifyLedgerIntegrity(state);
    expect(report.valid).toBe(true);
    expect(report.hashChainIntact).toBe(true);
    expect(report.netSumCents).toBe(0);

    const balances = computeMemberBalances(state);
    expect(Object.values(balances).reduce((a, b) => a + b, 0)).toBe(0);

    const debts = simplifyDebts(state.members, balances);
    expect(debts.length).toBeGreaterThan(0);
    expect(debts.every((d) => d.amountCents > 0)).toBe(true);

    state.journalEntries[0]!.lines[0]!.amountCents += 1;
    const tamperedReport = verifyLedgerIntegrity(state);
    expect(tamperedReport.valid).toBe(false);
    expect(tamperedReport.hashChainIntact).toBe(false);
  });

  it("edits and deletes expenses via balanced reversals while discounting parallel contributions", async () => {
    const state = createSeedGroupState(1_765_000_000_000);
    const updated = await updateExpenseById(state, "exp_guide", {
      title: "Group Outing Updated",
      category: "Activity",
      paidByMemberId: "m_lucas",
      amountCents: 40_000,
      participantIds: ["m_davi", "m_clara", "m_lucas", "m_sofia"],
    });
    expect(updated.ok).toBe(true);
    expect(verifyLedgerIntegrity(state).valid).toBe(true);

    const balancesAfterEdit = computeMemberBalances(state);
    expect(balancesAfterEdit.m_lucas).toBeGreaterThan(-20_000);

    const deleted = await deleteExpenseById(state, "exp_guide");
    expect(deleted.ok).toBe(true);
    expect(state.expenses.some((e) => e.id === "exp_guide")).toBe(false);
    expect(verifyLedgerIntegrity(state).valid).toBe(true);
  });

  it("updates leader Pix key for static QR generation and records partial cash payments cleanly", async () => {
    const state = createSeedGroupState(1_765_000_000_000);
    const updated = await updateLeaderSettings(state, { pixKey: "52998224725" });
    expect(updated.ok).toBe(true);
    expect(state.members[0]?.pixKey).toBe("52998224725");

    const realCode = buildPixBrCode({
      pixKey: "52998224725",
      receiverName: "Davi Andrade",
      amountCents: 32_300,
      txid: "pi_real_001",
    });
    expect(realCode).toContain("br.gov.bcb.pix");
    expect(realCode).not.toContain("SIMULATION ONLY");
    expect(realCode.slice(-4)).toBe(crc16Ccitt(realCode.slice(0, -4)));

    const cash = await recordManualPayment(
      state,
      {
        fromMemberId: "m_lucas",
        amountCents: 10_000,
        method: "cash",
      },
      TEST_PAYMENT_SECRET,
    );
    expect(cash.ok).toBe(true);
    expect(verifyLedgerIntegrity(state).valid).toBe(true);

    const debts = simplifyDebts(state.members, computeMemberBalances(state));
    const lucasDebt = debts.find((d) => d.fromMemberId === "m_lucas");
    expect(lucasDebt?.amountCents).toBe(2_000);
  });
});

describe("payment security: idempotency, anti-tamper, HMAC, anti-replay & race locks", () => {
  it("enforces Idempotency-Key replay and returns 409 Conflict on payload mismatch", async () => {
    const state = createSeedGroupState(1_765_000_000_000);
    const payload = {
      title: "Coffee Stop",
      category: "Food",
      paidByMemberId: "m_davi",
      amountCents: 6_000,
      participantIds: ["m_davi", "m_clara", "m_lucas"],
    };

    const first = await addExpenseIdempotent(state, payload, "idem-key-0001");
    expect(first.ok).toBe(true);
    expect(first.ok && first.status).toBe(201);

    const replay = await addExpenseIdempotent(state, payload, "idem-key-0001");
    expect(replay.ok).toBe(true);
    expect(replay.ok && replay.replayed).toBe(true);

    const conflict = await addExpenseIdempotent(
      state,
      { ...payload, amountCents: 9_000 },
      "idem-key-0001",
    );
    expect(conflict.ok).toBe(false);
    expect(!conflict.ok && conflict.status).toBe(409);
    expect(!conflict.ok && conflict.code).toBe("IDEMPOTENCY_CONFLICT");
  });

  it("blocks client-injected Pix destination or amount override when creating payment intents", async () => {
    const state = createSeedGroupState(1_765_000_000_000);
    const forgedAttempt = await createSignedPaymentIntent(
      state,
      {
        fromMemberId: "m_sofia",
        toMemberId: "m_davi",
        receiverPixKey: "hacker@evil.test",
        amountCents: 1,
      },
      "idem-intent-forged",
      TEST_PAYMENT_SECRET,
    );
    expect(forgedAttempt.ok).toBe(false);
    expect(!forgedAttempt.ok && forgedAttempt.status).toBe(400);
  });

  it("rejects forged HMAC, expired replay, destination redirect, and amount tamper on webhooks", async () => {
    const nowMs = 1_765_000_000_000;
    const nowSec = Math.floor(nowMs / 1000);
    const state = createSeedGroupState(nowMs);

    const created = await createSignedPaymentIntent(
      state,
      { fromMemberId: "m_sofia", toMemberId: "m_davi" },
      "idem-intent-sofia",
      TEST_PAYMENT_SECRET,
      nowMs,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const { intent } = created.data;
    expect(verifyPaymentToken(intent.paymentToken, TEST_PAYMENT_SECRET, nowMs).ok).toBe(true);

    const validBody = JSON.stringify({
      eventId: "evt_valid_001",
      type: "payment.succeeded",
      intentId: intent.id,
      amountCents: intent.amountCents,
      receiverPixKey: intent.receiverPixKeySnapshot,
      destinationFingerprint: intent.destinationFingerprint,
    });

    const badSig = await processSignedWebhook(
      state,
      validBody,
      signWebhookHeader(validBody, nowSec, "wrong-secret"),
      TEST_WEBHOOK_SECRET,
      TEST_PAYMENT_SECRET,
      nowMs,
    );
    expect(!badSig.ok && badSig.status === 401 && badSig.code === "WEBHOOK_INVALID_SIGNATURE").toBe(true);

    const expiredReplay = await processSignedWebhook(
      state,
      validBody,
      signWebhookHeader(validBody, nowSec - 400, TEST_WEBHOOK_SECRET),
      TEST_WEBHOOK_SECRET,
      TEST_PAYMENT_SECRET,
      nowMs,
    );
    expect(
      !expiredReplay.ok &&
        expiredReplay.status === 401 &&
        expiredReplay.code === "WEBHOOK_REPLAY_EXPIRED",
    ).toBe(true);

    const redirectBody = JSON.stringify({
      eventId: "evt_redirect_001",
      type: "payment.succeeded",
      intentId: intent.id,
      amountCents: intent.amountCents,
      receiverPixKey: "attacker@evil.test",
      destinationFingerprint: intent.destinationFingerprint,
    });
    const redirected = await processSignedWebhook(
      state,
      redirectBody,
      signWebhookHeader(redirectBody, nowSec, TEST_WEBHOOK_SECRET),
      TEST_WEBHOOK_SECRET,
      TEST_PAYMENT_SECRET,
      nowMs,
    );
    expect(
      !redirected.ok &&
        redirected.status === 409 &&
        redirected.code === "PAYMENT_TAMPER_DETECTED",
    ).toBe(true);

    const settled = await processSignedWebhook(
      state,
      validBody,
      signWebhookHeader(validBody, nowSec, TEST_WEBHOOK_SECRET),
      TEST_WEBHOOK_SECRET,
      TEST_PAYMENT_SECRET,
      nowMs,
    );
    expect(settled.ok && settled.data.intent.status === "settled").toBe(true);

    const duplicate = await processSignedWebhook(
      state,
      validBody,
      signWebhookHeader(validBody, nowSec, TEST_WEBHOOK_SECRET),
      TEST_WEBHOOK_SECRET,
      TEST_PAYMENT_SECRET,
      nowMs,
    );
    expect(duplicate.ok && duplicate.deduplicated).toBe(true);

    const refundBody = JSON.stringify({
      eventId: "evt_refund_001",
      type: "payment.refunded",
      intentId: intent.id,
      amountCents: intent.amountCents,
      receiverPixKey: intent.receiverPixKeySnapshot,
      destinationFingerprint: intent.destinationFingerprint,
    });
    const refunded = await processSignedWebhook(
      state,
      refundBody,
      signWebhookHeader(refundBody, nowSec, TEST_WEBHOOK_SECRET),
      TEST_WEBHOOK_SECRET,
      TEST_PAYMENT_SECRET,
      nowMs,
    );
    expect(refunded.ok && refunded.data.intent.status === "refunded").toBe(true);
    expect(verifyLedgerIntegrity(state).valid).toBe(true);
  });

  it("blocks double-spending under 5 concurrent parallel webhook deliveries", async () => {
    const nowMs = 1_765_000_000_000;
    const state = createSeedGroupState(nowMs);
    const created = await createSignedPaymentIntent(
      state,
      { fromMemberId: "m_sofia", toMemberId: "m_davi" },
      "idem-intent-race",
      TEST_PAYMENT_SECRET,
      nowMs,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const stress = await runConcurrencyStressTest(
      state,
      created.data.intent.id,
      TEST_WEBHOOK_SECRET,
      TEST_PAYMENT_SECRET,
      nowMs,
    );
    expect(stress.ok).toBe(true);
    if (!stress.ok) return;
    expect(stress.succeeded).toBe(1);
    expect(stress.blocked).toBe(4);
    expect(verifyLedgerIntegrity(state).valid).toBe(true);
  });

  it("enforces sliding-window rate limits", () => {
    const limiter = new SlidingWindowRateLimiter();
    expect(limiter.check("ip:1", 2, 60_000, 1000).allowed).toBe(true);
    expect(limiter.check("ip:1", 2, 60_000, 2000).allowed).toBe(true);
    const third = limiter.check("ip:1", 2, 60_000, 3000);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSec).toBeGreaterThan(0);
  });

  it("manages real group participants and strips sensitive PII/tokens from public snapshots (LGPD)", async () => {
    const state = createProductionGroupState({
      email: "davi@daviandrade.dev",
      name: "Davi Andrade",
    });
    const setKey = await updateLeaderSettings(state, { pixKey: "52998224725" });
    expect(setKey.ok).toBe(true);

    const added = await addGroupMember(state, { name: "Marina Costa" });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    const bill = await addExpenseIdempotent(
      state,
      {
        title: "Dinner",
        category: "Food",
        paidByMemberId: "m_leader",
        amountCents: 10_000,
        participantIds: ["m_leader", added.data.memberId],
      },
      "idem-prod-dinner",
    );
    expect(bill.ok).toBe(true);

    const blockedRemove = await removeGroupMember(state, added.data.memberId);
    expect(blockedRemove.ok).toBe(false);
    expect(!blockedRemove.ok && blockedRemove.code).toBe("MEMBER_HAS_BALANCE");

    const paid = await recordManualPayment(
      state,
      { fromMemberId: added.data.memberId, amountCents: 5_000, method: "cash" },
      TEST_PAYMENT_SECRET,
    );
    expect(paid.ok).toBe(true);

    const snapshot = buildWorkspaceSnapshot(state, true);
    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain("52998224725");
    expect(serialized).not.toContain("davi@daviandrade.dev");
    expect(serialized).not.toContain("paymentToken");
    expect(serialized).not.toContain("receiverPixKeySnapshot");
    expect(snapshot.group.paymentIntents[0]?.brCode).toBeNull();
  });
});
