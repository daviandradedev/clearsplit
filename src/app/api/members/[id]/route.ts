import { NextRequest } from "next/server";
import { runWorkspaceMutation } from "@/lib/api/http";
import { removeGroupMember } from "@/lib/fintech/engine";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  return runWorkspaceMutation(
    request,
    {
      rateBucket: "members",
      rateMessage: "Too many member requests",
      requireAuth: true,
      authMessage: "Sign in to manage group participants",
      setCookie: false,
    },
    ({ group }) => removeGroupMember(group, id),
  );
}
