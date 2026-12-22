"use client";

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Bell, Check, Clock3, Loader, Megaphone, RefreshCw, Send, Trash2, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { api, getErrorMessage } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';

const API = '/api/admin/whatsapp';
const MAX_CAMPAIGN_RECIPIENTS = 50;

type Segment = 'students' | 'interested';
type DeliveryStatus = 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED';

interface CourseOption {
    id: string;
    titleAr: string;
    titleEn: string;
}

interface AudienceRecipient {
    id: string;
    name: string;
    phoneNumber: string;
    course: string;
}

interface AlertRecipient {
    id: string;
    name: string;
    phoneNumber: string;
    receiptAlertsEnabled: boolean;
}

interface Delivery {
    id: string;
    kind: string;
    recipientName: string;
    phoneNumber: string;
    status: DeliveryStatus;
    attempts: number;
    lastError: string | null;
    sentAt: string | null;
    createdAt: string;
}

export function WhatsAppOperations({ connected }: { connected: boolean }) {
    const { t, isRtl } = useI18n();
    const [courses, setCourses] = useState<CourseOption[]>([]);
    const [segment, setSegment] = useState<Segment>('students');
    const [courseId, setCourseId] = useState('');
    const [audience, setAudience] = useState<AudienceRecipient[]>([]);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [campaignText, setCampaignText] = useState('');
    const [manualRecipientsText, setManualRecipientsText] = useState('');
    const [campaignDelay, setCampaignDelay] = useState(30);
    const [campaignConsent, setCampaignConsent] = useState(false);
    const [campaignLoading, setCampaignLoading] = useState(false);
    const [campaignSending, setCampaignSending] = useState(false);
    const [alertRecipients, setAlertRecipients] = useState<AlertRecipient[]>([]);
    const [deliveries, setDeliveries] = useState<Delivery[]>([]);
    const [recipientName, setRecipientName] = useState('');
    const [recipientPhone, setRecipientPhone] = useState('');
    const [receiptAlertsEnabled, setReceiptAlertsEnabled] = useState(true);
    const [recipientConsent, setRecipientConsent] = useState(false);
    const [recipientSaving, setRecipientSaving] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [retryingDeliveryId, setRetryingDeliveryId] = useState<string | null>(null);

    const loadAudience = useCallback(async () => {
        setCampaignLoading(true);
        try {
            const response = await api.get<AudienceRecipient[]>(`${API}/audience`, {
                params: { segment, ...(courseId ? { courseId } : {}) },
            });
            setAudience(Array.isArray(response.data) ? response.data : []);
            setSelectedIds([]);
            setError('');
        } catch (requestError) {
            setError(getErrorMessage(requestError) || t('whatsapp.operations_load_failed'));
            setAudience([]);
            setSelectedIds([]);
        } finally {
            setCampaignLoading(false);
        }
    }, [courseId, segment, t]);

    const loadManagementData = useCallback(async () => {
        const [coursesResult, recipientsResult, deliveriesResult] = await Promise.allSettled([
            api.get<CourseOption[]>(`${API}/courses`),
            api.get<AlertRecipient[]>(`${API}/recipients`),
            api.get<Delivery[]>(`${API}/deliveries`),
        ]);
        if (coursesResult.status === 'fulfilled') {
            setCourses(Array.isArray(coursesResult.value.data) ? coursesResult.value.data : []);
        } else {
            setError(getErrorMessage(coursesResult.reason) || t('whatsapp.operations_load_failed'));
        }
        if (recipientsResult.status === 'fulfilled') {
            setAlertRecipients(Array.isArray(recipientsResult.value.data) ? recipientsResult.value.data : []);
        } else {
            setError(getErrorMessage(recipientsResult.reason) || t('whatsapp.operations_load_failed'));
        }
        if (deliveriesResult.status === 'fulfilled') {
            setDeliveries(Array.isArray(deliveriesResult.value.data) ? deliveriesResult.value.data : []);
        } else {
            setError(getErrorMessage(deliveriesResult.reason) || t('whatsapp.operations_load_failed'));
        }
        setLoading(false);
    }, [t]);

    useEffect(() => {
        const timer = window.setTimeout(() => void loadManagementData(), 0);
        return () => window.clearTimeout(timer);
    }, [loadManagementData]);

    useEffect(() => {
        const timer = window.setTimeout(() => void loadAudience(), 0);
        return () => window.clearTimeout(timer);
    }, [loadAudience]);

    useEffect(() => {
        const timer = window.setInterval(() => {
            void api.get<Delivery[]>(`${API}/deliveries`)
                .then((response) => setDeliveries(Array.isArray(response.data) ? response.data : []))
                .catch((requestError) => setError(getErrorMessage(requestError) || t('whatsapp.operations_load_failed')));
        }, 15_000);
        return () => window.clearInterval(timer);
    }, [t]);

    const addAlertRecipient = async (event: FormEvent) => {
        event.preventDefault();
        if (!recipientConsent || recipientSaving) return;
        setRecipientSaving(true);
        try {
            const response = await api.post<AlertRecipient>(`${API}/recipients`, {
                name: recipientName.trim(),
                phoneNumber: recipientPhone,
                receiptAlertsEnabled,
                consentConfirmed: true,
            });
            setAlertRecipients((current) => [response.data, ...current.filter((item) => item.id !== response.data.id)]);
            setRecipientName('');
            setRecipientPhone('');
            setRecipientConsent(false);
            toast.success(t('whatsapp.recipient_saved'));
        } catch (requestError) {
            toast.error(getErrorMessage(requestError) || t('whatsapp.recipient_save_failed'));
        } finally {
            setRecipientSaving(false);
        }
    };

    const toggleReceiptAlerts = async (recipient: AlertRecipient) => {
        try {
            const response = await api.patch<AlertRecipient>(`${API}/recipients/${recipient.id}`, {
                receiptAlertsEnabled: !recipient.receiptAlertsEnabled,
            });
            setAlertRecipients((current) => current.map((item) => item.id === recipient.id ? response.data : item));
        } catch (requestError) {
            toast.error(getErrorMessage(requestError) || t('whatsapp.recipient_save_failed'));
        }
    };

    const removeAlertRecipient = async (recipient: AlertRecipient) => {
        if (!window.confirm(t('whatsapp.recipient_remove_confirm'))) return;
        try {
            await api.delete(`${API}/recipients/${recipient.id}`);
            setAlertRecipients((current) => current.filter((item) => item.id !== recipient.id));
            toast.success(t('whatsapp.recipient_removed'));
        } catch (requestError) {
            toast.error(getErrorMessage(requestError) || t('whatsapp.recipient_save_failed'));
        }
    };

    const sendCampaign = async (event: FormEvent) => {
        event.preventDefault();
        const manualRecipients = manualRecipientsText
            .split(/\r?\n|;/)
            .map((line) => line.trim())
            .filter(Boolean)
            .map((line) => {
                const [phoneNumber, name, course] = line.split('|').map((value) => value.trim());
                return { phoneNumber, ...(name ? { name } : {}), ...(course ? { course } : {}) };
            });
        const recipientCount = selectedIds.length + manualRecipients.length;
        if (!connected || !campaignConsent || !campaignText.trim() || recipientCount === 0 || campaignSending) return;
        if (!window.confirm(`${t('whatsapp.campaign_confirm')} (${recipientCount})`)) return;
        setCampaignSending(true);
        try {
            const response = await api.post<{ queued: number }>(`${API}/campaigns`, {
                segment,
                ...(courseId ? { courseId } : {}),
                recipientIds: selectedIds,
                manualRecipients,
                delaySeconds: campaignDelay,
                text: campaignText.trim(),
                consentConfirmed: true,
            });
            toast.success(`${t('whatsapp.campaign_queued')} ${response.data.queued}`);
            setSelectedIds([]);
            setCampaignText('');
            setManualRecipientsText('');
            setCampaignConsent(false);
            await loadManagementData();
        } catch (requestError) {
            toast.error(getErrorMessage(requestError) || t('whatsapp.campaign_failed'));
        } finally {
            setCampaignSending(false);
        }
    };

    const retryDelivery = async (delivery: Delivery) => {
        setRetryingDeliveryId(delivery.id);
        try {
            await api.post(`${API}/deliveries/${delivery.id}/retry`);
            toast.success(t('whatsapp.delivery_retry_queued'));
            await loadManagementData();
        } catch (requestError) {
            toast.error(getErrorMessage(requestError) || t('whatsapp.delivery_retry_failed'));
        } finally {
            setRetryingDeliveryId(null);
        }
    };

    const toggleRecipient = (id: string) => {
        setSelectedIds((current) => current.includes(id)
            ? current.filter((item) => item !== id)
            : current.length < MAX_CAMPAIGN_RECIPIENTS ? [...current, id] : current);
    };

    const statusText = (status: DeliveryStatus) => t(`whatsapp.delivery_${status.toLowerCase()}`);
    const formatDate = (value: string) => {
        const date = new Date(value);
        return Number.isNaN(date.getTime())
            ? ''
            : new Intl.DateTimeFormat(isRtl ? 'ar' : 'en', { dateStyle: 'short', timeStyle: 'short' }).format(date);
    };

    return (
        <div className="space-y-5">
            <section id="whatsapp-campaigns" className="scroll-mt-24 overflow-hidden rounded-2xl border border-line bg-surface-raised shadow-sm">
                <header className="flex items-center gap-3 border-b border-line p-4 sm:p-5">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                        <Megaphone size={20} />
                    </span>
                    <div className="flex-1">
                        <h2 className="font-black text-ink">{t('whatsapp.campaign_title')}</h2>
                        <p className="text-xs leading-5 text-ink-muted">{t('whatsapp.campaign_hint')}</p>
                    </div>
                </header>
                <form onSubmit={sendCampaign} className="grid gap-5 p-4 sm:p-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(300px,.8fr)]">
                    <div className="space-y-4">
                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1.5 text-sm font-bold text-ink">
                                <span>{t('whatsapp.audience_segment')}</span>
                                <select
                                    value={segment}
                                    onChange={(event) => setSegment(event.target.value as Segment)}
                                    disabled={campaignLoading || campaignSending}
                                    className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm font-normal text-ink"
                                >
                                    <option value="students">{t('whatsapp.audience_students')}</option>
                                    <option value="interested">{t('whatsapp.audience_interested')}</option>
                                </select>
                            </label>
                            <label className="space-y-1.5 text-sm font-bold text-ink">
                                <span>{t('whatsapp.audience_course')}</span>
                                <select
                                    value={courseId}
                                    onChange={(event) => setCourseId(event.target.value)}
                                    disabled={campaignLoading || campaignSending}
                                    className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm font-normal text-ink"
                                >
                                    <option value="">{t('whatsapp.audience_all_courses')}</option>
                                    {courses.map((course) => (
                                        <option key={course.id} value={course.id}>{isRtl ? course.titleAr : course.titleEn}</option>
                                    ))}
                                </select>
                            </label>
                        </div>

                        <div className="overflow-hidden rounded-xl border border-line">
                            <div className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2.5">
                                <Users size={16} className="text-emerald-600" />
                                <span className="flex-1 text-sm font-bold text-ink">
                                    {t('whatsapp.audience_available')} {audience.length}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setSelectedIds(audience.slice(0, MAX_CAMPAIGN_RECIPIENTS).map((item) => item.id))}
                                    disabled={campaignLoading || audience.length === 0 || campaignSending}
                                    className="text-xs font-bold text-emerald-700 hover:underline disabled:opacity-50 dark:text-emerald-300"
                                >
                                    {t('whatsapp.audience_select_first')}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => void loadAudience()}
                                    disabled={campaignLoading || campaignSending}
                                    aria-label={t('whatsapp.refresh')}
                                    className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-raised disabled:opacity-50"
                                >
                                    <RefreshCw size={15} className={campaignLoading ? 'animate-spin' : ''} />
                                </button>
                            </div>
                            <div className="max-h-64 divide-y divide-line overflow-y-auto">
                                {campaignLoading ? (
                                    <div className="flex justify-center p-8 text-emerald-600"><Loader className="animate-spin" /></div>
                                ) : audience.length === 0 ? (
                                    <p className="p-6 text-center text-sm text-ink-muted">{t('whatsapp.audience_empty')}</p>
                                ) : audience.map((recipient) => {
                                    const checked = selectedIds.includes(recipient.id);
                                    const disabled = campaignSending || (!checked && selectedIds.length >= MAX_CAMPAIGN_RECIPIENTS);
                                    return (
                                        <label key={`${recipient.id}-${recipient.phoneNumber}`} className={`flex items-center gap-3 px-3 py-2.5 ${disabled ? 'opacity-60' : 'hover:bg-surface'}`}>
                                            <input type="checkbox" checked={checked} disabled={disabled} onChange={() => toggleRecipient(recipient.id)} className="accent-emerald-600" />
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-sm font-bold text-ink">{recipient.name}</span>
                                                <span className="block truncate text-xs text-ink-muted">{recipient.course}</span>
                                            </span>
                                            <span dir="ltr" className="text-xs text-ink-muted">{recipient.phoneNumber}</span>
                                        </label>
                                    );
                                })}
                            </div>
                            <p className="border-t border-line px-3 py-2 text-xs text-ink-muted">
                                {t('whatsapp.audience_selected')} {selectedIds.length}/{MAX_CAMPAIGN_RECIPIENTS}
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-col gap-3">
                        <label className="space-y-1.5 text-sm font-bold text-ink">
                            <span>{t('whatsapp.manual_recipients_title')}</span>
                            <textarea
                                value={manualRecipientsText}
                                onChange={(event) => setManualRecipientsText(event.target.value)}
                                maxLength={12000}
                                rows={5}
                                disabled={campaignSending}
                                placeholder={t('whatsapp.manual_recipients_placeholder')}
                                className="w-full resize-y rounded-xl border border-line bg-surface px-3 py-2.5 text-sm font-normal leading-6 text-ink outline-none focus:border-brand-gold"
                            />
                        </label>
                        <p className="text-xs text-ink-muted">{t('whatsapp.manual_recipients_hint')}</p>
                        <label className="space-y-1.5 text-sm font-bold text-ink">
                            <span>{t('whatsapp.campaign_delay')}</span>
                            <div className="flex items-center gap-2">
                                <input
                                    type="number"
                                    min={5}
                                    max={3600}
                                    value={campaignDelay}
                                    onChange={(event) => setCampaignDelay(Math.min(3600, Math.max(5, Number(event.target.value) || 5)))}
                                    disabled={campaignSending}
                                    className="w-28 rounded-xl border border-line bg-surface px-3 py-2 text-sm font-normal text-ink outline-none focus:border-brand-gold"
                                />
                                <span className="text-xs font-normal text-ink-muted">{t('whatsapp.campaign_delay_seconds')}</span>
                            </div>
                        </label>
                        <label className="space-y-1.5 text-sm font-bold text-ink">
                            <span>{t('whatsapp.campaign_message')}</span>
                            <textarea
                                value={campaignText}
                                onChange={(event) => setCampaignText(event.target.value)}
                                maxLength={4096}
                                rows={7}
                                disabled={campaignSending}
                                placeholder={t('whatsapp.campaign_message_placeholder')}
                                className="w-full resize-y rounded-xl border border-line bg-surface px-3 py-2.5 text-sm font-normal leading-6 text-ink outline-none focus:border-brand-gold"
                            />
                        </label>
                        <p className="text-xs text-ink-muted">{t('whatsapp.campaign_placeholders')}</p>
                        <label className="flex items-start gap-2 text-xs leading-5 text-ink-muted">
                            <input
                                type="checkbox"
                                checked={campaignConsent}
                                onChange={(event) => setCampaignConsent(event.target.checked)}
                                disabled={campaignSending}
                                className="mt-1 accent-emerald-600"
                            />
                            <span>{t('whatsapp.campaign_consent')}</span>
                        </label>
                        <button
                            type="submit"
                            disabled={!connected || campaignSending || campaignLoading || !campaignConsent || !campaignText.trim() || (selectedIds.length === 0 && !manualRecipientsText.trim())}
                            className="mt-auto inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-black text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {campaignSending ? <Loader size={17} className="animate-spin" /> : <Send size={17} />}
                            {campaignSending ? t('whatsapp.campaign_queueing') : t('whatsapp.campaign_send')}
                        </button>
                    </div>
                </form>
            </section>

            <section id="whatsapp-receipt-alerts" className="scroll-mt-24 overflow-hidden rounded-2xl border border-line bg-surface-raised shadow-sm">
                <header className="flex items-center gap-3 border-b border-line p-4 sm:p-5">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300">
                        <Bell size={20} />
                    </span>
                    <div className="flex-1">
                        <h2 className="font-black text-ink">{t('whatsapp.receipt_alerts_title')}</h2>
                        <p className="text-xs leading-5 text-ink-muted">{t('whatsapp.receipt_alerts_hint')}</p>
                    </div>
                </header>
                <div className="grid gap-5 p-4 sm:p-5 xl:grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)]">
                    <form onSubmit={addAlertRecipient} className="space-y-3 rounded-xl border border-line p-4">
                        <h3 className="text-sm font-black text-ink">{t('whatsapp.recipient_add_title')}</h3>
                        <input
                            value={recipientName}
                            onChange={(event) => setRecipientName(event.target.value)}
                            maxLength={80}
                            required
                            placeholder={t('whatsapp.recipient_name')}
                            disabled={recipientSaving}
                            className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-ink"
                        />
                        <input
                            type="tel"
                            value={recipientPhone}
                            onChange={(event) => setRecipientPhone(event.target.value)}
                            required
                            placeholder={t('whatsapp.recipient_phone')}
                            dir="ltr"
                            disabled={recipientSaving}
                            className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-ink"
                        />
                        <label className="flex items-start gap-2 text-xs leading-5 text-ink-muted">
                            <input type="checkbox" checked={receiptAlertsEnabled} onChange={(event) => setReceiptAlertsEnabled(event.target.checked)} disabled={recipientSaving} className="mt-1 accent-emerald-600" />
                            <span>{t('whatsapp.recipient_receive_receipts')}</span>
                        </label>
                        <label className="flex items-start gap-2 text-xs leading-5 text-ink-muted">
                            <input type="checkbox" checked={recipientConsent} onChange={(event) => setRecipientConsent(event.target.checked)} disabled={recipientSaving} className="mt-1 accent-emerald-600" />
                            <span>{t('whatsapp.recipient_consent')}</span>
                        </label>
                        <button
                            type="submit"
                            disabled={recipientSaving || !recipientConsent}
                            className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-navy px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50 dark:bg-brand-gold dark:text-brand-navy-dark"
                        >
                            {recipientSaving ? <Loader size={16} className="animate-spin" /> : <Bell size={16} />}
                            {t('whatsapp.recipient_add')}
                        </button>
                    </form>

                    <div className="space-y-2">
                        {loading ? (
                            <div className="flex justify-center p-8 text-brand-gold-dark dark:text-brand-gold"><Loader className="animate-spin" /></div>
                        ) : alertRecipients.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-ink-muted">{t('whatsapp.recipient_empty')}</p>
                        ) : alertRecipients.map((recipient) => (
                            <article key={recipient.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line p-3">
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-black text-ink">{recipient.name}</p>
                                    <p dir="ltr" className="text-xs text-ink-muted">{recipient.phoneNumber}</p>
                                </div>
                                <label className="flex items-center gap-2 text-xs font-bold text-ink-muted">
                                    <input type="checkbox" checked={recipient.receiptAlertsEnabled} onChange={() => void toggleReceiptAlerts(recipient)} className="accent-emerald-600" />
                                    {t('whatsapp.recipient_receive_receipts')}
                                </label>
                                <button type="button" onClick={() => void removeAlertRecipient(recipient)} aria-label={t('whatsapp.recipient_remove')} className="rounded-lg p-2 text-red-600 hover:bg-red-500/10 dark:text-red-300">
                                    <Trash2 size={16} />
                                </button>
                            </article>
                        ))}
                    </div>
                </div>
            </section>

            <section id="whatsapp-delivery-status" className="scroll-mt-24 overflow-hidden rounded-2xl border border-line bg-surface-raised shadow-sm">
                <header className="flex items-center gap-3 border-b border-line p-4 sm:p-5">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/10 text-sky-700 dark:text-sky-300"><Clock3 size={20} /></span>
                    <div className="flex-1">
                        <h2 className="font-black text-ink">{t('whatsapp.delivery_title')}</h2>
                        <p className="text-xs leading-5 text-ink-muted">{t('whatsapp.delivery_hint')}</p>
                    </div>
                    <button type="button" onClick={() => void loadManagementData()} aria-label={t('whatsapp.refresh')} className="rounded-xl border border-line p-2.5 text-ink-muted hover:bg-surface">
                        <RefreshCw size={16} />
                    </button>
                </header>
                {error && <p role="alert" className="border-b border-red-500/10 bg-red-500/5 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
                <div className="divide-y divide-line">
                    {loading ? (
                        <div className="flex justify-center p-8 text-brand-gold-dark dark:text-brand-gold"><Loader className="animate-spin" /></div>
                    ) : deliveries.length === 0 ? (
                        <p className="p-6 text-center text-sm text-ink-muted">{t('whatsapp.delivery_empty')}</p>
                    ) : deliveries.map((delivery) => (
                        <article key={delivery.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ${delivery.status === 'SENT' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : delivery.status === 'FAILED' ? 'bg-red-500/10 text-red-700 dark:text-red-300' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'}`}>
                                {delivery.status === 'SENT' ? <Check size={13} /> : <Clock3 size={13} />}
                                {statusText(delivery.status)}
                            </span>
                            <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-bold text-ink">
                                    {delivery.kind === 'PAYMENT_RECEIPT'
                                        ? t('whatsapp.delivery_payment_receipt')
                                        : delivery.kind === 'RECEIPT_ALERT'
                                            ? t('whatsapp.delivery_receipt')
                                            : t('whatsapp.delivery_campaign')} · {delivery.recipientName}
                                </p>
                                {delivery.lastError && <p className="truncate text-xs text-red-600 dark:text-red-300">{delivery.lastError}</p>}
                            </div>
                            <span dir="ltr" className="text-xs text-ink-muted">{delivery.phoneNumber}</span>
                            <time className="text-xs text-ink-muted">{formatDate(delivery.sentAt || delivery.createdAt)}</time>
                            {delivery.status === 'FAILED' && (
                                <button
                                    type="button"
                                    onClick={() => void retryDelivery(delivery)}
                                    disabled={retryingDeliveryId !== null}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-bold text-ink hover:bg-surface disabled:opacity-50"
                                >
                                    {retryingDeliveryId === delivery.id
                                        ? <Loader size={13} className="animate-spin" />
                                        : <RefreshCw size={13} />}
                                    {retryingDeliveryId === delivery.id
                                        ? t('whatsapp.delivery_retrying')
                                        : t('whatsapp.delivery_retry')}
                                </button>
                            )}
                        </article>
                    ))}
                </div>
            </section>
        </div>
    );
}
