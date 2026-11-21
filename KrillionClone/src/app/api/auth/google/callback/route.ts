import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  buildAuthCookie,
  createSingleSessionForEmail,
  migrateGuestDataToUser,
} from "@/lib/auth/auth";
import { getGuestCookiePlayerId } from "@/lib/auth/player";

export async function GET(req: Request) {
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ?? "http://localhost:3000";
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");

  const cookieStore = await cookies();
  const savedState = cookieStore.get("lkrillion_oauth_state")?.value;

  if (!code || !state || !savedState || state !== savedState) {
    return NextResponse.redirect(
      new URL("/account?error=invalid_oauth_state", appUrl)
    );
  }

  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(
      new URL("/account?error=missing_google_oauth", appUrl)
    );
  }

  const redirectUri = `${appUrl}/api/auth/google/callback`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    return NextResponse.redirect(
      new URL("/account?error=token_exchange_failed", appUrl)
    );
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    return NextResponse.redirect(
      new URL("/account?error=missing_access_token", appUrl)
    );
  }

  const userRes = await fetch(
    "https://www.googleapis.com/oauth2/v3/userinfo",
    {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    }
  );

  if (!userRes.ok) {
    return NextResponse.redirect(
      new URL("/account?error=userinfo_failed", appUrl)
    );
  }

  const profile = (await userRes.json()) as {
    email?: string;
    name?: string;
    picture?: string;
  };

  if (!profile.email) {
    return NextResponse.redirect(
      new URL("/account?error=missing_email", appUrl)
    );
  }

  // Enforces single active session per email (signs out all other sessions)
  const { user, sessionId } = await createSingleSessionForEmail({
    email: profile.email,
    name: profile.name,
    avatarUrl: profile.picture,
  });

  // Migrate any guest attempts into this user's account
  const guestId = await getGuestCookiePlayerId();
  if (guestId) {
    await migrateGuestDataToUser(guestId, user.id);
  }

  const res = NextResponse.redirect(new URL("/account", appUrl));
  res.cookies.delete("lkrillion_oauth_state");
  res.cookies.set(buildAuthCookie(sessionId));
  return res;
}
