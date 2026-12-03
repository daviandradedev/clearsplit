import { NextRequest } from "next/server";
import { runWorkspaceMutation } from "@/lib/api/http";
import { deleteExpenseById, updateExpenseById } from "@/lib/fintech/engine";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return runWorkspaceMutation(
    request,
    {
      rateBucket: "expenses",
      rateLimit: 40,
      rateMessage: "Too many expense requests",
      parseJson: true,
    },
    ({ group, body }) => updateExpenseById(group, id, body),
  );
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return runWorkspaceMutation(
    request,
    {
      rateBucket: "expenses",
      rateLimit: 40,
      rateMessage: "Too many expense requests",
    },
    ({ group }) => deleteExpenseById(group, id),
  );
}
