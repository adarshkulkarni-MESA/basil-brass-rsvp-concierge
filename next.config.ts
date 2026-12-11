import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // SheetJS is parsed server-side only.
  serverExternalPackages: ["xlsx", "imapflow", "mailparser"],
};

export default nextConfig;
