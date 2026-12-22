"use client";

import { useRouter, useSearchParams } from 'next/navigation';
import ProtectedRoute from '@/components/ProtectedRoute';
import StudentTasksPanel from '@/components/StudentTasksPanel';
import { useFetchData } from '@/lib/useFetchData';
import { useI18n } from '@/lib/i18n-context';
import { ClipboardList, Loader, Layers3 } from 'lucide-react';

interface Enrollment {
    id: string;
    status: string;
    course: { id: string; titleAr?: string | null; titleEn?: string | null };
    opening?: {
        id: string;
        nameAr?: string | null;
        nameEn?: string | null;
    } | null;
}

export default function TasksPage() {
    const { t, pick, locale } = useI18n();
    const router = useRouter();
    const searchParams = useSearchParams();
    const { data: enrollments, loading, error, refetch } = useFetchData<Enrollment[]>('/enrollments/my');
    const requestedOpeningId = searchParams.get('openingId') ?? '';
    const openings = Array.from(new Map(
        (enrollments || [])
            .filter((enrollment) =>
                enrollment.opening?.id
                && ['APPROVED', 'PENDING', 'RESERVED'].includes(enrollment.status),
            )
            .map((enrollment) => [enrollment.opening!.id, enrollment] as const),
    ).values());
    const activeOpeningId = openings.some((enrollment) => enrollment.opening?.id === requestedOpeningId)
        ? requestedOpeningId
        : '';
    const activeEnrollment = openings.find((enrollment) => enrollment.opening?.id === activeOpeningId);

    const selectOpening = (openingId: string) => {
        const params = new URLSearchParams(searchParams.toString());
        if (openingId) {
            params.set('openingId', openingId);
        } else {
            params.delete('openingId');
        }
        const query = params.toString();
        router.replace(`/dashboard/tasks${query ? `?${query}` : ''}`, { scroll: false });
    };

    const inputCls = 'w-full px-4 py-3 bg-white dark:bg-brand-navy-dark border border-gray-300 dark:border-white/10 rounded-xl focus:ring-2 focus:ring-brand-gold focus:border-brand-gold outline-none transition placeholder:text-gray-400 dark:placeholder:text-gray-500 text-brand-navy dark:text-white';

    return (
        <ProtectedRoute allowedRoles={['STUDENT']}>
            <div className="animate-fade-in space-y-6">
                <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-brand-navy via-brand-navy-light to-brand-navy-dark p-5 text-white shadow-xl shadow-brand-navy/10 sm:p-7">
                    <div className="absolute -end-12 -top-16 h-44 w-44 rounded-full bg-brand-gold/10 blur-3xl" />
                    <div className="relative flex flex-wrap items-center justify-between gap-5">
                        <div className="flex min-w-0 items-start gap-3">
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-brand-gold/20 bg-brand-gold/10 text-brand-gold-light">
                                <ClipboardList size={24} />
                            </span>
                            <div>
                                <p className="text-xs font-black uppercase tracking-[0.16em] text-brand-gold-light">
                                    {locale === 'ar' ? 'مساحة العمل الدراسي' : 'Learning workspace'}
                                </p>
                                <h2 className="mt-1 text-2xl font-black sm:text-3xl">
                                    {t('tasks.teacher_heading')}
                                </h2>
                                <p className="mt-2 max-w-2xl text-sm font-medium text-gray-300">{t('tasks.teacher_subtitle')}</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 backdrop-blur-sm">
                            <Layers3 size={18} className="text-brand-gold-light" />
                            <div>
                                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">{t('tasks.select_opening')}</p>
                                <p className="mt-0.5 text-sm font-black">{openings.length}</p>
                            </div>
                        </div>
                    </div>
                </div>

                <div className="bg-white dark:bg-brand-navy-dark p-4 sm:p-6 lg:p-8 rounded-2xl sm:rounded-3xl shadow-sm border border-gray-200 dark:border-white/5">
                    <div className="max-w-xl mb-6">
                        <label htmlFor="task-opening" className="block text-sm font-bold text-gray-600 dark:text-gray-300 mb-1.5">
                            {t('tasks.select_opening')} *
                        </label>
                        <select
                            id="task-opening"
                            value={activeOpeningId}
                            onChange={(event) => selectOpening(event.target.value)}
                            className={inputCls}
                            disabled={loading}
                        >
                            <option value="">{t('tasks.select_opening_placeholder')}</option>
                            {openings.map((enrollment) => (
                                <option key={enrollment.opening!.id} value={enrollment.opening!.id}>
                                    {pick(enrollment.opening, 'name') || pick(enrollment.course, 'title')} — {pick(enrollment.course, 'title')}
                                </option>
                            ))}
                        </select>
                    </div>

                    {error && (
                        <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-600 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400">
                            <span>{error}</span>
                            <button
                                type="button"
                                onClick={() => void refetch()}
                                className="rounded-lg border border-red-500/20 px-3 py-2 font-bold transition hover:bg-red-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                            >
                                {t('studentHome.retry')}
                            </button>
                        </div>
                    )}

                    {loading && (
                        <div className="h-40 flex items-center justify-center font-bold text-gray-500 dark:text-gray-400">
                            <Loader className="animate-spin text-brand-gold-dark dark:text-brand-gold-light me-2" size={20} /> {t('common.loading')}
                        </div>
                    )}

                    {!loading && !error && !activeOpeningId && (
                        <div className="py-12 text-center text-gray-500 dark:text-gray-400 font-bold">
                            {openings.length ? t('tasks.pick_hint') : t('tasks.no_tasks')}
                        </div>
                    )}

                    {activeOpeningId && (
                        <StudentTasksPanel
                            key={activeOpeningId}
                            openingId={activeOpeningId}
                            canSubmit={activeEnrollment?.status === 'APPROVED'}
                        />
                    )}
                </div>
            </div>
        </ProtectedRoute>
    );
}
