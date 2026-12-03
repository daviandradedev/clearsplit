import { NextRequest } from "next/server";
import { runWorkspaceMutation } from "@/lib/api/http";
import { addExpenseIdempotent } from "@/lib/fintech/engine";

export async function POST(request: NextRequest) {
  const idemKey = request.headers.get("idempotency-key");
  return runWorkspaceMutation(
    request,
    {
      rateBucket: "expenses",
      rateMessage: "Too many expense requests",
      parseJson: true,
    },
    ({ group, body }) => addExpenseIdempotent(group, body, idemKey),
  );
}
