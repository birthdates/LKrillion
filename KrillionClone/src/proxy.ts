import { NextResponse, type NextRequest } from "next/server";

const MAX_API_PAYLOAD_BYTES = 51_200;

export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  // Inspect /api routes
  if (pathname.startsWith("/api")) {
    // Guard against oversized payloads (> 50KB for JSON APIs)
    const contentLength = request.headers.get("content-length");
    if (contentLength && parseInt(contentLength, 10) > MAX_API_PAYLOAD_BYTES) {
      return NextResponse.json(
        { error: "Payload too large. Max request body is 50KB." },
        { status: 413 }
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*"],
};
