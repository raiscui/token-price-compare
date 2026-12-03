/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  basePath: "/token-price-compare",
  trailingSlash: true,
  images: { unoptimized: true },
};

export default nextConfig;
