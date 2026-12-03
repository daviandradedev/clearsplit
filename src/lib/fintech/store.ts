import {
  computeMemberBalances,
  simplifyDebts,
  verifyLedgerIntegrity,
  type DebtTransfer,
  type ExpenseRecord,
  type GroupState,
  type LedgerIntegrityReport,
  type PaymentIntentStatus,
  type PaymentMethod,
} from "@/lib/fintech/ledger";
import { isDemoPixKey, type PixKeyKind } from "@/lib/fintech/pix";
import { createProductionGroupState, createSeedGroupState } from "@/lib/fintech/seed";
import { SlidingWindowRateLimiter } from "@/lib/fintech/security";
import { getAppPool } from "@/lib/db";

export type PublicMember = {
  id: string;
  name: string;
  role: "leader" | "member";
  pixKeyKind: PixKeyKind;
  pixKeyMasked: string;
};

export type PublicPaymentIntent = {
  id: string;
  groupId: string;
  fromMemberId: string;
  toMemberId: string;
  amountCents: number;
  currency: "BRL";
  receiverPixKeyMasked: string;
  brCode: string | null;
  isDemoKey: boolean;
  status: PaymentIntentStatus;
  paymentMethod?: PaymentMethod;
  createdAt: string;
  expiresAt: string;
  settledAt: string | null;
  refundedAt: string | null;
};

export type PublicGroupState = {
  id: string;
  name: string;
  currency: "BRL";
  createdAt: string;
  members: PublicMember[];
  expenses: ExpenseRecord[];
  paymentIntents: PublicPaymentIntent[];
};

export type PublicWorkspaceSnapshot = {
  persisted: boolean;
  group: PublicGroupState;
  balances: Record<string, number>;
  debts: DebtTransfer[];
  integrity: LedgerIntegrityReport;
};

const globalForStore = globalThis as typeof globalThis & {
  __clearSplitMemoryWorkspaces?: Map<string, GroupState>;
  __clearSplitRateLimiter?: SlidingWindowRateLimiter;
  __clearSplitSchemaReady?: boolean;
};

function memoryWorkspaces() {
  if (!globalForStore.__clearSplitMemoryWorkspaces) {
    globalForStore.__clearSplitMemoryWorkspaces = new Map();
  }
  return globalForStore.__clearSplitMemoryWorkspaces;
}

export function getRateLimiter() {
  if (!globalForStore.__clearSplitRateLimiter) {
    globalForStore.__clearSplitRateLimiter = new SlidingWindowRateLimiter();
  }
  return globalForStore.__clearSplitRateLimiter;
}

async function ensureWorkspaceTable() {
  const pool = getAppPool();
  if (!pool || globalForStore.__clearSplitSchemaReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS clearsplit_workspaces (
      owner_email TEXT PRIMARY KEY,
      state_json JSONB NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  globalForStore.__clearSplitSchemaReady = true;
}

export function buildWorkspaceSnapshot(
  state: GroupState,
  persisted: boolean,
): PublicWorkspaceSnapshot {
  const balances = computeMemberBalances(state);
  const debts = simplifyDebts(state.members, balances);
  const integrity = verifyLedgerIntegrity(state);

  const publicGroup: PublicGroupState = {
    id: state.id,
    name: state.name,
    currency: state.currency,
    createdAt: state.createdAt,
    members: state.members.map((m) => ({
      id: m.id,
      name: m.name,
      role: m.role,
      pixKeyKind: m.pixKeyKind,
      pixKeyMasked: m.pixKeyMasked,
    })),
    expenses: state.expenses,
    paymentIntents: state.paymentIntents.map((pi) => ({
      id: pi.id,
      groupId: pi.groupId,
      fromMemberId: pi.fromMemberId,
      toMemberId: pi.toMemberId,
      amountCents: pi.amountCents,
      currency: pi.currency,
      receiverPixKeyMasked: pi.receiverPixKeyMasked,
      brCode: pi.status === "pending" ? pi.brCode : null,
      isDemoKey: isDemoPixKey(pi.receiverPixKeySnapshot),
      status: pi.status,
      paymentMethod: pi.paymentMethod,
      createdAt: pi.createdAt,
      expiresAt: pi.expiresAt,
      settledAt: pi.settledAt,
      refundedAt: pi.refundedAt,
    })),
  };

  return {
    persisted,
    group: publicGroup,
    balances,
    debts,
    integrity,
  };
}

function createInitialState(ownerEmail: string | null, ownerName?: string | null): GroupState {
  if (ownerEmail) {
    return createProductionGroupState({ email: ownerEmail, name: ownerName });
  }
  return createSeedGroupState();
}

function getOrInitMemoryWorkspace(
  ownerEmail: string | null,
  visitorId: string,
  ownerName?: string | null,
): GroupState {
  const mem = memoryWorkspaces();
  const key = ownerEmail ? `user:${ownerEmail}` : `visitor:${visitorId}`;
  const existing = mem.get(key);
  if (existing) return existing;
  const initial = createInitialState(ownerEmail, ownerName);
  mem.set(key, initial);
  return initial;
}

export async function loadWorkspace(
  ownerEmail: string | null,
  visitorId: string,
  ownerName?: string | null,
) {
  const pool = ownerEmail ? getAppPool() : null;
  if (ownerEmail && pool) {
    try {
      await ensureWorkspaceTable();
      const res = await pool.query<{ state_json: GroupState }>(
        "SELECT state_json FROM clearsplit_workspaces WHERE owner_email = $1",
        [ownerEmail],
      );
      if (res.rows[0]?.state_json) {
        return { state: res.rows[0].state_json, persisted: true };
      }
      const initial = createInitialState(ownerEmail, ownerName);
      await pool.query(
        "INSERT INTO clearsplit_workspaces (owner_email, state_json, version) VALUES ($1, $2::jsonb, 1) ON CONFLICT (owner_email) DO NOTHING",
        [ownerEmail, JSON.stringify(initial)],
      );
      return { state: initial, persisted: true };
    } catch {
      return { state: getOrInitMemoryWorkspace(ownerEmail, visitorId, ownerName), persisted: false };
    }
  }

  return { state: getOrInitMemoryWorkspace(ownerEmail, visitorId, ownerName), persisted: false };
}

export async function mutateWorkspace<T>(
  ownerEmail: string | null,
  visitorId: string,
  mutator: (state: GroupState) => Promise<T> | T,
  ownerName?: string | null,
): Promise<{ result: T; state: GroupState; persisted: boolean }> {
  const pool = ownerEmail ? getAppPool() : null;
  if (ownerEmail && pool) {
    try {
      await ensureWorkspaceTable();
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        let res = await client.query<{ state_json: GroupState }>(
          "SELECT state_json FROM clearsplit_workspaces WHERE owner_email = $1 FOR UPDATE",
          [ownerEmail],
        );
        let state = res.rows[0]?.state_json;
        if (!state) {
          state = createInitialState(ownerEmail, ownerName);
          await client.query(
            "INSERT INTO clearsplit_workspaces (owner_email, state_json, version) VALUES ($1, $2::jsonb, 1) ON CONFLICT (owner_email) DO NOTHING",
            [ownerEmail, JSON.stringify(state)],
          );
          res = await client.query<{ state_json: GroupState }>(
            "SELECT state_json FROM clearsplit_workspaces WHERE owner_email = $1 FOR UPDATE",
            [ownerEmail],
          );
          state = res.rows[0]?.state_json ?? state;
        }
        const result = await mutator(state);
        await client.query(
          "UPDATE clearsplit_workspaces SET state_json = $2::jsonb, version = version + 1, updated_at = NOW() WHERE owner_email = $1",
          [ownerEmail, JSON.stringify(state)],
        );
        await client.query("COMMIT");
        return { result, state, persisted: true };
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    } catch {
      const fallback = getOrInitMemoryWorkspace(ownerEmail, visitorId, ownerName);
      const result = await mutator(fallback);
      return { result, state: fallback, persisted: false };
    }
  }

  const state = getOrInitMemoryWorkspace(ownerEmail, visitorId, ownerName);
  const result = await mutator(state);
  return { result, state, persisted: false };
}

export async function resetWorkspace(
  ownerEmail: string | null,
  visitorId: string,
  ownerName?: string | null,
) {
  const fresh = createInitialState(ownerEmail, ownerName);
  const pool = ownerEmail ? getAppPool() : null;
  if (ownerEmail && pool) {
    try {
      await ensureWorkspaceTable();
      await pool.query(
        "INSERT INTO clearsplit_workspaces (owner_email, state_json, version, updated_at) VALUES ($1, $2::jsonb, 1, NOW()) ON CONFLICT (owner_email) DO UPDATE SET state_json = EXCLUDED.state_json, version = clearsplit_workspaces.version + 1, updated_at = NOW()",
        [ownerEmail, JSON.stringify(fresh)],
      );
      return { state: fresh, persisted: true };
    } catch {
      memoryWorkspaces().set(`user:${ownerEmail}`, fresh);
      return { state: fresh, persisted: false };
    }
  }
  const key = ownerEmail ? `user:${ownerEmail}` : `visitor:${visitorId}`;
  memoryWorkspaces().set(key, fresh);
  return { state: fresh, persisted: false };
}
