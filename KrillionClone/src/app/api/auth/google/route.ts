import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getAppUrl } from "@/lib/server/env";

export async function GET() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const appUrl = getAppUrl();

  if (!clientId) {
    return NextResponse.redirect(
      new URL("/account?error=missing_google_oauth", appUrl)
    );
  }

  const state = crypto.randomBytes(24).toString("hex");
  const redirectUri = `${appUrl}/api/auth/google/callback`;

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });

  const res = NextResponse.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  );

  res.cookies.set("lkrillion_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });

  return res;
}
