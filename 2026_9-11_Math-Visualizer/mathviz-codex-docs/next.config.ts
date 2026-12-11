import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep normal Next dev/start behavior; only the desktop build exports static pages.
  ...(process.env.STUDY_TOOLS_BUILD === "1" ? {
    output: "export" as const,
    distDir: "out-suite",
  } : {}),
};

export default nextConfig;
