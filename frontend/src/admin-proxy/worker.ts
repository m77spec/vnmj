interface Env {
    FRONTEND_ORIGIN: string;
    ADMIN_PROXY_SECRET: string;
}

const ADMIN_HOST = 'm.o2.h.laxalab.com';

const worker = {
    async fetch(request: Request, env: Env): Promise<Response> {
        const incomingUrl = new URL(request.url);
        const upstreamUrl = new URL(incomingUrl.pathname + incomingUrl.search, env.FRONTEND_ORIGIN);
        const upstreamRequest = new Request(upstreamUrl, request);
        const headers = new Headers(upstreamRequest.headers);

        headers.delete('x-laxalab-admin-proxy-token');
        headers.delete('x-laxalab-admin-proxy-host');
        headers.set('x-laxalab-admin-proxy-token', env.ADMIN_PROXY_SECRET);
        headers.set('x-laxalab-admin-proxy-host', ADMIN_HOST);

        return fetch(new Request(upstreamRequest, { headers, redirect: 'manual' }));
    },
};

export default worker;
