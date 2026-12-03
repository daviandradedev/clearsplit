import { cache } from "react";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  image?: string | null;
};

export const getServerSessionUser = cache(async (): Promise<SessionUser | null> => {
  const auth = getAuth();
  if (!auth) return null;
  try {
    const requestHeaders = await headers();
    const session = await auth.api.getSession({
      headers: requestHeaders,
      query: { disableRefresh: true },
    });
    const email = session?.user?.email?.trim().toLowerCase();
    if (!email) return null;
    return {
      id: email,
      email,
      name: session?.user?.name?.trim() || email,
      image: session?.user?.image ?? null,
    };
  } catch {
    return null;
  }
});
