import type { NextConfig } from "next";
import path from "path";
import { withSentryConfig } from "@sentry/nextjs/config";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

if (process.env.NODE_ENV === 'development') {
  initOpenNextCloudflareForDev();
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    cpus: 2,
  },
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  outputFileTracingRoot: __dirname,
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'api.laxalab.com',
        pathname: '/uploads/courses/cover/**',
      },
    ],
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 86400,
  },
  async headers() {
    return [
      {
        source: '/logos/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=86400, stale-while-revalidate=604800',
          },
        ],
      },
    ];
  },
  turbopack: {
    root: path.join(__dirname, '../'),
  },
  async rewrites() {
    return [
      {
        source: '/Roboto-Regular.ttf',
        destination: 'https://fonts.gstatic.com/s/roboto/v30/KFOmCnqEu92Fr1Mu4mxK.woff2',
      },
      {
        source: '/:locale/Roboto-Regular.ttf',
        locale: false,
        destination: 'https://fonts.gstatic.com/s/roboto/v30/KFOmCnqEu92Fr1Mu4mxK.woff2',
      },
      {
        source: '/courses/Roboto-Regular.ttf',
        destination: 'https://fonts.gstatic.com/s/roboto/v30/KFOmCnqEu92Fr1Mu4mxK.woff2',
      },
      {
        source: '/:locale/courses/Roboto-Regular.ttf',
        locale: false,
        destination: 'https://fonts.gstatic.com/s/roboto/v30/KFOmCnqEu92Fr1Mu4mxK.woff2',
      },
    ];
  },
  async redirects() {
    return [
      {
        source: '/dashboard/settings',
        destination: '/dashboard/admin',
        permanent: false,
      },
      {
        source: '/dashboard/users',
        destination: '/dashboard/admin',
        permanent: false,
      },
      {
        source: '/dashboard/courses/manage',
        destination: '/dashboard/admin/courses',
        permanent: true,
      },
      {
        source: '/dashboard/finance',
        destination: '/dashboard/admin/finance',
        permanent: true,
      },
      {
        source: '/dashboard/instructors-hr',
        destination: '/dashboard/admin/instructors',
        permanent: true,
      },
      {
        source: '/dashboard/audit-logs',
        destination: '/dashboard/admin/audit',
        permanent: true,
      }
    ];
  }
};

const sourceMapUploadConfigured = Boolean(
  process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT,
);

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: true,
  sourcemaps: {
    disable: !sourceMapUploadConfigured,
  },
});
