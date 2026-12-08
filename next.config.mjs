/** @type {import('next').NextConfig} */
const nextConfig = {
  pageExtensions: ["tsx", "ts"],
  async redirects() {
    return [
      {
        source: "/deck-builder",
        destination: "/workshop",
        permanent: false,
      },
      {
        source: "/saved-decks",
        destination: "/deck-archives",
        permanent: false,
      },
    ];
  },
  images: {
    // Free-tier safety: never bill Vercel Image Optimization for remote card
    // art. Catalog thumbs are already small S3 JPEGs; optimizing them caused
    // production 402 OPTIMIZED_IMAGE_REQUEST_PAYMENT_REQUIRED once quota hit.
    // CardImage (+ share/archives previews) also set unoptimized explicitly.
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "mda-card-images-prod.s3.us-east-1.amazonaws.com",
        port: "",
        pathname: "/cards_small/**",
      },
      {
        protocol: "https",
        hostname: "mda-card-images-prod.s3.us-east-1.amazonaws.com",
        port: "",
        pathname: "/cards/**",
      },
    ],
  },
  // Preview branch aliases (…-git-….vercel.app) often differ from the
  // deployment host in x-forwarded-host. Without this, Next aborts Server
  // Actions before our code runs → opaque RSC digest (not a soft Help error).
  experimental: {
    serverActions: {
      allowedOrigins: [
        "**.vercel.app",
        "masterdeckalchemist.com",
        "**.masterdeckalchemist.com",
      ],
      // Screenshots ≤2MB + multipart overhead.
      bodySizeLimit: "3mb",
    },
  },
  turbopack: {
    rules: {
      "*.svg": {
        loaders: ["@svgr/webpack"],
        as: "*.js",
      },
    },
  },
};

export default nextConfig;
