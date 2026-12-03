import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/api/auth";
import { attachVisitorCookie, resolveVisitorId, runWorkspaceMutation } from "@/lib/api/http";
import { updateLeaderSettings } from "@/lib/fintech/engine";
import { buildWorkspaceSnapshot, loadWorkspace, resetWorkspace } from "@/lib/fintech/store";

export async function GET(request: NextRequest) {
  const user = await getServerSessionUser();
  const { visitorId, isNew } = resolveVisitorId(request);
  const { state, persisted } = await loadWorkspace(
    user?.email ?? null,
    visitorId,
    user?.name ?? null,
  );
  return attachVisitorCookie(
    NextResponse.json(buildWorkspaceSnapshot(state, persisted)),
    visitorId,
    isNew,
  );
}

export async function PATCH(request: NextRequest) {
  return runWorkspaceMutation(
    request,
    {
      rateBucket: "leader",
      rateMessage: "Too many update requests",
      requireAuth: true,
      authMessage: "Sign in to register a real Pix key",
      parseJson: true,
      setCookie: false,
    },
    ({ group, body }) => updateLeaderSettings(group, body),
  );
}

export async function DELETE(request: NextRequest) {
  const user = await getServerSessionUser();
  const { visitorId, isNew } = resolveVisitorId(request);
  const { state, persisted } = await resetWorkspace(
    user?.email ?? null,
    visitorId,
    user?.name ?? null,
  );
  return attachVisitorCookie(
    NextResponse.json(buildWorkspaceSnapshot(state, persisted)),
    visitorId,
    isNew,
  );
}
