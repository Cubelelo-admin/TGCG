import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
    ];
  },
};

export default nextConfig;
