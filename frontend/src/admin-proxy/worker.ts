interface Env {
    FRONTEND_ORIGIN: string;
    ADMIN_PROXY_SECRET: string;
}

const ADMIN_FRONTEND_HOST = 'admin.laxacyber.com';
const NOINDEX_HEADER = 'noindex, nofollow, noarchive, nosnippet, noimageindex';
const EMPTY_SITEMAP = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>';
const FAVICON_PATHS = new Set(['/favicon.ico', '/icon.png', '/apple-icon.png']);

const worker = {
    async fetch(request: Request, env: Env): Promise<Response> {
        const incomingUrl = new URL(request.url);
        const adminHost = incomingUrl.hostname.toLowerCase();
        if (adminHost !== ADMIN_FRONTEND_HOST) {
            return new Response('Not found', {
                status: 404,
                headers: { 'X-Robots-Tag': NOINDEX_HEADER },
            });
        }

        if (incomingUrl.pathname === '/robots.txt') {
            return new Response('User-agent: *\nAllow: /\n', {
                headers: {
                    'Content-Type': 'text/plain; charset=utf-8',
                    'X-Robots-Tag': NOINDEX_HEADER,
                },
            });
        }

        if (incomingUrl.pathname === '/sitemap.xml') {
            return new Response(EMPTY_SITEMAP, {
                headers: {
                    'Content-Type': 'application/xml; charset=utf-8',
                    'X-Robots-Tag': NOINDEX_HEADER,
                },
            });
        }

        if (FAVICON_PATHS.has(incomingUrl.pathname)) {
            return new Response(null, {
                status: 204,
                headers: {
                    'Cache-Control': 'no-store',
                    'X-Robots-Tag': NOINDEX_HEADER,
                },
            });
        }

        const upstreamUrl = new URL(incomingUrl.pathname + incomingUrl.search, env.FRONTEND_ORIGIN);
        const upstreamRequest = new Request(upstreamUrl, request);
        const headers = new Headers(upstreamRequest.headers);

        headers.delete('x-laxalab-admin-proxy-token');
        headers.delete('x-laxalab-admin-proxy-host');
        headers.set('x-laxalab-admin-proxy-token', env.ADMIN_PROXY_SECRET);
        headers.set('x-laxalab-admin-proxy-host', adminHost);

        const response = await fetch(new Request(upstreamRequest, { headers, redirect: 'manual' }));
        const responseHeaders = new Headers(response.headers);
        responseHeaders.set('X-Robots-Tag', NOINDEX_HEADER);
        return new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers: responseHeaders,
        });
    },
};

export default worker;
