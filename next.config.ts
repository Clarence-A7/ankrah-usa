import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Dispatch (driver photo + COI) and the carrier link's identity step
      // (selfie + license) post base64 images; the 1MB default is too small.
      bodySizeLimit: "8mb",
    },
  },
};

export default nextConfig;
