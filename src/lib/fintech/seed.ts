import { appendSettlementEntry, createSignedIntentRecord } from "@/lib/fintech/engine";
import { recordExpenseInLedger, type GroupState, type Member } from "@/lib/fintech/ledger";
import { splitEquallyCents } from "@/lib/fintech/money";
import { validatePixKey } from "@/lib/fintech/pix";
import { getPaymentSigningSecret } from "@/lib/fintech/security";

function buildMember(input: {
  id: string;
  name: string;
  email: string;
  role: "leader" | "member";
  pixKey: string;
}): Member {
  const validated = validatePixKey(input.pixKey);
  if (!validated) {
    throw new Error(`Invalid seed Pix key for ${input.id}`);
  }
  return {
    id: input.id,
    name: input.name,
    email: input.email,
    role: input.role,
    pixKey: validated.normalized,
    pixKeyKind: validated.kind,
    pixKeyMasked: validated.masked,
  };
}

export function createSeedGroupState(nowMs = Date.now()): GroupState {
  const secret = getPaymentSigningSecret();
  const members: Member[] = [
    buildMember({
      id: "m_davi",
      name: "Davi Andrade",
      email: "davi@clearsplit.sim",
      role: "leader",
      pixKey: "davi@clearsplit.sim",
    }),
    buildMember({
      id: "m_clara",
      name: "Clara Mendes",
      email: "clara@clearsplit.sim",
      role: "member",
      pixKey: "+5571999112233",
    }),
    buildMember({
      id: "m_lucas",
      name: "Lucas Rocha",
      email: "lucas@clearsplit.sim",
      role: "member",
      pixKey: "52998224725",
    }),
    buildMember({
      id: "m_sofia",
      name: "Sofia Lima",
      email: "sofia@clearsplit.sim",
      role: "member",
      pixKey: "550e8400-e29b-41d4-a716-446655440000",
    }),
    buildMember({
      id: "m_rafael",
      name: "Rafael Alves",
      email: "rafael@clearsplit.sim",
      role: "member",
      pixKey: "rafael@clearsplit.sim",
    }),
    buildMember({
      id: "m_bia",
      name: "Bia Ferreira",
      email: "bia@clearsplit.sim",
      role: "member",
      pixKey: "bia@clearsplit.sim",
    }),
  ];

  const state: GroupState = {
    id: "grp_chapada_demo",
    name: "Chapada Diamantina Weekend",
    currency: "BRL",
    createdAt: new Date(nowMs - 4 * 24 * 60 * 60 * 1000).toISOString(),
    members,
    expenses: [],
    journalEntries: [],
    paymentIntents: [],
    webhookEvents: {},
    idempotencyKeys: {},
    securityEvents: [],
  };

  const allIds = members.map((m) => m.id);
  const seedExpenses = [
    {
      expenseId: "exp_cabin",
      entryId: "je_001",
      title: "Lencois Mountain House (2 nights)",
      category: "Lodging",
      paidByMemberId: "m_davi",
      amountCents: 120_000,
      offsetMs: 72 * 60 * 60 * 1000,
    },
    {
      expenseId: "exp_bbq",
      entryId: "je_002",
      title: "Saturday Barbecue & Drinks",
      category: "Food",
      paidByMemberId: "m_davi",
      amountCents: 42_000,
      offsetMs: 48 * 60 * 60 * 1000,
    },
    {
      expenseId: "exp_fuel",
      entryId: "je_003",
      title: "Highway Fuel & Tolls",
      category: "Transport",
      paidByMemberId: "m_clara",
      amountCents: 30_000,
      offsetMs: 36 * 60 * 60 * 1000,
    },
    {
      expenseId: "exp_guide",
      entryId: "je_004",
      title: "Trail Guide (Pai Inacio)",
      category: "Activity",
      paidByMemberId: "m_lucas",
      amountCents: 24_000,
      offsetMs: 20 * 60 * 60 * 1000,
    },
  ];

  for (const exp of seedExpenses) {
    recordExpenseInLedger(state, {
      expenseId: exp.expenseId,
      entryId: exp.entryId,
      title: exp.title,
      category: exp.category,
      paidByMemberId: exp.paidByMemberId,
      amountCents: exp.amountCents,
      shares: splitEquallyCents(exp.amountCents, allIds),
      createdAt: new Date(nowMs - exp.offsetMs).toISOString(),
    });
  }

  const davi = members[0]!;
  const seedSettlements = [
    {
      intentId: "pi_demo_settled",
      entryId: "je_005",
      fromMemberId: "m_clara",
      fromName: "Clara Mendes",
      amountCents: 6_000,
      method: "pix" as const,
      offsetHours: 6,
      webhookEventId: "evt_demo_clara_001",
    },
    {
      intentId: "pi_demo_cash",
      entryId: "je_006",
      fromMemberId: "m_rafael",
      fromName: "Rafael Alves",
      amountCents: 16_000,
      method: "cash" as const,
      offsetHours: 4,
    },
  ];

  for (const item of seedSettlements) {
    const settledAt = new Date(nowMs - item.offsetHours * 60 * 60 * 1000).toISOString();
    const expiresMs = nowMs - (item.offsetHours - 1) * 60 * 60 * 1000;
    const intent = createSignedIntentRecord({
      intentId: item.intentId,
      groupId: state.id,
      fromMemberId: item.fromMemberId,
      receiver: davi,
      amountCents: item.amountCents,
      status: "settled",
      paymentMethod: item.method,
      createdAt: settledAt,
      expiresAt: new Date(expiresMs).toISOString(),
      tokenExpiresAtMs: expiresMs,
      settledAt,
      settlementEntryId: item.entryId,
      paymentSecret: secret,
    });

    appendSettlementEntry(state, {
      id: item.entryId,
      type: "settlement",
      description: `${item.method === "cash" ? "Cash" : "Pix"} settlement: ${item.fromName} -> ${davi.name}`,
      referenceId: intent.id,
      fromMemberId: item.fromMemberId,
      toMemberId: davi.id,
      amountCents: item.amountCents,
      createdAt: settledAt,
    });

    state.paymentIntents.push(intent);
    if (item.webhookEventId) {
      state.webhookEvents[item.webhookEventId] = {
        eventId: item.webhookEventId,
        intentId: intent.id,
        type: "payment.succeeded",
        processedAt: settledAt,
      };
    }
  }

  state.securityEvents.push({
    id: "sec_seed_001",
    code: "PAYMENT_SETTLED_VERIFIED",
    outcome: "allowed",
    summary: "Verified HMAC-SHA256 + destination fingerprint for Clara Mendes -> Davi Andrade",
    createdAt: new Date(nowMs - 6 * 60 * 60 * 1000).toISOString(),
  });

  return state;
}

export function createProductionGroupState(
  owner: { email: string; name?: string | null },
  nowMs = Date.now(),
): GroupState {
  const normalizedEmail = owner.email.trim().toLowerCase();
  const displayName = owner.name?.trim() || normalizedEmail.split("@")[0] || "Leader";
  const validated = validatePixKey(normalizedEmail);
  const leader: Member = {
    id: "m_leader",
    name: displayName,
    email: normalizedEmail,
    role: "leader",
    pixKey: validated?.normalized ?? normalizedEmail,
    pixKeyKind: validated?.kind ?? "email",
    pixKeyMasked: validated?.masked ?? normalizedEmail,
  };

  return {
    id: `grp_${normalizedEmail.replace(/[^a-z0-9]/g, "").slice(0, 12) || "main"}`,
    name: displayName,
    currency: "BRL",
    createdAt: new Date(nowMs).toISOString(),
    members: [leader],
    expenses: [],
    journalEntries: [],
    paymentIntents: [],
    webhookEvents: {},
    idempotencyKeys: {},
    securityEvents: [],
  };
}
