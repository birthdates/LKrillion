import { NextResponse } from "next/server";
import {
  AUTH_COOKIE_NAME,
  getAuthenticatedUser,
  invalidateSession,
} from "@/lib/auth/auth";

export async function POST() {
  const user = await getAuthenticatedUser();
  if (user) {
    await invalidateSession(user.sessionId);
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(AUTH_COOKIE_NAME);
  return res;
}
