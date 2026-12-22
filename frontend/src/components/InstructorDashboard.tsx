"use client";

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Activity, ArrowUpRight, BookOpen, CalendarDays, ClipboardCheck, Lightbulb, Users, Video } from 'lucide-react';
import { useFetchData } from '@/lib/useFetchData';
import { useI18n } from '@/lib/i18n-context';

interface InstructorOpening {
    id: string;
    nameAr?: string | null;
    nameEn?: string | null;
    status: string;
    startDate?: string | null;
    endDate?: string | null;
    course: { id: string; titleAr?: string | null; titleEn?: string | null };
}

interface InstructorOpeningReport extends InstructorOpening {
    approvedStudentCount: number;
    attendanceRate: number | null;
    taskSubmissionRate: number | null;
    needsFollowUpCount: number;
}

interface UpcomingSession {
    id: string;
    titleAr: string;
    titleEn: string;
    scheduledAt: string;
    durationMinutes?: number | null;
    meetLink?: string | null;
    opening: {
        id: string;
        nameAr?: string | null;
        nameEn?: string | null;
        course: { id: string; titleAr?: string | null; titleEn?: string | null };
    };
}

interface InstructorDashboardData {
    openingCount: number;
    activeOpeningCount: number;
    approvedStudentCount: number;
    ungradedSubmissionCount: number;
    dueNext7TaskCount?: number;
    openings: InstructorOpening[];
    openingReports: InstructorOpeningReport[];
    upcomingSessions: UpcomingSession[];
}

export default function InstructorDashboard() {
    const { locale, pick, t } = useI18n();
    const isAr = locale === 'ar';
    const { data, loading, error, refetch } = useFetchData<InstructorDashboardData>('/analytics/instructor-dashboard');
    const [currentTime, setCurrentTime] = useState<number | null>(null);

    useEffect(() => {
        const updateTime = () => setCurrentTime(Date.now());
        updateTime();
        const timer = window.setInterval(updateTime, 30_000);
        return () => window.clearInterval(timer);
    }, []);

    const metrics = [
        { icon: BookOpen, label: isAr ? 'إجمالي الدفعات' : 'Total batches', value: data?.openingCount },
        { icon: Activity, label: isAr ? 'دفعات نشطة' : 'Active batches', value: data?.activeOpeningCount },
        { icon: Users, label: isAr ? 'الطلاب المقبولون' : 'Approved students', value: data?.approvedStudentCount },
        { icon: ClipboardCheck, label: isAr ? 'تسليمات تنتظر التصحيح' : 'Submissions to grade', value: data?.ungradedSubmissionCount },
    ];

    const statusLabel = (status: string) => {
        if (isAr) {
            return {
                DRAFT: 'مسودة',
                ANNOUNCEMENT: 'إعلان',
                OPEN: 'التسجيل مفتوح',
                STARTED: 'قيد التنفيذ',
                ENDED: 'منتهية',
            }[status] ?? status;
        }
        return {
            DRAFT: 'Draft',
            ANNOUNCEMENT: 'Announced',
            OPEN: 'Enrollment open',
            STARTED: 'In progress',
            ENDED: 'Ended',
        }[status] ?? status;
    };

    return (
        <section className="min-w-0 space-y-5 sm:space-y-6" aria-label={isAr ? 'ملخص التدريس' : 'Teaching summary'}>
            <div className="grid min-w-0 grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
                {metrics.map(({ icon: Icon, label, value }) => (
                    <div key={label} className="min-w-0 rounded-2xl border border-white/10 bg-brand-navy-dark p-3 sm:p-5">
                        <div className="mb-2 sm:mb-3 flex min-w-0 items-center gap-2 sm:gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-gold/10 text-brand-gold-light sm:h-10 sm:w-10">
                                <Icon size={18} />
                            </span>
                            <p className="min-w-0 text-[11px] leading-snug font-bold text-gray-400 sm:text-sm">{label}</p>
                        </div>
                        <p className="text-2xl font-black text-white sm:text-3xl">
                            {loading ? '…' : (value ?? '—')}
                        </p>
                    </div>
                ))}
            </div>

            {((data?.ungradedSubmissionCount ?? 0) > 0 || (data?.dueNext7TaskCount ?? 0) > 0) && (
                <section className="grid gap-3 rounded-2xl border border-brand-gold/20 bg-gradient-to-r from-brand-gold/10 via-brand-navy-dark to-white/[0.03] p-4 sm:grid-cols-[1fr_auto] sm:items-center sm:p-5" aria-label={isAr ? 'تنبيهات التدريس' : 'Teaching reminders'}>
                    <div className="flex min-w-0 items-start gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-gold/15 text-brand-gold-light">
                            <ClipboardCheck size={19} />
                        </span>
                        <div className="min-w-0">
                            <h2 className="font-black text-white">{isAr ? 'تحتاج إلى انتباهك' : 'Needs your attention'}</h2>
                            <p className="mt-1 text-sm text-gray-300">
                                {isAr
                                    ? `${data?.ungradedSubmissionCount ?? 0} تسليم بانتظار التصحيح · ${(data?.dueNext7TaskCount ?? 0)} مهمة تستحق خلال 7 أيام`
                                    : `${data?.ungradedSubmissionCount ?? 0} submissions awaiting grading · ${data?.dueNext7TaskCount ?? 0} tasks due in 7 days`}
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-wrap gap-2 sm:justify-end">
                        {(data?.ungradedSubmissionCount ?? 0) > 0 && (
                            <Link href="/dashboard/submissions" className="inline-flex items-center justify-center rounded-xl bg-brand-gold px-4 py-2.5 text-sm font-black text-ink-on-gold transition hover:bg-brand-gold-light">
                                {isAr ? 'مراجعة التسليمات' : 'Review submissions'}
                            </Link>
                        )}
                        {(data?.dueNext7TaskCount ?? 0) > 0 && (
                            <Link href="/dashboard/teaching" className="inline-flex items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2.5 text-sm font-black text-white transition hover:bg-white/10">
                                {isAr ? 'إدارة المهام والدفعات' : 'Manage tasks and batches'}
                            </Link>
                        )}
                    </div>
                </section>
            )}

            {error && (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm font-semibold text-red-400">
                    <span>{error}</span>
                    <button
                        type="button"
                        onClick={() => void refetch()}
                        disabled={loading}
                        className="shrink-0 rounded-lg border border-red-500/30 px-3 py-2 font-bold transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {loading
                            ? (isAr ? 'جارٍ إعادة المحاولة...' : 'Retrying...')
                            : (isAr ? 'إعادة المحاولة' : 'Try again')}
                    </button>
                </div>
            )}

            <section aria-label={isAr ? 'تقارير الدفعات' : 'Batch reports'} className="space-y-4">
                <h2 className="text-lg font-black text-white">{isAr ? 'متابعة الدفعات' : 'Batch progress'}</h2>
                {loading ? (
                    <p className="rounded-2xl border border-white/10 bg-brand-navy-dark p-5 text-center text-sm text-gray-400">
                        {isAr ? 'جارٍ تحميل التقارير...' : 'Loading reports...'}
                    </p>
                ) : error ? null : (
                    data?.openingReports.length ? (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                            {data.openingReports.map((report) => (
                                <Link
                                    key={report.id}
                                    href={`/dashboard/teaching/${report.id}`}
                                    className="rounded-2xl border border-white/10 bg-brand-navy-dark p-5 transition hover:border-brand-gold/30"
                                >
                                    <div className="mb-4 min-w-0">
                                        <p className="truncate font-black text-white">{pick(report.course, 'title')}</p>
                                        <p className="mt-1 truncate text-sm text-gray-400">
                                            {pick(report, 'name') || (isAr ? 'دفعة بدون اسم' : 'Unnamed batch')}
                                        </p>
                                    </div>
                                    <div className="grid grid-cols-2 gap-3 text-sm">
                                        <div className="rounded-xl bg-white/[0.04] p-3">
                                            <p className="text-gray-400">{isAr ? 'الحضور' : 'Attendance'}</p>
                                            <p className="mt-1 font-black text-white">
                                                {report.attendanceRate === null ? '—' : `${report.attendanceRate}%`}
                                            </p>
                                        </div>
                                        <div className="rounded-xl bg-white/[0.04] p-3">
                                            <p className="text-gray-400">{isAr ? 'تسليم الواجبات' : 'Task submissions'}</p>
                                            <p className="mt-1 font-black text-white">
                                                {report.taskSubmissionRate === null ? '—' : `${report.taskSubmissionRate}%`}
                                            </p>
                                        </div>
                                        <div className="rounded-xl bg-white/[0.04] p-3">
                                            <p className="text-gray-400">{isAr ? 'الطلاب المقبولون' : 'Approved students'}</p>
                                            <p className="mt-1 font-black text-white">{report.approvedStudentCount}</p>
                                        </div>
                                        <div className="rounded-xl bg-white/[0.04] p-3">
                                            <p className="text-gray-400">{isAr ? 'يحتاجون متابعة' : 'Need follow-up'}</p>
                                            <p className={`mt-1 font-black ${report.needsFollowUpCount ? 'text-amber-300' : 'text-white'}`}>
                                                {report.needsFollowUpCount}
                                            </p>
                                        </div>
                                    </div>
                                </Link>
                            ))}
                        </div>
                    ) : data ? (
                        <p className="rounded-2xl border border-white/10 bg-brand-navy-dark p-5 text-center text-sm text-gray-400">
                            {data.openings.length
                                ? (isAr ? 'لم تُمنح صلاحية عرض التقارير في هذه الدفعات.' : 'You do not have batch-report access for these openings.')
                                : (isAr ? 'لا توجد دفعات لعرض تقاريرها.' : 'No batches available for reporting.')}
                        </p>
                    ) : null
                )}
            </section>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <div className="rounded-2xl border border-white/10 bg-brand-navy-dark p-5">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-lg font-black text-white">{isAr ? 'دفعاتي' : 'My batches'}</h2>
                        <Link href="/dashboard/teaching" className="text-sm font-bold text-brand-gold-light hover:underline">
                            {isAr ? 'إدارة التدريس' : 'Teaching hub'}
                        </Link>
                    </div>
                    {loading ? (
                        <p className="py-8 text-center text-sm text-gray-400">{isAr ? 'جارٍ التحميل...' : 'Loading...'}</p>
                    ) : error ? null : data?.openings.length ? (
                        <div className="space-y-3">
                            {data.openings.map((opening) => (
                                <Link
                                    key={opening.id}
                                    href={`/dashboard/teaching/${opening.id}`}
                                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4 transition hover:border-brand-gold/30"
                                >
                                    <div className="min-w-0">
                                        <p className="truncate font-bold text-white">{pick(opening.course, 'title')}</p>
                                        <p className="mt-1 truncate text-xs text-gray-400">
                                            {pick(opening, 'name') || (isAr ? 'دفعة بدون اسم' : 'Unnamed batch')}
                                        </p>
                                    </div>
                                    <span className="shrink-0 rounded-full bg-white/5 px-3 py-1 text-xs font-bold text-gray-300">
                                        {statusLabel(opening.status)}
                                    </span>
                                </Link>
                            ))}
                        </div>
                    ) : data ? (
                        <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-4 py-8 text-center">
                            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-gold/10 text-brand-gold-light">
                                <BookOpen size={22} />
                            </span>
                            <h3 className="mt-4 font-black text-white">
                                {isAr ? 'ابدأ رحلتك التدريسية' : 'Start your teaching journey'}
                            </h3>
                            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-gray-400">
                                {isAr
                                    ? 'لا توجد دفعات مسندة إليك حالياً. يمكنك طلب فتح دورة أو اقتراح دورة جديدة من مركز التدريس.'
                                    : 'You do not have any assigned batches yet. Request a course opening or suggest a new course from the teaching hub.'}
                            </p>
                            <div className="mt-5 flex flex-wrap justify-center gap-2">
                                <Link
                                    href="/dashboard/teaching"
                                    className="inline-flex items-center gap-2 rounded-xl bg-brand-gold px-4 py-2.5 text-sm font-black text-ink-on-gold transition hover:bg-brand-gold-light"
                                >
                                    {isAr ? 'طلب فتح دورة' : 'Request a course opening'}
                                    <ArrowUpRight size={15} />
                                </Link>
                                <Link
                                    href="/dashboard/teaching/suggestions"
                                    className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm font-bold text-gray-200 transition hover:bg-white/[0.08]"
                                >
                                    <Lightbulb size={15} />
                                    {isAr ? 'اقتراح دورة' : 'Suggest a course'}
                                </Link>
                            </div>
                        </div>
                    ) : null}
                </div>

                <div className="rounded-2xl border border-white/10 bg-brand-navy-dark p-5">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-lg font-black text-white">{isAr ? 'الجلسات القادمة' : 'Upcoming sessions'}</h2>
                        <CalendarDays size={18} className="text-brand-gold-light" />
                    </div>
                    {loading ? (
                        <p className="py-8 text-center text-sm text-gray-400">{isAr ? 'جارٍ التحميل...' : 'Loading...'}</p>
                    ) : error ? null : data?.upcomingSessions.length ? (
                        <div className="space-y-3">
                            {data.upcomingSessions.map((session) => {
                                const startsAt = new Date(session.scheduledAt).getTime();
                                const isLive = currentTime !== null
                                    && !!session.durationMinutes
                                    && startsAt <= currentTime
                                    && startsAt + session.durationMinutes * 60_000 > currentTime;
                                return (
                                <article
                                    key={session.id}
                                    className={`rounded-xl border p-4 transition ${
                                        isLive
                                            ? 'border-emerald-500/30 bg-emerald-500/[0.06]'
                                            : 'border-white/10 bg-white/[0.03] hover:border-brand-gold/30'
                                    }`}
                                >
                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <Link
                                                href={`/dashboard/teaching/${session.opening.id}?tab=sessions`}
                                                className="truncate font-bold text-white hover:text-brand-gold-light"
                                            >
                                                {pick(session, 'title')}
                                            </Link>
                                            <p className="mt-1 truncate text-xs text-gray-400">
                                                {pick(session.opening.course, 'title')} · {pick(session.opening, 'name') || (isAr ? 'دفعة' : 'Batch')}
                                            </p>
                                            {session.durationMinutes && (
                                                <p className="mt-1 text-xs text-gray-400">
                                                    {t('liveSessions.minutes').replace('{n}', String(session.durationMinutes))}
                                                </p>
                                            )}
                                        </div>
                                        <time className="shrink-0 text-xs font-bold text-brand-gold-light">
                                            {new Date(session.scheduledAt).toLocaleString(isAr ? 'ar-SA-u-ca-gregory' : 'en-US', {
                                                dateStyle: 'medium',
                                                timeStyle: 'short',
                                            })}
                                        </time>
                                    </div>
                                    {isLive && (
                                        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-black text-emerald-300">
                                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                                            {isAr ? 'الجلسة جارية الآن' : 'Live now'}
                                        </p>
                                    )}
                                    <div className="mt-3 flex justify-end">
                                        {session.meetLink ? (
                                            <a
                                                href={session.meetLink}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-black transition ${
                                                    isLive
                                                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                                        : 'bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                                }`}
                                            >
                                                <Video size={14} />
                                                {isLive
                                                    ? (isAr ? 'انضم الآن' : 'Join now')
                                                    : (isAr ? 'دخول إلى الجلسة' : 'Join session')}
                                            </a>
                                        ) : (
                                            <Link
                                                href={`/dashboard/teaching/${session.opening.id}?tab=sessions`}
                                                className="text-xs font-bold text-brand-gold-light hover:underline"
                                            >
                                                {isAr ? 'عرض تفاصيل الجلسة' : 'View session details'}
                                            </Link>
                                        )}
                                    </div>
                                </article>
                                );
                            })}
                        </div>
                    ) : data ? (
                        <p className="py-8 text-center text-sm text-gray-400">
                            {isAr ? 'لا توجد جلسات مجدولة قادمة.' : 'No upcoming sessions are scheduled.'}
                        </p>
                    ) : null}
                </div>
            </div>

            {!error && (
                <Link
                    href="/dashboard/submissions"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-gold/20 bg-brand-gold/5 p-5 transition hover:bg-brand-gold/10"
                >
                    <div>
                        <p className="font-black text-white">{isAr ? 'مراجعة التسليمات والدرجات' : 'Review submissions and grades'}</p>
                        <p className="mt-1 text-sm text-gray-400">
                            {loading || !data
                                ? '—'
                                : isAr
                                    ? `${data.ungradedSubmissionCount} تسليم بانتظار التصحيح`
                                    : `${data.ungradedSubmissionCount} submissions awaiting grading`}
                        </p>
                    </div>
                    <ClipboardCheck size={20} className="text-brand-gold-light" />
                </Link>
            )}
        </section>
    );
}
