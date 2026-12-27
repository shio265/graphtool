import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/", headers: [{ key: "Accept-CH", value: "Sec-CH-UA-Platform-Version" }] }];
  },
  experimental: {
    serverSourceMaps: false,
  },
  output: 'standalone',
  productionBrowserSourceMaps: false,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
