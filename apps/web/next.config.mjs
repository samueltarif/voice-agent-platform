import { buildSecurityHeaders } from './src/lib/http/security-headers.mjs';

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@voice-agent/ui', '@voice-agent/contracts', '@voice-agent/database'],
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: buildSecurityHeaders(process.env.NODE_ENV) }];
  },
  webpack: (config) => {
    config.resolve.extensionAlias = {
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
      '.mjs': ['.mts', '.mjs'],
    };
    return config;
  },
};

export default nextConfig;
