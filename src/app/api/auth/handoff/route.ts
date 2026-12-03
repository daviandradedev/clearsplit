import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { authHubUrlForHost } from "@/lib/auth-public";

export async function GET(request: NextRequest) {
  const host = request.headers.get("host");
  const hubUrl = authHubUrlForHost(host);
  const fallback = new URL("/account", hubUrl);

  const auth = getAuth();
  if (!auth) return NextResponse.redirect(fallback);

  try {
    const generated = await auth.api.generateOneTimeToken({
      headers: request.headers,
    });
    const token = generated?.token;
    if (!token) return NextResponse.redirect(fallback);
    const target = new URL("/api/auth/bootstrap", hubUrl);
    target.searchParams.set("ott", token);
    target.searchParams.set("next", "/account");
    return NextResponse.redirect(target);
  } catch {
    return NextResponse.redirect(fallback);
  }
}
