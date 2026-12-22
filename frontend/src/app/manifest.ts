import type { MetadataRoute } from 'next';
import { isAdminMetadataSurface } from '@/lib/metadata-surface';

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  if (await isAdminMetadataSurface()) {
    return {
      name: 'Admin Console',
      short_name: 'Admin',
      start_url: '/ar/login',
      display: 'standalone',
      background_color: '#ffffff',
      theme_color: '#0b1120',
      lang: 'ar',
      dir: 'rtl',
      icons: [],
    };
  }

  return {
    name: 'Laxalab',
    short_name: 'Laxalab',
    description: 'Professional online learning, certification and career development in Arabic and English.',
    start_url: '/ar',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#0b1120',
    lang: 'ar',
    dir: 'rtl',
    icons: [
      {
        src: '/icon.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
