import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Use standalone for dev, export for production GitHub Pages deployment
  // output: "export",
  typescript: {
    ignoreBuildErrors: true,
  },
  reactStrictMode: false,
};

export default nextConfig;
