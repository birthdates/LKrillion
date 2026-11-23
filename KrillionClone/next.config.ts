import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  productionBrowserSourceMaps: false,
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
};

export default nextConfig;
