import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The build's commit, in server and browser code alike: the print station reloads itself when the server's differs
  // (a new deploy), so it never keeps printing with an old page. Empty off Vercel: no reload.
  env: {
    BUILD_SHA: process.env.VERCEL_GIT_COMMIT_SHA ?? "",
  },
  images: {
    formats: ["image/avif", "image/webp"],
  },
  async headers() {
    return [
      // Keep the Vercel default domain out of search results so Google only indexes tgcg.run.
      // (Not a redirect: webhooks and embeds may still point at it.)
      {
        source: "/:path*",
        has: [{ type: "host", value: "tgcg.vercel.app" }],
        headers: [{ key: "X-Robots-Tag", value: "noindex" }],
      },
      // The service worker (0053): always fetched fresh, so a fix reaches every phone on its next load.
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // The standalone rules page was merged into /policies.
      { source: "/rules", destination: "/policies", permanent: true },
      // Pages of the old single-event site, now under the Raipur event section.
      { source: "/race-information", destination: "/raipur/race-info", permanent: false },
      { source: "/gallery", destination: "/raipur/gallery", permanent: false },
      { source: "/faq", destination: "/raipur/rules#faq", permanent: false },
      // Raigarh's races, fees and prizes were merged into Race Info (the browser keeps #fees / #prizes).
      { source: "/raigarh/races", destination: "/raigarh/race-info", permanent: false },
      // Raigarh has no training program; its old page may still be linked or indexed.
      { source: "/raigarh/training", destination: "/raigarh", permanent: false },
      // A short link already shared with runners: the Raipur course map (16 Dec).
      { source: "/p/108811b", destination: "/raipur/course-map", permanent: false },
    ];
  },
};

export default nextConfig;
