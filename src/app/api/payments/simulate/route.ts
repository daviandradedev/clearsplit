import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getServerSessionUser } from "@/lib/api/auth";
import {
  checkRateLimit,
  engineResultResponse,
  parseJsonBody,
  resolveVisitorId,
} from "@/lib/api/http";
import {
  processSignedWebhook,
  runConcurrencyStressTest,
  type EngineResult,
} from "@/lib/fintech/engine";
import {
  getPaymentSigningSecret,
  getWebhookSigningSecret,
  signWebhookHeader,
} from "@/lib/fintech/security";
import { mutateWorkspace } from "@/lib/fintech/store";

const simulateSchema = z
  .object({
    intentId: z.string().trim().min(4).max(128),
    scenario: z.enum([
      "settle",
      "duplicate_webhook",
      "refund",
      "tamper_destination",
      "tamper_amount",
      "invalid_hmac",
      "replay_expired",
      "race_condition_5x",
    ]),
  })
  .strict();

export async function POST(request: NextRequest) {
  const user = await getServerSessionUser();
  const { visitorId } = resolveVisitorId(request);
  const limited = checkRateLimit(
    "sim",
    user?.email ?? visitorId,
    40,
    "Simulation rate limit exceeded",
  );
  if (limited) return limited;

  const parsedJson = await parseJsonBody(request);
  if (!parsedJson.ok) return parsedJson.response;

  const parsed = simulateSchema.safeParse(parsedJson.data);
  if (!parsed.success) {
    return NextResponse.json(
      { code: "INVALID_SIMULATION", error: "Invalid scenario" },
      { status: 400 },
    );
  }

  const { intentId, scenario } = parsed.data;
  if (
    process.env.NODE_ENV === "production" &&
    scenario !== "settle" &&
    scenario !== "refund"
  ) {
    return NextResponse.json(
      { code: "ACTION_UNAVAILABLE", error: "Action unavailable in production" },
      { status: 403 },
    );
  }

  const webhookSecret = getWebhookSigningSecret();
  const paymentSecret = getPaymentSigningSecret();
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);

  const { result, state, persisted } = await mutateWorkspace<EngineResult<Record<string, unknown>>>(
    user?.email ?? null,
    visitorId,
    async (group) => {
      const intent = group.paymentIntents.find((p) => p.id === intentId);
      if (!intent) {
        return {
          ok: false as const,
          status: 404,
          code: "INTENT_NOT_FOUND",
          error: "Payment intent not found",
        };
      }

      if (scenario === "race_condition_5x") {
        const stress = await runConcurrencyStressTest(
          group,
          intent.id,
          webhookSecret,
          paymentSecret,
          nowMs,
        );
        return {
          ok: true as const,
          status: 200,
          data: {
            raceSummary: stress.ok
              ? {
                  totalAttempts: stress.totalAttempts,
                  succeeded: stress.succeeded,
                  blocked: stress.blocked,
                }
              : null,
          },
        };
      }

      const existingEventId = Object.values(group.webhookEvents).find(
        (ev) => ev.intentId === intent.id && ev.type === "payment.succeeded",
      )?.eventId;

      const eventId =
        scenario === "duplicate_webhook" && existingEventId
          ? existingEventId
          : `evt_sim_${randomUUID().slice(0, 10)}`;

      const rawBody = JSON.stringify({
        eventId,
        type: scenario === "refund" ? ("payment.refunded" as const) : ("payment.succeeded" as const),
        intentId: intent.id,
        amountCents:
          scenario === "tamper_amount" ? Math.max(1, intent.amountCents - 5000) : intent.amountCents,
        receiverPixKey:
          scenario === "tamper_destination"
            ? "attacker@evil-redirect.test"
            : intent.receiverPixKeySnapshot,
        destinationFingerprint: intent.destinationFingerprint,
      });

      const headerSecret = scenario === "invalid_hmac" ? "wrong-forged-secret" : webhookSecret;
      const headerTime = scenario === "replay_expired" ? nowSec - 600 : nowSec;
      const header = signWebhookHeader(rawBody, headerTime, headerSecret);

      return processSignedWebhook(group, rawBody, header, webhookSecret, paymentSecret, nowMs);
    },
    user?.name ?? null,
  );

  return engineResultResponse(result, state, persisted, { ok: result.ok, scenario });
}
