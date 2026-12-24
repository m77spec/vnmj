import { createHmac, timingSafeEqual } from 'crypto';

const lessonMediaPath = /^\/uploads\/lessons\/[A-Za-z0-9._-]+$/;
const maxMediaUrlLifetimeSeconds = 12 * 60 * 60;

function signingSecret(): string {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET is required to sign lesson media URLs');
    return secret;
}

function signature(path: string, expires: string): string {
    return createHmac('sha256', signingSecret()).update(`${path}\n${expires}`).digest('hex');
}

export function signLessonMediaUrl(url: string): string {
    if (!url.startsWith('/uploads/lessons/')) return url;
    if (!lessonMediaPath.test(url) || url.includes('..')) return url;

    const expires = String(Math.floor(Date.now() / 1000) + maxMediaUrlLifetimeSeconds);
    return `${url}?expires=${expires}&signature=${signature(url, expires)}`;
}

export function signLessonMediaReferences<T>(value: T): T {
    if (Array.isArray(value)) {
        return value.map((item) => signLessonMediaReferences(item)) as T;
    }
    if (!value || typeof value !== 'object') return value;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return value;

    const entries = Object.entries(value).map(([key, child]) => {
        if ((key === 'url' || key === 'videoUrl') && typeof child === 'string') {
            return [key, signLessonMediaUrl(child)];
        }
        return [key, signLessonMediaReferences(child)];
    });
    return Object.fromEntries(entries) as T;
}

export function isValidSignedLessonMediaRequest(
    path: string,
    expiresValue: unknown,
    signatureValue: unknown,
    now = Date.now(),
): boolean {
    if (!lessonMediaPath.test(path) || path.includes('..')) return false;
    if (typeof expiresValue !== 'string' || !/^\d{10}$/.test(expiresValue)) return false;
    if (typeof signatureValue !== 'string' || !/^[a-f0-9]{64}$/.test(signatureValue)) return false;

    const expires = Number(expiresValue);
    const nowSeconds = Math.floor(now / 1000);
    if (expires <= nowSeconds || expires > nowSeconds + maxMediaUrlLifetimeSeconds) return false;

    const expected = Buffer.from(signature(path, expiresValue), 'hex');
    const supplied = Buffer.from(signatureValue, 'hex');
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
