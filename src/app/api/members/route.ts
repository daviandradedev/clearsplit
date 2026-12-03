import { NextRequest } from "next/server";
import { runWorkspaceMutation } from "@/lib/api/http";
import { addGroupMember } from "@/lib/fintech/engine";

export async function POST(request: NextRequest) {
  return runWorkspaceMutation(
    request,
    {
      rateBucket: "members",
      rateMessage: "Too many member requests",
      requireAuth: true,
      authMessage: "Sign in to manage group participants",
      parseJson: true,
      setCookie: false,
    },
    ({ group, body }) => addGroupMember(group, body),
  );
}
