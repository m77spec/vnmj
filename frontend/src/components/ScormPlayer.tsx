"use client";

import { useEffect, useRef, useState } from 'react';
import { Loader } from 'lucide-react';
import { API_BASE_URL, api, getErrorMessage } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

interface Props {
    packageId: string;
    enrollmentId: string;
    title: string;
    onComplete: () => void;
}

interface LaunchResponse {
    launchUrl: string;
    sessionToken: string;
    expiresAt: string;
}

interface RuntimeMessage {
    __laxalabScorm12?: boolean;
    command?: string;
    cmiData?: Record<string, string>;
}

interface LaunchState {
    key: string;
    launchUrl?: string;
    error?: string;
}

export default function ScormPlayer({ packageId, enrollmentId, title, onComplete }: Props) {
    const { locale } = useI18n();
    const isAr = locale === 'ar';
    const frameRef = useRef<HTMLIFrameElement>(null);
    const sessionToken = useRef<string | null>(null);
    const pendingSave = useRef<Record<string, string> | null>(null);
    const saving = useRef(false);
    const completed = useRef(false);
    const launchKey = JSON.stringify([packageId, enrollmentId, isAr]);
    const [launchState, setLaunchState] = useState<LaunchState | null>(null);
    const [frameLoadedUrl, setFrameLoadedUrl] = useState<string | null>(null);
    const [frameError, setFrameError] = useState<{ url: string; message: string } | null>(null);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const currentLaunch = launchState?.key === launchKey ? launchState : null;
    const launchUrl = currentLaunch?.launchUrl ?? null;
    const loading = !currentLaunch;
    const error = currentLaunch?.error ?? null;
    const currentFrameError = frameError?.url === launchUrl ? frameError.message : null;
    const frameLoading = Boolean(launchUrl && frameLoadedUrl !== launchUrl && !currentFrameError);

    useEffect(() => {
        let active = true;
        sessionToken.current = null;
        pendingSave.current = null;
        completed.current = false;
        api.post<LaunchResponse>(`/lms/scorm/packages/${packageId}/launch`, { enrollmentId })
            .then(({ data }) => {
                if (!active) return;
                sessionToken.current = data.sessionToken;
                setSaveError(null);
                setLaunchState({
                    key: launchKey,
                    launchUrl: `${API_BASE_URL.replace(/\/$/, '')}${data.launchUrl}`,
                });
            })
            .catch((cause) => {
                if (active) {
                    setLaunchState({
                        key: launchKey,
                        error: getErrorMessage(cause) || (isAr ? 'تعذر تشغيل محتوى SCORM.' : 'Could not launch this SCORM lesson.'),
                    });
                }
            });
        return () => { active = false; };
    }, [packageId, enrollmentId, isAr, launchKey]);

    useEffect(() => {
        const flush = async () => {
            if (saving.current) return;
            saving.current = true;
            setIsSaving(true);
            try {
                while (pendingSave.current) {
                    const cmiData = pendingSave.current;
                    pendingSave.current = null;
                    const token = sessionToken.current;
                    if (!token) return;
                    const response = await api.post('/lms/scorm/progress', { token, cmiData });
                    setSaveError(null);
                    if (!completed.current && ['completed', 'passed'].includes(response.data?.lessonStatus)) {
                        completed.current = true;
                        onComplete();
                    }
                }
            } catch (cause) {
                setSaveError(getErrorMessage(cause) || (isAr ? 'تعذر حفظ تقدم درس SCORM.' : 'Could not save SCORM progress.'));
            } finally {
                saving.current = false;
                setIsSaving(false);
            }
        };

        const receiveRuntimeState = (event: MessageEvent<RuntimeMessage>) => {
            if (event.origin !== 'null' || event.source !== frameRef.current?.contentWindow ||
                event.data?.__laxalabScorm12 !== true || event.data.command !== 'commit' ||
                !event.data.cmiData || !sessionToken.current) return;
            pendingSave.current = event.data.cmiData;
            void flush();
        };

        window.addEventListener('message', receiveRuntimeState);
        return () => window.removeEventListener('message', receiveRuntimeState);
    }, [isAr, onComplete]);

    if (loading) {
        return (
            <div className="flex min-h-[420px] flex-col items-center justify-center gap-3 rounded-2xl border border-line bg-surface-sunken p-8 text-center">
                <Loader className="animate-spin text-accent" size={32} />
                <p className="text-sm font-bold text-ink-subtle">{isAr ? 'جارٍ تحميل المحتوى التفاعلي...' : 'Loading interactive content...'}</p>
            </div>
        );
    }

    if (error || !launchUrl) {
        return (
            <div role="alert" className="rounded-2xl border border-red-500/20 bg-red-500/5 p-6 text-center text-sm font-bold text-red-700 dark:bg-red-500/10 dark:text-red-300">
                {error || (isAr ? 'رابط تشغيل الحزمة غير متاح.' : 'The package launch URL is unavailable.')}
            </div>
        );
    }

    return (
        <section className="space-y-2">
            {saveError ? (
                <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-2 text-xs font-bold text-red-700 dark:bg-red-500/10 dark:text-red-300">
                    {saveError}
                </p>
            ) : isSaving ? (
                <p role="status" className="text-end text-xs font-semibold text-ink-subtle">
                    {isAr ? 'جارٍ حفظ التقدم...' : 'Saving progress...'}
                </p>
            ) : null}
            <div className="relative">
                {frameLoading && (
                    <div className="absolute inset-0 z-10 flex min-h-[420px] flex-col items-center justify-center gap-3 rounded-2xl border border-line bg-surface-sunken p-8 text-center">
                        <Loader className="animate-spin text-accent" size={32} />
                        <p className="text-sm font-bold text-ink-subtle">{isAr ? 'جارٍ فتح الحزمة...' : 'Opening package...'}</p>
                    </div>
                )}
                <iframe
                    ref={frameRef}
                    title={title}
                    src={launchUrl}
                    sandbox="allow-scripts allow-forms allow-popups"
                    allow="autoplay; fullscreen"
                    allowFullScreen
                    referrerPolicy="no-referrer"
                    onLoad={() => setFrameLoadedUrl(launchUrl)}
                    onError={() => {
                        setFrameError({
                            url: launchUrl,
                            message: isAr ? 'تعذر تحميل ملفات الحزمة.' : 'Could not load the package files.',
                        });
                    }}
                    className="h-[72vh] min-h-[420px] w-full rounded-2xl border border-line bg-white"
                />
                {currentFrameError && (
                    <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-2 text-xs font-bold text-red-700 dark:bg-red-500/10 dark:text-red-300">
                        {currentFrameError}
                    </p>
                )}
            </div>
        </section>
    );
}
