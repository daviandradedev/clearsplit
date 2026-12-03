import { NextRequest } from "next/server";
import { runWorkspaceMutation } from "@/lib/api/http";
import { recordManualPayment } from "@/lib/fintech/engine";
import { getPaymentSigningSecret } from "@/lib/fintech/security";

export async function POST(request: NextRequest) {
  return runWorkspaceMutation(
    request,
    {
      rateBucket: "manual",
      rateMessage: "Too many payment requests",
      requireAuth: true,
      authMessage: "Sign in to record real payments",
      parseJson: true,
      setCookie: false,
    },
    ({ group, body }) => recordManualPayment(group, body, getPaymentSigningSecret()),
  );
}
