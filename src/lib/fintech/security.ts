import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const WEBHOOK_MAX_AGE_SECONDS = 300;
export const WEBHOOK_MAX_FUTURE_SKEW_SECONDS = 60;

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, val]) => val !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function hmacSha256Hex(input: string, secret: string): string {
  return createHmac("sha256", secret).update(input, "utf8").digest("hex");
}

export function timingSafeHexEquals(a: string, b: string): boolean {
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b) || a.length !== b.length) {
    return false;
  }
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export type DestinationBindingInput = {
  intentId: string;
  groupId: string;
  fromMemberId: string;
  toMemberId: string;
  amountCents: number;
  receiverPixKey: string;
  expiresAt: string;
};

export function computeDestinationFingerprint(input: DestinationBindingInput): string {
  return sha256Hex(
    canonicalJson({
      intentId: input.intentId,
      groupId: input.groupId,
      fromMemberId: input.fromMemberId,
      toMemberId: input.toMemberId,
      amountCents: input.amountCents,
      receiverPixKey: input.receiverPixKey,
      expiresAt: input.expiresAt,
    }),
  );
}

export type PaymentTokenPayload = {
  intentId: string;
  groupId: string;
  destinationFingerprint: string;
  expiresAtMs: number;
};

export function signPaymentToken(payload: PaymentTokenPayload, secret: string): string {
  const body = Buffer.from(canonicalJson(payload), "utf8").toString("base64url");
  const signature = hmacSha256Hex(body, secret);
  return `${body}.${signature}`;
}

export function verifyPaymentToken(
  token: string,
  secret: string,
  nowMs = Date.now(),
): { ok: true; payload: PaymentTokenPayload } | { ok: false; reason: "malformed" | "invalid_signature" | "expired" } {
  const parts = token.split(".");
  if (parts.length !== 2) return { ok: false, reason: "malformed" };
  const [body, sig] = parts;
  if (!body || !sig) return { ok: false, reason: "malformed" };
  const expected = hmacSha256Hex(body, secret);
  if (!timingSafeHexEquals(sig, expected)) {
    return { ok: false, reason: "invalid_signature" };
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as PaymentTokenPayload;
    if (
      typeof parsed.intentId !== "string" ||
      typeof parsed.groupId !== "string" ||
      typeof parsed.destinationFingerprint !== "string" ||
      typeof parsed.expiresAtMs !== "number"
    ) {
      return { ok: false, reason: "malformed" };
    }
    if (nowMs > parsed.expiresAtMs) {
      return { ok: false, reason: "expired" };
    }
    return { ok: true, payload: parsed };
  } catch {
    return { ok: false, reason: "malformed" };
  }
}

export function signWebhookHeader(rawBody: string, timestampSec: number, secret: string): string {
  const signedPayload = `${timestampSec}.${rawBody}`;
  const signature = hmacSha256Hex(signedPayload, secret);
  return `t=${timestampSec},v1=${signature}`;
}

export function verifyWebhookSignature(
  rawBody: string,
  header: string | null | undefined,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
): { ok: true; timestampSec: number } | { ok: false; reason: "missing_header" | "malformed_header" | "replay_expired" | "invalid_signature" } {
  if (!header) return { ok: false, reason: "missing_header" };
  const parts = Object.fromEntries(
    header
      .split(",")
      .map((part) => part.trim().split("="))
      .filter((pair): pair is [string, string] => pair.length === 2),
  );
  const timestampSec = Number(parts.t);
  const signature = parts.v1;
  if (!Number.isInteger(timestampSec) || !signature) {
    return { ok: false, reason: "malformed_header" };
  }
  const age = nowSec - timestampSec;
  if (age > WEBHOOK_MAX_AGE_SECONDS || age < -WEBHOOK_MAX_FUTURE_SKEW_SECONDS) {
    return { ok: false, reason: "replay_expired" };
  }
  const expected = hmacSha256Hex(`${timestampSec}.${rawBody}`, secret);
  if (!timingSafeHexEquals(signature, expected)) {
    return { ok: false, reason: "invalid_signature" };
  }
  return { ok: true, timestampSec };
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  check(key: string, limit: number, windowMs: number, nowMs = Date.now()) {
    const cutoff = nowMs - windowMs;
    const recent = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= limit) {
      const oldest = recent[0] ?? nowMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
      this.buckets.set(key, recent);
      return { allowed: false as const, remaining: 0, retryAfterSec };
    }
    recent.push(nowMs);
    this.buckets.set(key, recent);
    return {
      allowed: true as const,
      remaining: Math.max(0, limit - recent.length),
      retryAfterSec: 0,
    };
  }
}

const DEFAULT_DEV_PAYMENT_SECRET = "clearsplit-dev-payment-signing-secret-do-not-use-in-prod";
const DEFAULT_DEV_WEBHOOK_SECRET = "clearsplit-dev-webhook-hmac-secret-do-not-use-in-prod";

function resolveSigningSecret(envName: string, scope: string, devFallback: string): string {
  const configured = process.env[envName]?.trim();
  if (configured && configured.length >= 16) return configured;
  const authSecret = process.env.BETTER_AUTH_SECRET?.trim();
  if (authSecret && authSecret.length >= 16) {
    return sha256Hex(`clearsplit:${scope}:${authSecret}`);
  }
  return devFallback;
}

export function getPaymentSigningSecret(): string {
  return resolveSigningSecret(
    "CLEARSPLIT_PAYMENT_SIGNING_SECRET",
    "payment",
    DEFAULT_DEV_PAYMENT_SECRET,
  );
}

export function getWebhookSigningSecret(): string {
  return resolveSigningSecret(
    "CLEARSPLIT_WEBHOOK_SECRET",
    "webhook",
    DEFAULT_DEV_WEBHOOK_SECRET,
  );
}
