import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  allowedDevOrigins: ["127.0.0.1", "192.168.*.*"], // development only: a second origin (its own storage, so no wallet), and a phone on the home network
};

export default nextConfig;
