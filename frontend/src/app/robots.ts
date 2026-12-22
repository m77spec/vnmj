import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/deployment-urls';
import { isAdminMetadataSurface } from '@/lib/metadata-surface';

export default async function robots(): Promise<MetadataRoute.Robots> {
  if (await isAdminMetadataSurface()) {
    return {
      rules: {
        userAgent: '*',
        allow: '/',
      },
    };
  }

  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/api',
        '/auth',
        '/*/auth',
        '/dashboard',
        '/*/dashboard',
        '/login',
        '/*/login',
        '/register',
        '/*/register',
        '/forgot-password',
        '/*/forgot-password',
        '/reset-password',
        '/*/reset-password',
        '/verify-email',
        '/*/verify-email',
        '/unauthorized',
        '/*/unauthorized',
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}