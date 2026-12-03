import { cookies } from "next/headers";
import { ClearSplitWorkspace } from "@/components/clearsplit-workspace";
import { getServerSessionUser } from "@/lib/api/auth";
import { buildWorkspaceSnapshot, loadWorkspace } from "@/lib/fintech/store";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getServerSessionUser();
  const cookieStore = await cookies();
  const visitorId = cookieStore.get("clearsplit_visitor")?.value ?? "initial_ssr_demo";
  const { state, persisted } = await loadWorkspace(
    user?.email ?? null,
    visitorId,
    user?.name ?? null,
  );
  const snapshot = buildWorkspaceSnapshot(state, persisted);
  const registeredName = user?.name?.trim() || user?.email || null;

  return (
    <ClearSplitWorkspace
      initialSnapshot={snapshot}
      signedIn={Boolean(user)}
      registeredName={registeredName}
    />
  );
}
