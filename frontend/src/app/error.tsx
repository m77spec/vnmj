'use client';

import * as Sentry from '@sentry/nextjs';
import { useEffect } from 'react';
import { useI18n } from '@/lib/i18n-context';
import { useTheme } from '@/lib/theme-context';

export default function AppError({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    const { t, isRtl } = useI18n();
    const { dark } = useTheme();

    useEffect(() => {
        Sentry.captureException(error);
    }, [error]);

    return (
        <main
            role="alert"
            dir={isRtl ? 'rtl' : 'ltr'}
            className={`flex min-h-[60vh] items-center justify-center p-6 ${dark ? 'bg-brand-navy-dark text-white' : 'bg-brand-white text-brand-charcoal'}`}
        >
            <section className={`w-full max-w-lg rounded-2xl border p-8 text-center shadow-xl ${dark ? 'border-white/10 bg-white/5' : 'border-line bg-white'}`}>
                <h1 className="text-xl font-black">{t('common.error_generic')}</h1>
                <p className={`mt-3 text-sm leading-6 ${dark ? 'text-gray-300' : 'text-gray-600'}`}>
                    {t('common.error')}
                </p>
                <button
                    type="button"
                    onClick={() => reset()}
                    className="mt-6 rounded-xl bg-brand-gold px-5 py-3 font-black text-brand-navy-dark transition hover:bg-brand-gold-light focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-gold"
                >
                    {t('common.retry')}
                </button>
            </section>
        </main>
    );
}
