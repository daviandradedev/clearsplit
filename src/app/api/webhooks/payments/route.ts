import { NextRequest } from "next/server";
import { runWorkspaceMutation } from "@/lib/api/http";
import { processSignedWebhook } from "@/lib/fintech/engine";
import { getPaymentSigningSecret, getWebhookSigningSecret } from "@/lib/fintech/security";

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signatureHeader = request.headers.get("x-clearsplit-signature");
  return runWorkspaceMutation(
    request,
    {
      rateBucket: "webhook",
      rateLimit: 60,
      rateMessage: "Webhook rate limit exceeded",
      setCookie: false,
    },
    ({ group }) =>
      processSignedWebhook(
        group,
        rawBody,
        signatureHeader,
        getWebhookSigningSecret(),
        getPaymentSigningSecret(),
      ),
  );
}
