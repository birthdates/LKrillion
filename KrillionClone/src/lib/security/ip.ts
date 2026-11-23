export function getClientIp(req: Request): string {
  // Prefer proxy-overwritten single-IP headers over client-spoofable x-forwarded-for
  const cfIp = req.headers.get("cf-connecting-ip");
  if (cfIp) return normalizeIp(cfIp.trim());

  const realIp = req.headers.get("x-real-ip");
  if (realIp) return normalizeIp(realIp.trim());

  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0].trim();
    if (first) return normalizeIp(first);
  }

  return "127.0.0.1";
}

function normalizeIp(ip: string): string {
  if (ip === "::1" || ip === "::ffff:127.0.0.1") return "127.0.0.1";
  // Remove IPv6 prefix if mapped IPv4
  if (ip.startsWith("::ffff:")) return ip.substring(7);
  // Remove port if present (e.g. 1.2.3.4:5678)
  if (ip.includes(".") && ip.includes(":")) {
    const parts = ip.split(":");
    if (parts.length === 2) return parts[0];
  }
  return ip;
}
