import type { NextConfig } from "next";

// GitHub Pages serves this project site from /bloopy-windows-dynamic-island/
// and only hosts static files, so `npm run build:pages` exports a static site
// under that base path. Plain `npm run build` stays at the root for local use.
const pages = process.env.GITHUB_PAGES === "1";
const basePath = pages ? "/bloopy-windows-dynamic-island" : "";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  turbopack: {
    root: process.cwd(),
  },
  basePath,
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
  },
  ...(pages ? { output: "export" as const, trailingSlash: true } : {}),
};

export default nextConfig;
