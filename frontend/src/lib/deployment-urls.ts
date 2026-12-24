import { isAdminFrontendHost } from './deployment-hosts';

const DEFAULT_ADMIN_API_URL = 'https://api.laxacyber.com';

function normalizeServiceUrl(value: string | undefined, fallback: string): string {
    const url = value?.trim() || fallback;
    return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

const isAdminDeployment = process.env.NEXT_PUBLIC_APP_MODE === 'admin'
    || (typeof window !== 'undefined' && isAdminFrontendHost(window.location.hostname));

export const API_BASE_URL = normalizeServiceUrl(
    isAdminDeployment
        ? process.env.NEXT_PUBLIC_ADMIN_API_URL || DEFAULT_ADMIN_API_URL
        : process.env.NEXT_PUBLIC_API_URL,
    isAdminDeployment ? DEFAULT_ADMIN_API_URL : 'http://localhost:3001',
).replace(/\/api\/?$/, '');

export const SITE_URL = normalizeServiceUrl(
    process.env.NEXT_PUBLIC_SITE_URL,
    'http://localhost:3000',
);

export const LEARNER_SITE_URL = normalizeServiceUrl(
    process.env.NEXT_PUBLIC_LEARNER_SITE_URL,
    SITE_URL,
);
