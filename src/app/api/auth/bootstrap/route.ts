import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { appBaseUrlForHost, sanitizeRelativeNextPath } from "@/lib/auth-public";

export async function GET(request: NextRequest) {
  const host = request.headers.get("host");
  const baseUrl = appBaseUrlForHost(host);
  const nextPath = sanitizeRelativeNextPath(request.nextUrl.searchParams.get("next"));
  const token = request.nextUrl.searchParams.get("ott")?.trim();

  if (!token) {
    return NextResponse.redirect(new URL(nextPath, baseUrl));
  }

  const auth = getAuth();
  if (!auth) {
    return NextResponse.redirect(new URL(nextPath, baseUrl));
  }

  try {
    const verification = await auth.api.verifyOneTimeToken({
      body: { token },
      asResponse: true,
    });
    const redirect = NextResponse.redirect(new URL(nextPath, baseUrl));
    const setCookies = verification.headers.getSetCookie();
    for (const cookie of setCookies) {
      redirect.headers.append("set-cookie", cookie);
    }
    return redirect;
  } catch {
    return NextResponse.redirect(new URL(nextPath, baseUrl));
  }
}
