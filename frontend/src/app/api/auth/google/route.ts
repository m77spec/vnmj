import { NextResponse } from 'next/server';
import { API_BASE_URL } from '@/lib/deployment-urls';

export async function GET(request: Request) {
    const requestUrl = new URL(request.url);
    const hostname = requestUrl.hostname.toLowerCase();
    const isAdminOrigin = process.env.NEXT_PUBLIC_APP_MODE === 'admin'
        || hostname === 'm.o2.h.laxalab.com'
        || (
            !!process.env.ADMIN_PROXY_SECRET
            && request.headers.get('x-laxalab-admin-proxy-token') === process.env.ADMIN_PROXY_SECRET
            && request.headers.get('x-laxalab-admin-proxy-host') === 'm.o2.h.laxalab.com'
        );
    const apiBase = isAdminOrigin
        ? process.env.NEXT_PUBLIC_ADMIN_API_URL || API_BASE_URL
        : API_BASE_URL;
    const normalizedApiBase = /^https?:\/\//i.test(apiBase) ? apiBase : `https://${apiBase}`;
    return NextResponse.redirect(`${normalizedApiBase.replace(/\/api\/?$/, '')}/auth/google`);
}
