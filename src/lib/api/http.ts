import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser, type SessionUser } from "@/lib/api/auth";
import type { EngineResult } from "@/lib/fintech/engine";
import type { GroupState } from "@/lib/fintech/ledger";
import { buildWorkspaceSnapshot, getRateLimiter, mutateWorkspace } from "@/lib/fintech/store";

export const VISITOR_COOKIE = "clearsplit_visitor";

export function resolveVisitorId(request: NextRequest) {
  const existing = request.cookies.get(VISITOR_COOKIE)?.value?.trim();
  if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) {
    return { visitorId: existing, isNew: false };
  }
  return { visitorId: randomUUID(), isNew: true };
}

export function attachVisitorCookie(
  response: NextResponse,
  visitorId: string,
  isNew: boolean,
): NextResponse {
  if (!isNew) return response;
  response.cookies.set(VISITOR_COOKIE, visitorId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
  return response;
}

export function checkRateLimit(
  bucket: string,
  actorKey: string,
  limit: number,
  message: string,
  windowMs = 60_000,
): NextResponse | null {
  const rate = getRateLimiter().check(`${bucket}:${actorKey}`, limit, windowMs);
  if (rate.allowed) return null;
  return NextResponse.json(
    { code: "RATE_LIMITED", error: message },
    { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } },
  );
}

export async function parseJsonBody(
  request: NextRequest,
): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  try {
    return { ok: true, data: await request.json() };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { code: "MALFORMED_JSON", error: "Request body must be valid JSON" },
        { status: 400 },
      ),
    };
  }
}

export function engineResultResponse<T extends Record<string, unknown>>(
  result: EngineResult<T>,
  state: GroupState,
  persisted: boolean,
  extra?: Record<string, unknown>,
): NextResponse {
  const snapshot = buildWorkspaceSnapshot(state, persisted);
  if (!result.ok) {
    return NextResponse.json(
      {
        ...extra,
        code: result.code,
        error: result.error,
        snapshot,
      },
      { status: result.status },
    );
  }
  return NextResponse.json(
    {
      ...extra,
      ...result.data,
      ...(result.replayed !== undefined ? { replayed: result.replayed } : {}),
      ...(result.deduplicated !== undefined ? { deduplicated: result.deduplicated } : {}),
      snapshot,
    },
    { status: result.status },
  );
}

type MutationOptions = {
  rateBucket: string;
  rateLimit?: number;
  rateMessage?: string;
  requireAuth?: boolean;
  authMessage?: string;
  parseJson?: boolean;
  setCookie?: boolean;
};

export async function runWorkspaceMutation<T extends Record<string, unknown>>(
  request: NextRequest,
  options: MutationOptions,
  mutator: (ctx: {
    group: GroupState;
    user: SessionUser | null;
    body: unknown;
  }) => Promise<EngineResult<T>> | EngineResult<T>,
): Promise<NextResponse> {
  const user = await getServerSessionUser();
  if (options.requireAuth && !user) {
    return NextResponse.json(
      { code: "AUTH_REQUIRED", error: options.authMessage ?? "Authentication required" },
      { status: 401 },
    );
  }

  const { visitorId, isNew } = resolveVisitorId(request);
  const limited = checkRateLimit(
    options.rateBucket,
    user?.email ?? visitorId,
    options.rateLimit ?? 30,
    options.rateMessage ?? "Too many requests",
  );
  if (limited) return limited;

  let body: unknown = undefined;
  if (options.parseJson) {
    const parsed = await parseJsonBody(request);
    if (!parsed.ok) return parsed.response;
    body = parsed.data;
  }

  const { result, state, persisted } = await mutateWorkspace(
    user?.email ?? null,
    visitorId,
    (group) => mutator({ group, user, body }),
    user?.name ?? null,
  );

  const response = engineResultResponse(result, state, persisted);
  return options.setCookie === false ? response : attachVisitorCookie(response, visitorId, isNew);
}
