/**
 * Server-side utility for resolving the application's base URL.
 * Falls back to http://localhost:3000 if NEXT_PUBLIC_APP_URL is not set.
 */
export function getAppUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL?.trim() ?? "http://localhost:3000";
}
