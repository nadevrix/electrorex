import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Plain files, with no server behind: apps/cloudflare publishes them.
  output: "export",
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
