export type Locale = 'ar' | 'en';

const DEFAULT_CURRENCY = (process.env.NEXT_PUBLIC_CURRENCY || 'YER').toUpperCase();

function localeTag(locale?: Locale): string {
    return locale === 'ar' ? 'ar-YE-u-ca-gregory' : 'en-US';
}

/** Localized currency formatting (e.g. "US$1,200" / "١٬٢٠٠ US$"). */
export function formatPrice(
    amount: number | string | null | undefined,
    opts?: { currency?: string; locale?: Locale }
): string {
    const value = Number(amount ?? 0);
    if (Number.isNaN(value)) return '—';
    const currency = (opts?.currency || DEFAULT_CURRENCY).toUpperCase();
    try {
        return new Intl.NumberFormat(localeTag(opts?.locale), {
            style: 'currency',
            currency,
            minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
            maximumFractionDigits: 2,
        }).format(value);
    } catch {
        return `${currency} ${value}`;
    }
}

/** Localized date formatting. */
export function formatDate(
    date?: string | Date | null,
    opts?: { locale?: Locale; timeZone?: string }
): string {
    if (!date) return '';
    const d = typeof date === 'string' ? new Date(date) : date;
    if (Number.isNaN(d.getTime())) return '';
    try {
        return new Intl.DateTimeFormat(localeTag(opts?.locale), {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            timeZone: opts?.timeZone,
        }).format(d);
    } catch {
        return d.toLocaleDateString();
    }
}

/** A task deadline is a calendar date, stored at UTC midnight. */
export function isAfterDeadline(value: string | Date, dueDate?: string | Date | null): boolean {
    if (!dueDate) return false;
    const submitted = value instanceof Date ? value : new Date(value);
    const deadline = dueDate instanceof Date ? new Date(dueDate.getTime()) : new Date(dueDate);
    if (Number.isNaN(submitted.getTime()) || Number.isNaN(deadline.getTime())) return false;
    deadline.setUTCHours(23, 59, 59, 999);
    return submitted.getTime() > deadline.getTime();
}

/** Localized date and time formatting for timestamps such as submissions. */
export function formatDateTime(
    date?: string | Date | null,
    opts?: { locale?: Locale }
): string {
    if (!date) return '';
    const d = typeof date === 'string' ? new Date(date) : date;
    if (Number.isNaN(d.getTime())) return '';
    try {
        return new Intl.DateTimeFormat(localeTag(opts?.locale), {
            dateStyle: 'medium',
            timeStyle: 'short',
        }).format(d);
    } catch {
        return d.toLocaleString();
    }
}

/** Localized large-number formatting (enrollments, counts, etc.). */
export function formatNumber(n: number | string | null | undefined, locale?: Locale): string {
    const value = Number(n ?? 0);
    if (Number.isNaN(value)) return '0';
    try {
        return new Intl.NumberFormat(localeTag(locale)).format(value);
    } catch {
        return String(value);
    }
}