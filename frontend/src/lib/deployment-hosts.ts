const DEFAULT_ADMIN_FRONTEND_HOST = 'admin.laxacyber.com';

export const ADMIN_FRONTEND_HOST = (
    process.env.NEXT_PUBLIC_ADMIN_FRONTEND_HOST?.trim() || DEFAULT_ADMIN_FRONTEND_HOST
).toLowerCase();

export function isAdminFrontendHost(hostname: string): boolean {
    const normalized = hostname.toLowerCase().split(':')[0];
    return normalized === ADMIN_FRONTEND_HOST;
}
