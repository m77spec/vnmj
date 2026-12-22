"use client";

import Link from 'next/link';
import {
  BookOpen,
  ClipboardCheck,
  ClipboardList,
  GraduationCap,
  Inbox,
  MessagesSquare,
  ArrowUpLeft,
  ArrowUpRight,
  BadgeCheck,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n-context';

export default function ClassroomQuickActions({ role }: { role: 'STUDENT' | 'INSTRUCTOR' }) {
  const { t, locale } = useI18n();
  const isAr = locale === 'ar';

  const studentActions = [
    { label: t('sidebar.my_courses'), description: t('dashboard.my_courses_desc'), href: '/dashboard/my-courses', icon: BookOpen, tone: 'sky' },
    { label: t('sidebar.tasks'), description: t('studentHome.tasks_subtitle'), href: '/dashboard/tasks', icon: ClipboardList, tone: 'amber' },
    { label: t('sidebar.my_grades'), description: t('dashboard.my_grades_desc'), href: '/dashboard/my-grades', icon: GraduationCap, tone: 'violet' },
    { label: t('sidebar.inbox'), description: isAr ? 'واصل مدرّسينك وزملاءك' : 'Talk with instructors and peers', href: '/dashboard/inbox', icon: Inbox, tone: 'emerald' },
  ];

  const instructorActions = [
    { label: isAr ? 'إدارة التدريس' : 'Teaching hub', description: isAr ? 'افتح الدفعات والدروس والاختبارات' : 'Manage batches, lessons and quizzes', href: '/dashboard/teaching', icon: ClipboardCheck, tone: 'gold' },
    { label: isAr ? 'التسليمات والدرجات' : 'Submissions & grades', description: isAr ? 'راجع أعمال الطلاب وحدد الدرجات' : 'Review student work and grades', href: '/dashboard/submissions', icon: GraduationCap, tone: 'violet' },
    { label: t('sidebar.instructor_profile'), description: isAr ? 'حدّث نبذتك وخبراتك التي يراها الطلاب' : 'Update the profile and experience students see', href: '/dashboard/instructor-profile', icon: BadgeCheck, tone: 'sky' },
    { label: isAr ? 'محادثات الدفعات' : 'Batch conversations', description: isAr ? 'تواصل مع طلابك في مكان واحد' : 'Connect with students in one place', href: '/dashboard/batch-chats', icon: MessagesSquare, tone: 'emerald' },
  ];

  const actions = role === 'STUDENT' ? studentActions : instructorActions;
  const ActionArrow = isAr ? ArrowUpLeft : ArrowUpRight;
  const arrowMotion = isAr ? 'group-hover:-translate-y-0.5 group-hover:-translate-x-0.5' : 'group-hover:-translate-y-0.5 group-hover:translate-x-0.5';
  const tones: Record<string, string> = {
    sky: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
    amber: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
    violet: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
    emerald: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    gold: 'bg-brand-gold/15 text-gold-ink dark:text-brand-gold-light',
  };

  return (
    <section aria-label={t('dashboard.quick_actions')} className="min-w-0">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-black uppercase tracking-[0.16em] text-brand-gold-dark dark:text-brand-gold-light">
            {isAr ? 'ابدأ من هنا' : 'Start here'}
          </p>
          <h2 className="mt-1 text-lg font-black text-ink">{t('dashboard.quick_actions')}</h2>
        </div>
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4">
        {actions.map(({ label, description, href, icon: Icon, tone }) => (
          <Link
            key={href}
            href={href}
            className="group relative min-w-0 overflow-hidden rounded-2xl border border-line bg-surface-raised p-3.5 shadow-sm transition duration-300 hover:-translate-y-0.5 hover:border-brand-gold/40 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised motion-reduce:transition-none sm:p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}>
                <Icon size={19} />
              </span>
              <ActionArrow size={16} aria-hidden="true" className={`shrink-0 text-ink-subtle transition group-hover:text-accent motion-reduce:transition-none ${arrowMotion}`} />
            </div>
            <h3 className="mt-3 truncate text-sm font-black text-ink">{label}</h3>
            <p className="mt-1 line-clamp-2 min-h-8 text-xs leading-4 text-ink-subtle">{description}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
