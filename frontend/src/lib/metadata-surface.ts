import { headers } from 'next/headers';
import { isAdminFrontendHost } from './deployment-hosts';

const ADMIN_PROXY_TOKEN_HEADER = 'x-laxalab-admin-proxy-token';
const ADMIN_PROXY_HOST_HEADER = 'x-laxalab-admin-proxy-host';

export async function isAdminMetadataSurface(): Promise<boolean> {
  if (process.env.APP_MODE === 'admin' || process.env.NEXT_PUBLIC_APP_MODE === 'admin') {
    return true;
  }

  const requestHeaders = await headers();
  const host = (
    requestHeaders.get('x-forwarded-host')
    || requestHeaders.get('host')
    || ''
  ).split(',')[0].trim().split(':')[0];
  if (isAdminFrontendHost(host)) return true;

  const proxySecret = process.env.ADMIN_PROXY_SECRET;
  return !!proxySecret
    && requestHeaders.get(ADMIN_PROXY_TOKEN_HEADER) === proxySecret
    && isAdminFrontendHost(requestHeaders.get(ADMIN_PROXY_HOST_HEADER) ?? '');
}
