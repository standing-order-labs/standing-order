/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // app/global-not-found.tsx: needed because the app has more than one root layout.
  experimental: { globalNotFound: true },
};

export default nextConfig;
