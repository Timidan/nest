import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  allowedDevOrigins: ["127.0.0.1"], // development only: lets a second origin (its own storage, so no wallet) load the app
};

export default nextConfig;
