import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  /** The Looks page became WOS (Wardrobe OS); old links and bookmarks still land on it. */
  async redirects() {
    return [
      { source: '/looks', destination: '/wos', permanent: true },
      { source: '/looks/:path*', destination: '/wos/:path*', permanent: true },
    ];
  },
};

export default nextConfig;
