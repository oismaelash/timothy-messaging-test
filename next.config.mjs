/** @type {import('next').NextConfig} */
const nextConfig = {
  // PGlite ships WASM/assets that must not pass through the bundler.
  serverExternalPackages: ['@electric-sql/pglite', 'pg'],
};

export default nextConfig;
