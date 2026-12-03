import { NextRequest } from "next/server";
import { runWorkspaceMutation } from "@/lib/api/http";
import { createSignedPaymentIntent } from "@/lib/fintech/engine";
import { getPaymentSigningSecret } from "@/lib/fintech/security";

export async function POST(request: NextRequest) {
  const idemKey = request.headers.get("idempotency-key");
  return runWorkspaceMutation(
    request,
    {
      rateBucket: "intents",
      rateMessage: "Too many payment intent requests",
      parseJson: true,
    },
    ({ group, body }) =>
      createSignedPaymentIntent(group, body, idemKey, getPaymentSigningSecret()),
  );
}
