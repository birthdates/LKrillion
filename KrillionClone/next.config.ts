import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["pg", "ioredis"],
};

export default nextConfig;
