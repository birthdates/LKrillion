import type { NextConfig } from "next";

const IS_PRODUCTION = process.env.NODE_ENV === "production";

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  IS_PRODUCTION
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://lh3.googleusercontent.com",
  "font-src 'self' data:",
  IS_PRODUCTION ? "connect-src 'self'" : "connect-src 'self' ws: wss:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com",
  "frame-ancestors 'none'",
].join("; ");

const BASE_SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const SECURITY_HEADERS = IS_PRODUCTION
  ? [
      ...BASE_SECURITY_HEADERS,
      {
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains; preload",
      },
    ]
  : BASE_SECURITY_HEADERS;

const IMMUTABLE_CACHE_HEADER = [
  { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
];

const ASSET_SWR_CACHE_HEADER = [
  {
    key: "Cache-Control",
    value: "public, max-age=86400, stale-while-revalidate=604800",
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  reactStrictMode: true,
  devIndicators: false,
  productionBrowserSourceMaps: false,
  compiler: {
    removeConsole: IS_PRODUCTION
      ? { exclude: ["error", "warn", "info"] }
      : false,
  },
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["pg", "ioredis"],
  outputFileTracingExcludes: {
    "*": [
      "./scripts/**",
      "./tests/**",
      "./docs/**",
      "./data/**",
      "./prompts/**",
    ],
  },
  experimental: {
    webpackBuildWorker: true,
    parallelServerCompiles: true,
    parallelServerBuildTraces: true,
    webpackMemoryOptimizations: true,
  },
  async headers() {
    return [
      { source: "/(.*)", headers: SECURITY_HEADERS },
      { source: "/fonts/:path*", headers: IMMUTABLE_CACHE_HEADER },
      { source: "/tiers/:path*", headers: ASSET_SWR_CACHE_HEADER },
      { source: "/buddy-fx/:path*", headers: ASSET_SWR_CACHE_HEADER },
      { source: "/gen/:path*", headers: ASSET_SWR_CACHE_HEADER },
      { source: "/:file(.*\\.(?:png|webp|ico|svg))", headers: ASSET_SWR_CACHE_HEADER },
    ];
  },
};

export default nextConfig;
