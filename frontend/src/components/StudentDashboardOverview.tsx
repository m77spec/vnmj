"use client";

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useFetchData } from '@/lib/useFetchData';
import { useI18n } from '@/lib/i18n-context';
import {
    AlertCircle, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, CalendarDays, CheckCircle2,
    ClipboardList, Clock, GraduationCap, Loader, Video,
} from 'lucide-react';

interface DashboardCourse {
    id: string;
    courseId: string;
    titleAr: string;
    titleEn: string;
    openingId: string | null;
    openingNameAr?: string | null;
    openingNameEn?: string | null;
    openingStatus?: string | null;
    learningCompleted: boolean;
    progressPercent: number | null;
}

interface DashboardTask {
    id: string;
    titleAr: string;
    titleEn: string;
    dueDate: string | null;
    isOverdue: boolean;
    maxScore: number;
    courseId: string;
    courseTitleAr: string;
    courseTitleEn: string;
    openingId: string;
    openingNameAr?: string | null;
    openingNameEn?: string | null;
}

interface DashboardSession {
    id: string;
    titleAr: string;
    titleEn: string;
    scheduledAt: string;
    durationMinutes?: number | null;
    meetLink?: string | null;
    courseId: string;
    courseTitleAr: string;
    courseTitleEn: string;
    openingId: string;
    openingNameAr?: string | null;
    openingNameEn?: string | null;
}

interface StudentDashboardData {
    summary: {
        activeCourseCount: number;
        completedCourseCount: number;
        pendingEnrollmentCount: number;
        reservedEnrollmentCount: number;
        pendingTaskCount: number;
        overdueTaskCount: number;
        dueTodayCount?: number;
        dueNext7Count?: number;
        pendingGradingCount: number;
    };
    courses: DashboardCourse[];
    tasks: DashboardTask[];
    upcomingSessions: DashboardSession[];
}

export default function StudentDashboardOverview() {
    const { data, loading, error, refetch } = useFetchData<StudentDashboardData>('/analytics/student-dashboard');
    const { t, pick, locale } = useI18n();
    const [currentTime, setCurrentTime] = useState<number | null>(null);
    const isAr = locale === 'ar';
    const Arrow = isAr ? ArrowLeft : ArrowRight;
    useEffect(() => {
        const updateTime = () => setCurrentTime(Date.now());
        updateTime();
        const timer = window.setInterval(updateTime, 30_000);
        return () => window.clearInterval(timer);
    }, []);

    const activeCourses = useMemo(
        () => (data?.courses ?? [])
            .filter((course) => course.openingStatus !== 'ENDED')
            .sort((a, b) => Number(a.learningCompleted) - Number(b.learningCompleted)),
        [data?.courses],
    );
    const formatDate = (value: string) => new Date(value).toLocaleString(isAr ? 'ar-SA-u-ca-gregory' : 'en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });

    if (loading) {
        return (
            <section aria-label={t('studentHome.heading')} className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
                    {[0, 1, 2, 3].map((item) => (
                        <div key={item} className="h-24 animate-pulse rounded-2xl bg-gray-200 dark:bg-white/5" />
                    ))}
                </div>
                <div className="flex items-center justify-center py-8 text-gray-500 dark:text-gray-400">
                    <Loader size={22} className="me-2 animate-spin text-brand-gold-dark dark:text-brand-gold-light" />
                    {t('common.loading')}
                </div>
            </section>
        );
    }

    if (error || !data) {
        return (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/20 bg-red-500/10 p-4 text-sm font-semibold text-red-600 dark:text-red-400">
                <span className="flex min-w-0 items-center gap-2">
                    <AlertCircle size={18} className="shrink-0" />
                    {error || t('studentHome.load_failed')}
                </span>
                <button onClick={() => void refetch()} className="rounded-lg border border-red-500/20 px-3 py-2 font-bold hover:bg-red-500/10">
                    {t('studentHome.retry')}
                </button>
            </div>
        );
    }

    const metrics = [
        { label: t('studentHome.active_courses'), value: data.summary.activeCourseCount, icon: BookOpen, color: 'text-brand-gold-dark dark:text-brand-gold-light', href: '/dashboard/my-courses' },
        { label: t('studentHome.tasks_to_do'), value: data.summary.pendingTaskCount, icon: ClipboardList, color: 'text-sky-600 dark:text-sky-300', href: '/dashboard/tasks' },
        { label: t('studentHome.overdue_tasks'), value: data.summary.overdueTaskCount, icon: AlertCircle, color: data.summary.overdueTaskCount ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-300', href: '/dashboard/tasks' },
        { label: t('studentHome.waiting_grades'), value: data.summary.pendingGradingCount, icon: GraduationCap, color: 'text-violet-600 dark:text-violet-300', href: '/dashboard/my-grades' },
    ];
    const nextTask = data.tasks[0] ?? null;
    const nextSession = data.upcomingSessions[0] ?? null;
    const focusOnTask = !!nextTask && (
        !nextSession
        || (!!nextTask.dueDate && new Date(nextTask.dueDate).getTime() <= new Date(nextSession.scheduledAt).getTime())
    );

    return (
        <section aria-label={t('studentHome.heading')} className="min-w-0 space-y-5 sm:space-y-6">
            <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
                {metrics.map(({ label, value, icon: Icon, color, href }) => (
                    <Link
                        key={label}
                        href={href}
                        aria-label={`${label}: ${value}`}
                        className="group min-w-0 rounded-2xl border border-gray-200 bg-white p-3 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-gold/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold focus-visible:ring-offset-2 dark:border-white/5 dark:bg-brand-navy-dark dark:focus-visible:ring-offset-brand-navy-dark sm:p-4"
                    >
                        <div className="mb-2 flex items-center gap-2">
                            <Icon size={17} className={`shrink-0 ${color}`} />
                            <p className="min-w-0 text-[11px] font-bold leading-snug text-gray-500 dark:text-gray-400 sm:text-xs">{label}</p>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                            <p className="text-2xl font-black tabular-nums text-brand-navy dark:text-white">{value}</p>
                            <ArrowUpRight size={15} aria-hidden="true" className="shrink-0 text-gray-400 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-brand-gold-dark dark:text-gray-500 dark:group-hover:text-brand-gold-light" />
                        </div>
                    </Link>
                ))}
            </div>

            {(data.summary.overdueTaskCount > 0 || (data.summary.dueTodayCount ?? 0) > 0 || (data.summary.dueNext7Count ?? 0) > 0) && (
                <section className="grid min-w-0 gap-3 rounded-2xl border border-amber-500/20 bg-gradient-to-r from-amber-500/10 via-white to-sky-500/5 p-4 shadow-sm dark:border-amber-400/15 dark:from-amber-500/10 dark:via-brand-navy-dark dark:to-sky-500/5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-5" aria-label={t('studentHome.reminders_heading')}>
                    <div className="flex min-w-0 items-start gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300">
                            <Clock size={19} />
                        </span>
                        <div className="min-w-0">
                            <h2 className="font-black text-brand-navy dark:text-white">{t('studentHome.reminders_heading')}</h2>
                            <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
                                {data.summary.overdueTaskCount > 0
                                    ? t('studentHome.overdue_reminder').replace('{count}', String(data.summary.overdueTaskCount))
                                    : (data.summary.dueTodayCount ?? 0) > 0
                                        ? t('studentHome.today_reminder').replace('{count}', String(data.summary.dueTodayCount))
                                        : t('studentHome.week_reminder').replace('{count}', String(data.summary.dueNext7Count ?? 0))}
                            </p>
                        </div>
                    </div>
                    <Link href="/dashboard/tasks" className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-navy px-4 py-2.5 text-sm font-black text-white transition hover:bg-brand-navy-light dark:bg-brand-gold dark:text-ink-on-gold">
                        {t('studentHome.open_tasks')} <Arrow size={14} />
                    </Link>
                </section>
            )}

            {(nextTask || nextSession) && (
                <section
                    aria-labelledby="student-next-up-heading"
                    className="relative min-w-0 overflow-hidden rounded-2xl border border-brand-gold/20 bg-gradient-to-br from-brand-navy via-brand-navy-light to-brand-navy-dark p-4 text-white shadow-lg shadow-brand-navy/10 sm:p-5"
                >
                    <div className="absolute -end-10 -top-14 h-40 w-40 rounded-full bg-brand-gold/10 blur-3xl" />
                    <div className="relative flex min-w-0 flex-wrap items-center justify-between gap-4">
                        <div className="flex min-w-0 items-start gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand-gold/20 bg-brand-gold/10 text-brand-gold-light">
                                {focusOnTask ? <ClipboardList size={19} /> : <CalendarDays size={19} />}
                            </span>
                            <div className="min-w-0">
                                <p className="text-[11px] font-black uppercase tracking-[0.14em] text-brand-gold-light">
                                    {t('studentHome.next_up')}
                                </p>
                                <h2 id="student-next-up-heading" className="mt-1 text-base font-black sm:text-lg">
                                    {focusOnTask ? pick(nextTask!, 'title') : pick(nextSession!, 'title')}
                                </h2>
                                <p className="mt-1 truncate text-sm text-gray-300">
                                    {focusOnTask
                                        ? `${t('studentHome.priority_task')} · ${pick(nextTask!, 'courseTitle')}`
                                        : `${t('studentHome.next_session')} · ${pick(nextSession!, 'courseTitle')}`}
                                </p>
                                <p className="mt-1 text-xs font-semibold text-gray-400">
                                    {focusOnTask
                                        ? nextTask!.dueDate ? formatDate(nextTask!.dueDate) : t('studentHome.no_deadline')
                                        : formatDate(nextSession!.scheduledAt)}
                                </p>
                            </div>
                        </div>
                        {focusOnTask ? (
                            <Link
                                href={`/dashboard/tasks?openingId=${encodeURIComponent(nextTask!.openingId)}`}
                                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-gold px-4 py-2.5 text-sm font-black text-ink-on-gold transition hover:bg-brand-gold-light"
                            >
                                {t('studentHome.open_tasks')} <ArrowUpRight size={15} />
                            </Link>
                        ) : nextSession!.meetLink ? (
                            <a
                                href={nextSession!.meetLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-black text-white transition hover:bg-emerald-400"
                            >
                                <Video size={15} /> {t('liveSessions.join')}
                            </a>
                        ) : (
                            <Link
                                href="/dashboard/my-courses"
                                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-white/10 px-4 py-2.5 text-sm font-black text-white transition hover:bg-white/15"
                            >
                                {t('sidebar.my_courses')} <ArrowUpRight size={15} />
                            </Link>
                        )}
                    </div>
                </section>
            )}

            <div className="grid min-w-0 gap-4 lg:grid-cols-2">
                <section className="min-w-0 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-white/5 dark:bg-brand-navy-dark sm:p-5" aria-labelledby="student-tasks-heading">
                    <div className="mb-4 flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-400">
                                <ClipboardList size={18} />
                            </span>
                            <div className="min-w-0">
                                <h2 id="student-tasks-heading" className="font-black text-brand-navy dark:text-white">{t('studentHome.tasks_heading')}</h2>
                                <p className="text-xs text-gray-500 dark:text-gray-400">{t('studentHome.tasks_subtitle')}</p>
                            </div>
                        </div>
                        <Link href="/dashboard/tasks" className="shrink-0 text-xs font-bold text-brand-gold-dark hover:underline dark:text-brand-gold-light">
                            {t('studentHome.view_all')} <Arrow size={13} className="inline" />
                        </Link>
                    </div>

                    {data.tasks.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-gray-300 px-4 py-6 text-center dark:border-white/10">
                            <CheckCircle2 size={22} className="mx-auto mb-2 text-emerald-400" />
                            <p className="text-sm font-bold text-gray-600 dark:text-gray-300">{t('studentHome.no_pending_tasks')}</p>
                        </div>
                    ) : (
                        <div className="space-y-2.5">
                            {data.tasks.map((task) => {
                                return (
                                    <Link
                                        key={task.id}
                                        href={`/dashboard/tasks?openingId=${encodeURIComponent(task.openingId)}`}
                                        className="block rounded-xl border border-gray-200 p-3 transition hover:border-brand-gold/40 dark:border-white/10 dark:hover:border-brand-gold/30"
                                    >
                                        <div className="flex min-w-0 items-start justify-between gap-3">
                                            <div className="min-w-0">
                                                <p className="break-words text-sm font-bold text-brand-navy dark:text-white">{pick(task, 'title')}</p>
                                                <p className="mt-1 truncate text-xs text-gray-500 dark:text-gray-400">{pick(task, 'courseTitle')}</p>
                                            </div>
                                            {task.dueDate && (
                                                <span className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-bold ${task.isOverdue ? 'bg-red-500/10 text-red-500 dark:text-red-300' : 'bg-gray-100 text-gray-600 dark:bg-white/5 dark:text-gray-300'}`}>
                                                    <Clock size={11} className="me-1 inline" />
                                                    {formatDate(task.dueDate)}
                                                </span>
                                            )}
                                        </div>
                                        {!task.dueDate && <p className="mt-2 text-[11px] text-gray-500">{t('studentHome.no_deadline')}</p>}
                                    </Link>
                                );
                            })}
                        </div>
                    )}
                </section>

                <section className="min-w-0 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-white/5 dark:bg-brand-navy-dark sm:p-5" aria-labelledby="student-sessions-heading">
                    <div className="mb-4 flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
                                <CalendarDays size={18} />
                            </span>
                            <div className="min-w-0">
                                <h2 id="student-sessions-heading" className="font-black text-brand-navy dark:text-white">{t('studentHome.sessions_heading')}</h2>
                                <p className="text-xs text-gray-500 dark:text-gray-400">{t('studentHome.sessions_subtitle')}</p>
                            </div>
                        </div>
                        <Link href="/dashboard/my-courses" className="shrink-0 text-xs font-bold text-brand-gold-dark hover:underline dark:text-brand-gold-light">
                            {t('studentHome.view_all')} <Arrow size={13} className="inline" />
                        </Link>
                    </div>
                    {data.upcomingSessions.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-gray-300 px-4 py-6 text-center dark:border-white/10">
                            <CalendarDays size={22} className="mx-auto mb-2 text-gray-400" />
                            <p className="text-sm font-bold text-gray-600 dark:text-gray-300">{t('studentHome.no_sessions')}</p>
                        </div>
                    ) : (
                        <div className="space-y-2.5">
                            {data.upcomingSessions.map((session) => {
                                const startsAt = new Date(session.scheduledAt).getTime();
                                const isLive = currentTime !== null
                                    && !!session.durationMinutes
                                    && startsAt <= currentTime
                                    && startsAt + session.durationMinutes * 60_000 > currentTime;
                                return (
                                <article
                                    key={session.id}
                                    className={`flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${
                                        isLive
                                            ? 'border-emerald-500/30 bg-emerald-500/5 dark:bg-emerald-500/[0.08]'
                                            : 'border-gray-200 dark:border-white/10'
                                    }`}
                                >
                                    <div className="flex min-w-0 items-start gap-2.5">
                                        <Video size={16} className="mt-0.5 shrink-0 text-emerald-400" />
                                        <div className="min-w-0">
                                            <p className="truncate text-sm font-bold text-brand-navy dark:text-white">{pick(session, 'title')}</p>
                                            <p className="mt-1 truncate text-xs text-gray-500 dark:text-gray-400">{pick(session, 'courseTitle')}</p>
                                            <p className="mt-1 text-xs font-semibold text-gray-600 dark:text-gray-300">
                                                {formatDate(session.scheduledAt)}
                                                {session.durationMinutes
                                                    ? ` · ${t('liveSessions.minutes').replace('{n}', String(session.durationMinutes))}`
                                                    : ''}
                                                {isLive && (
                                                    <span className="ms-2 inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 font-black text-emerald-700 dark:text-emerald-300">
                                                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                                                        {t('liveSessions.live_now')}
                                                    </span>
                                                )}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                                        <Link
                                            href={`/dashboard/courses/${session.courseId}/player`}
                                            className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold text-brand-navy transition hover:border-brand-gold/50 hover:bg-brand-gold/5 dark:border-white/10 dark:text-gray-200 dark:hover:border-brand-gold/30"
                                        >
                                            {t('studentHome.session_details')}
                                        </Link>
                                        {session.meetLink && (
                                            <a
                                                href={session.meetLink}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className={`shrink-0 rounded-lg px-3 py-2 text-xs font-bold transition ${
                                                    isLive
                                                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                                        : 'bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'
                                                }`}
                                            >
                                                <Video size={13} className="me-1 inline" /> {t('liveSessions.join')}
                                            </a>
                                        )}
                                    </div>
                                </article>
                                );
                            })}
                        </div>
                    )}
                </section>
            </div>

            <section aria-labelledby="student-courses-heading" className="min-w-0">
                <div className="mb-3 flex items-center justify-between gap-3">
                    <div>
                        <h2 id="student-courses-heading" className="font-black text-brand-navy dark:text-white">{t('studentHome.continue_learning')}</h2>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{t('studentHome.continue_subtitle')}</p>
                    </div>
                    <Link href="/dashboard/my-courses" className="shrink-0 text-xs font-bold text-brand-gold-dark hover:underline dark:text-brand-gold-light">
                        {t('studentHome.view_all')} <Arrow size={13} className="inline" />
                    </Link>
                </div>
                {activeCourses.length === 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-gray-300 bg-white p-4 dark:border-white/10 dark:bg-brand-navy-dark sm:p-5">
                        <p className="text-sm font-semibold text-gray-600 dark:text-gray-300">
                            {data.summary.pendingEnrollmentCount > 0 || data.summary.reservedEnrollmentCount > 0
                                ? t('studentHome.enrollment_status')
                                    .replace('{pending}', String(data.summary.pendingEnrollmentCount))
                                    .replace('{reserved}', String(data.summary.reservedEnrollmentCount))
                                : t('studentHome.no_active_courses')}
                        </p>
                        <Link
                            href={data.summary.pendingEnrollmentCount > 0 || data.summary.reservedEnrollmentCount > 0
                                ? '/dashboard/my-courses'
                                : '/dashboard/explore'}
                            className="rounded-xl bg-brand-gold px-4 py-2.5 text-sm font-black text-brand-navy-dark hover:bg-brand-gold-light"
                        >
                            {data.summary.pendingEnrollmentCount > 0 || data.summary.reservedEnrollmentCount > 0
                                ? t('studentHome.track_enrollment')
                                : t('studentHome.explore')}
                        </Link>
                    </div>
                ) : (
                    <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {activeCourses.slice(0, 3).map((course) => (
                            <Link
                                key={course.id}
                                href={`/dashboard/courses/${course.courseId}/player`}
                                className="group min-w-0 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-gold/40 dark:border-white/5 dark:bg-brand-navy-dark sm:p-5"
                            >
                                <div className="mb-3 flex items-start gap-2">
                                    <BookOpen size={18} className="mt-0.5 shrink-0 text-brand-gold-dark dark:text-brand-gold-light" />
                                    <div className="min-w-0">
                                        <h3 className="line-clamp-2 text-sm font-black text-brand-navy dark:text-white">{pick(course, 'title')}</h3>
                                        {(course.openingNameAr || course.openingNameEn) && (
                                            <p className="mt-1 truncate text-xs text-gray-500 dark:text-gray-400">{pick(course, 'openingName')}</p>
                                        )}
                                    </div>
                                </div>
                                {course.progressPercent !== null && (
                                    <div className="mb-3">
                                        <div className="mb-1.5 flex items-center justify-between text-xs font-bold">
                                            <span className="text-gray-500 dark:text-gray-400">{t('studentHome.progress')}</span>
                                            <span className="text-brand-gold-dark dark:text-brand-gold-light">{course.progressPercent}%</span>
                                        </div>
                                        <div
                                            role="progressbar"
                                            aria-label={`${t('studentHome.progress')}: ${pick(course, 'title')}`}
                                            aria-valuemin={0}
                                            aria-valuemax={100}
                                            aria-valuenow={course.progressPercent}
                                            className="h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10"
                                        >
                                            <div className="h-full rounded-full bg-gradient-to-r from-brand-gold-dark to-brand-gold-light" style={{ width: `${course.progressPercent}%` }} />
                                        </div>
                                    </div>
                                )}
                                {course.progressPercent === null && (
                                    <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">{t('studentHome.progress_unavailable')}</p>
                                )}
                                <span className={`inline-flex items-center gap-1.5 text-xs font-black transition group-hover:gap-2.5 ${
                                    course.learningCompleted
                                        ? 'text-emerald-700 dark:text-emerald-300'
                                        : 'text-brand-gold-dark dark:text-brand-gold-light'
                                }`}>
                                    {course.learningCompleted
                                        ? t('studentHome.review_completed_course')
                                        : t('myCourses.continue')}
                                    {course.learningCompleted
                                        ? <GraduationCap size={14} aria-hidden="true" />
                                        : <ArrowUpRight size={14} aria-hidden="true" />}
                                </span>
                            </Link>
                        ))}
                    </div>
                )}
            </section>
        </section>
    );
}
