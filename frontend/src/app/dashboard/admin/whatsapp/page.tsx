"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Image from 'next/image';
import { api, getErrorMessage } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { useTheme } from '@/lib/theme-context';
import toast from 'react-hot-toast';
import {
    AlertTriangle, Bell, Check, Clock3, Loader, MessageCircle, Megaphone, Paperclip, RefreshCw, Send, Smartphone, Unplug, UserPlus, Users, X,
} from 'lucide-react';
import { PageHeader } from '../components';
import { WhatsAppOperations } from './WhatsAppOperations';

type ConnectionState = 'starting' | 'awaiting_qr' | 'connecting' | 'connected' | 'disconnected' | 'logged_out' | 'error';

interface WhatsAppStatus {
    state: ConnectionState;
    jid?: string;
    qrPng?: string;
    error?: string;
}

interface WhatsAppChat {
    jid: string;
    name: string;
    lastText: string;
    lastAt: string;
    isGroup: boolean;
}

interface WhatsAppMessage {
    id: string;
    chatJid: string;
    sender: string;
    senderName: string;
    text: string;
    timestamp: string;
    fromMe: boolean;
    isGroup: boolean;
}

interface GroupParticipantResult {
    phoneNumber: string;
    status: 'added' | 'invite_pending' | 'failed' | 'unknown';
}

const API = '/api/admin/whatsapp';

export default function WhatsAppAdminPage() {
    const { t, isRtl } = useI18n();
    const { dark } = useTheme();
    const [status, setStatus] = useState<WhatsAppStatus | null>(null);
    const [chats, setChats] = useState<WhatsAppChat[]>([]);
    const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
    const [selectedJid, setSelectedJid] = useState('');
    const [search, setSearch] = useState('');
    const [draft, setDraft] = useState('');
    const [attachment, setAttachment] = useState<File | null>(null);
    const [directDialogOpen, setDirectDialogOpen] = useState(false);
    const [directPhone, setDirectPhone] = useState('');
    const [directName, setDirectName] = useState('');
    const [directText, setDirectText] = useState('');
    const [directConsent, setDirectConsent] = useState(false);
    const [directSending, setDirectSending] = useState(false);
    const [bulkDialogOpen, setBulkDialogOpen] = useState(false);
    const [bulkRecipients, setBulkRecipients] = useState<string[]>([]);
    const [bulkText, setBulkText] = useState('');
    const [bulkDelay, setBulkDelay] = useState(30);
    const [bulkConsent, setBulkConsent] = useState(false);
    const [bulkSending, setBulkSending] = useState(false);
    const [groupPanelOpen, setGroupPanelOpen] = useState(false);
    const [groupPhoneDraft, setGroupPhoneDraft] = useState('');
    const [groupConsent, setGroupConsent] = useState(false);
    const [groupWorking, setGroupWorking] = useState(false);
    const [groupResults, setGroupResults] = useState<GroupParticipantResult[]>([]);
    const [loading, setLoading] = useState(true);
    const [messagesLoading, setMessagesLoading] = useState(false);
    const [sending, setSending] = useState(false);
    const [working, setWorking] = useState(false);
    const [loadError, setLoadError] = useState('');
    const overviewRequestId = useRef(0);
    const messagesRequestId = useRef(0);

    const loadOverview = useCallback(async (silent = false) => {
        const requestId = ++overviewRequestId.current;
        try {
            const [statusResult, chatsResult] = await Promise.allSettled([
                api.get<WhatsAppStatus>(`${API}/status`),
                api.get<WhatsAppChat[]>(`${API}/chats`),
            ]);
            if (requestId === overviewRequestId.current) {
                const errors: string[] = [];
                if (statusResult.status === 'fulfilled') {
                    setStatus(statusResult.value.data);
                } else {
                    errors.push(getErrorMessage(statusResult.reason) || t('whatsapp.load_failed'));
                }
                if (chatsResult.status === 'fulfilled') {
                    setChats(Array.isArray(chatsResult.value.data) ? chatsResult.value.data : []);
                } else {
                    errors.push(getErrorMessage(chatsResult.reason) || t('whatsapp.load_failed'));
                }
                const message = errors.join(' ');
                setLoadError(message);
                if (message && !silent) toast.error(message);
            }
        } catch (error) {
            if (requestId === overviewRequestId.current) {
                const message = getErrorMessage(error) || t('whatsapp.load_failed');
                setLoadError(message);
                if (!silent) toast.error(message);
            }
        } finally {
            if (requestId === overviewRequestId.current) setLoading(false);
        }
    }, [t]);

    const loadMessages = useCallback(async (jid: string, silent = false) => {
        const requestId = ++messagesRequestId.current;
        if (!jid) {
            if (requestId === messagesRequestId.current) {
                setMessages([]);
                setMessagesLoading(false);
            }
            return;
        }
        try {
            if (!silent) setMessagesLoading(true);
            const response = await api.get<WhatsAppMessage[]>(`${API}/chats/${encodeURIComponent(jid)}/messages`);
            if (requestId === messagesRequestId.current) {
                setMessages(Array.isArray(response.data) ? response.data : []);
            }
        } catch (error) {
            if (requestId === messagesRequestId.current && !silent) {
                toast.error(getErrorMessage(error) || t('whatsapp.load_failed'));
            }
        } finally {
            if (requestId === messagesRequestId.current) setMessagesLoading(false);
        }
    }, [t]);

    useEffect(() => {
        let active = true;
        let timer: number;
        const poll = async (silent = false) => {
            await loadOverview(silent);
            if (active) timer = window.setTimeout(() => void poll(true), 5000);
        };
        timer = window.setTimeout(() => void poll(), 0);
        return () => {
            active = false;
            window.clearTimeout(timer);
            overviewRequestId.current += 1;
        };
    }, [loadOverview]);

    useEffect(() => {
        let active = true;
        let timer: number;
        const poll = async (silent = false) => {
            await loadMessages(selectedJid, silent);
            if (active && selectedJid) timer = window.setTimeout(() => void poll(true), 4000);
        };
        timer = window.setTimeout(() => void poll(), 0);
        return () => {
            active = false;
            window.clearTimeout(timer);
            messagesRequestId.current += 1;
        };
    }, [loadMessages, selectedJid]);

    const selectChat = (jid: string) => {
        messagesRequestId.current += 1;
        setMessages([]);
        setMessagesLoading(Boolean(jid));
        setSelectedJid(jid);
    };

    const filteredChats = useMemo(() => {
        const query = search.trim().toLocaleLowerCase();
        if (!query) return chats;
        return chats.filter((chat) => `${chat.name} ${chat.jid} ${chat.lastText}`.toLocaleLowerCase().includes(query));
    }, [chats, search]);

    const selectedChat = chats.find((chat) => chat.jid === selectedJid);
    const isConnected = status?.state === 'connected';

    const stateLabel = (state?: ConnectionState) => {
        switch (state) {
            case 'connected': return t('whatsapp.status_connected');
            case 'awaiting_qr': return t('whatsapp.status_awaiting_qr');
            case 'connecting': return t('whatsapp.status_connecting');
            case 'disconnected': return t('whatsapp.status_disconnected');
            case 'logged_out': return t('whatsapp.status_logged_out');
            case 'error': return t('whatsapp.status_error');
            default: return t('whatsapp.status_starting');
        }
    };

    const statusColor = isConnected
        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
        : status?.state === 'error'
            ? 'bg-red-500/10 text-red-700 dark:text-red-300'
            : 'bg-amber-500/10 text-amber-700 dark:text-amber-300';

    const startPairing = async () => {
        setWorking(true);
        try {
            await api.post(`${API}/connect`);
            await loadOverview(true);
        } catch (error) {
            toast.error(getErrorMessage(error) || t('whatsapp.load_failed'));
        } finally {
            setWorking(false);
        }
    };

    const unlink = async () => {
        if (!window.confirm(t('whatsapp.confirm_disconnect'))) return;
        setWorking(true);
        try {
            await api.post(`${API}/logout`);
            selectChat('');
            await loadOverview(true);
        } catch (error) {
            toast.error(getErrorMessage(error) || t('whatsapp.disconnect_failed'));
        } finally {
            setWorking(false);
        }
    };

    const send = async (event: FormEvent) => {
        event.preventDefault();
        const text = draft.trim();
        if ((!text && !attachment) || !selectedJid || sending || !isConnected) return;
        setSending(true);
        try {
            if (attachment) {
                const fileBase64 = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onerror = () => reject(new Error('Could not read the selected file'));
                    reader.onload = () => {
                        const result = typeof reader.result === 'string' ? reader.result : '';
                        const separator = result.indexOf(',');
                        if (separator < 0) reject(new Error('Could not encode the selected file'));
                        else resolve(result.slice(separator + 1));
                    };
                    reader.readAsDataURL(attachment);
                });
                await api.post(`${API}/media`, {
                    chatJid: selectedJid,
                    fileBase64,
                    fileName: attachment.name,
                    mimeType: attachment.type,
                    caption: text,
                });
            } else {
                await api.post(`${API}/messages`, { chatJid: selectedJid, text });
            }
            setDraft('');
            setAttachment(null);
            toast.success(t('whatsapp.sent'));
            await Promise.all([loadMessages(selectedJid, true), loadOverview(true)]);
        } catch (error) {
            toast.error(getErrorMessage(error) || t('whatsapp.send_failed'));
        } finally {
            setSending(false);
        }
    };

    const sendDirect = async (event: FormEvent) => {
        event.preventDefault();
        const phoneNumber = directPhone.trim().replace(/[()\s-]/g, '');
        const text = directText.trim()
            .replace(/\{name\}/gi, directName.trim())
            .replace(/\{phone\}/gi, phoneNumber);
        if (!/^\+[1-9]\d{7,14}$/.test(phoneNumber) || !text || !directConsent || directSending || !isConnected) return;
        if (!window.confirm(`${t('whatsapp.direct_confirm')} ${phoneNumber}?`)) return;

        setDirectSending(true);
        try {
            const response = await api.post<WhatsAppMessage>(`${API}/direct-messages`, {
                phoneNumber,
                displayName: directName.trim(),
                text,
                consentConfirmed: true,
            });
            setDirectDialogOpen(false);
            setDirectPhone('');
            setDirectName('');
            setDirectText('');
            setDirectConsent(false);
            await loadOverview(true);
            selectChat(response.data.chatJid);
            toast.success(t('whatsapp.sent'));
        } catch (error) {
            toast.error(getErrorMessage(error) || t('whatsapp.send_failed'));
        } finally {
            setDirectSending(false);
        }
    };

    const sendBulk = async (event: FormEvent) => {
        event.preventDefault();
        const recipients = bulkRecipients.filter((jid) => chats.some((chat) => chat.jid === jid && !chat.isGroup));
        const text = bulkText.trim();
        if (!text || !bulkConsent || recipients.length === 0 || recipients.length > 10 || bulkSending) return;
        if (!window.confirm(t('whatsapp.bulk_confirm'))) return;

        setBulkSending(true);
        let sent = 0;
        const failedRecipients: string[] = [];
        try {
            for (const [index, chatJid] of recipients.entries()) {
                try {
                    const chat = chats.find((item) => item.jid === chatJid);
                    const phone = chatJid.split('@')[0].replace(/[^0-9]/g, '');
                    const personalizedText = text
                        .replace(/\{name\}/gi, chat?.name?.trim() || '')
                        .replace(/\{phone\}/gi, phone ? `+${phone}` : '');
                    await api.post(`${API}/messages`, { chatJid, text: personalizedText });
                    sent += 1;
                } catch {
                    failedRecipients.push(chatJid);
                }
                if (index < recipients.length - 1) {
                    await new Promise((resolve) => window.setTimeout(resolve, bulkDelay * 1000));
                }
            }
            if (sent > 0) toast.success(`${t('whatsapp.bulk_sent')} ${sent}/${recipients.length}`);
            if (failedRecipients.length > 0) {
                toast.error(`${t('whatsapp.bulk_failed')} ${failedRecipients.length}`);
                setBulkRecipients(failedRecipients);
            } else {
                setBulkRecipients([]);
                setBulkText('');
                setBulkConsent(false);
                setBulkDialogOpen(false);
            }
            await loadOverview(true);
        } finally {
            setBulkSending(false);
        }
    };

    const addGroupParticipants = async (event: FormEvent) => {
        event.preventDefault();
        if (!selectedChat?.isGroup || !groupConsent || groupWorking || !isConnected) return;
        const phoneNumbers = groupPhoneDraft
            .split(/[\n,;]+/)
            .map((phone) => phone.trim().replace(/[()\s-]/g, ''))
            .filter(Boolean);
        const normalized = phoneNumbers.map((phone) => phone.startsWith('+') ? phone : `+${phone}`);
        if (
            normalized.length === 0 || normalized.length > 10
            || normalized.some((phone) => !/^\+[1-9]\d{7,14}$/.test(phone))
            || new Set(normalized).size !== normalized.length
        ) {
            toast.error(t('whatsapp.group_invalid_numbers'));
            return;
        }

        setGroupWorking(true);
        setGroupResults([]);
        try {
            const response = await api.post<{ results: GroupParticipantResult[] }>(`${API}/group-participants`, {
                groupJid: selectedChat.jid,
                phoneNumbers: normalized,
                consentConfirmed: true,
            });
            setGroupResults(Array.isArray(response.data.results) ? response.data.results : []);
            setGroupPhoneDraft('');
            setGroupConsent(false);
        } catch (error) {
            toast.error(getErrorMessage(error) || t('whatsapp.group_add_failed'));
        } finally {
            setGroupWorking(false);
        }
    };

    const dateTime = (value: string) => {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return '';
        return new Intl.DateTimeFormat(isRtl ? 'ar' : 'en', { dateStyle: 'short', timeStyle: 'short' }).format(date);
    };

    return (
        <div className="space-y-6 animate-fade-in">
            <PageHeader title={t('whatsapp.title')} subtitle={t('whatsapp.subtitle')} />

            <nav aria-label={t('whatsapp.quick_navigation')} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                    { href: '#whatsapp-campaigns', icon: Megaphone, label: t('whatsapp.campaign_title') },
                    { href: '#whatsapp-receipt-alerts', icon: Bell, label: t('whatsapp.receipt_alerts_title') },
                    { href: '#whatsapp-delivery-status', icon: Clock3, label: t('whatsapp.delivery_title') },
                    { href: '#whatsapp-chats', icon: MessageCircle, label: t('whatsapp.chats') },
                ].map(({ href, icon: Icon, label }) => (
                    <a
                        key={href}
                        href={href}
                        className="flex min-h-12 items-center gap-3 rounded-xl border border-line bg-surface-raised px-4 py-3 text-sm font-bold text-ink shadow-sm transition hover:border-brand-gold hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-gold"
                    >
                        <Icon size={18} className="shrink-0 text-emerald-600 dark:text-emerald-300" />
                        <span>{label}</span>
                    </a>
                ))}
            </nav>

            <div className="flex flex-col gap-4 rounded-2xl border border-amber-300/70 bg-amber-50 p-4 text-amber-950 dark:border-amber-400/20 dark:bg-amber-500/10 dark:text-amber-100 sm:flex-row sm:items-start">
                <AlertTriangle className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-300" size={20} />
                <p className="text-sm leading-6">{t('whatsapp.unofficial_warning')}</p>
            </div>

            <section className="overflow-hidden rounded-2xl border border-line bg-surface-raised shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line p-4 sm:p-5">
                    <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">
                            <Smartphone size={22} />
                        </div>
                        <div>
                            <h2 className="font-black text-ink">{t('whatsapp.connected_as')}</h2>
                            {status?.jid && <p className="mt-0.5 text-xs text-ink-muted" dir="ltr">{status.jid}</p>}
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-black ${statusColor}`}>
                            {isConnected ? <Check size={14} /> : <span className="h-2 w-2 animate-pulse rounded-full bg-current" />}
                            {stateLabel(status?.state)}
                        </span>
                        <button
                            type="button"
                            onClick={() => void loadOverview()}
                            disabled={working}
                            aria-label={t('whatsapp.refresh')}
                            className="rounded-xl border border-line p-2.5 text-ink-muted transition hover:bg-surface disabled:opacity-50"
                        >
                            <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
                        </button>
                        {isConnected ? (
                            <button
                                type="button"
                                onClick={() => void unlink()}
                                disabled={working}
                                className="inline-flex items-center gap-2 rounded-xl bg-red-500/10 px-3 py-2.5 text-sm font-bold text-red-700 transition hover:bg-red-500/15 disabled:opacity-50 dark:text-red-300"
                            >
                                {working ? <Loader size={16} className="animate-spin" /> : <Unplug size={16} />}
                                {t('whatsapp.disconnect')}
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={() => void startPairing()}
                                disabled={working}
                                className="inline-flex items-center gap-2 rounded-xl bg-brand-navy px-3 py-2.5 text-sm font-bold text-white transition hover:bg-brand-navy-light disabled:opacity-50 dark:bg-brand-gold dark:text-brand-navy-dark"
                            >
                                {working ? <Loader size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                                {t('whatsapp.connect')}
                            </button>
                        )}
                    </div>
                </div>
                {status?.qrPng && !isConnected && (
                    <div className="flex flex-col items-center gap-3 bg-surface p-5 text-center">
                        <h3 className="font-black text-ink">{t('whatsapp.qr_title')}</h3>
                        <Image
                            src={`data:image/png;base64,${status.qrPng}`}
                            alt={t('whatsapp.qr_title')}
                            width={256}
                            height={256}
                            unoptimized
                            className="h-64 w-64 rounded-xl bg-white p-2 shadow-sm"
                        />
                        <p className="max-w-xl text-sm leading-6 text-ink-muted">{t('whatsapp.qr_steps')}</p>
                    </div>
                )}
                {status?.state === 'error' && status.error && (
                    <p role="alert" className="border-t border-red-500/10 bg-red-500/5 px-5 py-3 text-sm text-red-700 dark:text-red-300">
                        {status.error}
                    </p>
                )}
                {isConnected && (
                    <div className="flex flex-col gap-1 border-t border-line px-5 py-3 text-xs leading-5 text-ink-muted sm:flex-row sm:justify-between">
                        <span>{t('whatsapp.connected_hint')}</span>
                        <span>{t('whatsapp.history_hint')}</span>
                    </div>
                )}
            </section>

            <WhatsAppOperations connected={Boolean(isConnected)} />

            {loadError && (
                <div role="alert" className="rounded-xl border border-red-500/20 bg-red-500/5 p-3 text-sm text-red-700 dark:text-red-300">
                    {loadError}
                </div>
            )}

            <section id="whatsapp-chats" className="scroll-mt-24 grid min-h-[560px] overflow-hidden rounded-2xl border border-line bg-surface-raised shadow-sm lg:grid-cols-[320px_1fr]">
                <aside className="flex min-h-[260px] flex-col border-b border-line lg:border-b-0 lg:border-e">
                    <div className="flex items-center gap-2 border-b border-line px-4 py-4">
                        <MessageCircle size={18} className="text-emerald-600 dark:text-emerald-300" />
                        <h2 className="flex-1 font-black text-ink">{t('whatsapp.chats')}</h2>
                        <button
                            type="button"
                            onClick={() => setDirectDialogOpen(true)}
                            disabled={!isConnected}
                            aria-label={t('whatsapp.direct_open')}
                            title={t('whatsapp.direct_open')}
                            className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-2 text-xs font-bold text-ink-muted transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            <UserPlus size={15} />
                        </button>
                        <button
                            type="button"
                            onClick={() => setBulkDialogOpen(true)}
                            disabled={!isConnected || chats.filter((chat) => !chat.isGroup).length === 0}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600/10 px-2.5 py-2 text-xs font-bold text-emerald-700 transition hover:bg-emerald-600/15 disabled:cursor-not-allowed disabled:opacity-50 dark:text-emerald-300"
                        >
                            <Megaphone size={14} />{t('whatsapp.bulk_open')}
                        </button>
                        <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-bold text-ink-muted">{chats.length}</span>
                    </div>
                    <div className="border-b border-line p-3">
                        <input
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder={t('whatsapp.search')}
                            className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-ink outline-none transition placeholder:text-ink-muted focus:border-brand-gold"
                        />
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto">
                        {loading && chats.length === 0 ? (
                            <div className="flex h-40 items-center justify-center text-brand-gold-dark dark:text-brand-gold"><Loader className="animate-spin" /></div>
                        ) : filteredChats.length === 0 ? (
                            <p className="px-5 py-8 text-center text-sm leading-6 text-ink-muted">{t('whatsapp.empty_chats')}</p>
                        ) : filteredChats.map((chat) => (
                            <button
                                key={chat.jid}
                                type="button"
                                onClick={() => selectChat(chat.jid)}
                                className={`flex w-full items-start gap-3 border-b border-line px-4 py-3 text-start transition ${selectedJid === chat.jid ? 'bg-brand-gold/10' : 'hover:bg-surface'}`}
                            >
                                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 font-black text-emerald-700 dark:text-emerald-300">
                                    {(chat.name || chat.jid).slice(0, 1).toUpperCase()}
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="flex items-center justify-between gap-2">
                                        <span className="truncate text-sm font-black text-ink">{chat.name || chat.jid}</span>
                                        <span className="shrink-0 text-[10px] text-ink-muted">{dateTime(chat.lastAt)}</span>
                                    </span>
                                    <span className="mt-1 flex items-center gap-1.5">
                                        {chat.isGroup && <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">{t('whatsapp.group')} ·</span>}
                                        <span className="truncate text-xs text-ink-muted">{chat.lastText || t('whatsapp.no_preview')}</span>
                                    </span>
                                </span>
                            </button>
                        ))}
                    </div>
                </aside>

                <div className={`flex min-h-[420px] flex-col ${dark ? 'bg-brand-navy-dark' : 'bg-surface'}`}>
                    {selectedChat ? (
                        <>
                            <header className="flex items-center gap-3 border-b border-line px-4 py-3 sm:px-5">
                                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                                    <MessageCircle size={19} />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <h3 className="truncate font-black text-ink">{selectedChat.name}</h3>
                                    <p className="truncate text-xs text-ink-muted" dir="ltr">{selectedChat.jid}</p>
                                </div>
                                {selectedChat.isGroup && <span className="text-xs font-bold text-ink-muted">{t('whatsapp.group')}</span>}
                                {selectedChat.isGroup && (
                                    <button
                                        type="button"
                                        onClick={() => setGroupPanelOpen((open) => !open)}
                                        disabled={!isConnected}
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-brand-gold/15 px-2.5 py-2 text-xs font-bold text-ink transition hover:bg-brand-gold/25 disabled:opacity-50"
                                    >
                                        <UserPlus size={15} />{t('whatsapp.group_add')}
                                    </button>
                                )}
                            </header>
                            {selectedChat.isGroup && groupPanelOpen && (
                                <form onSubmit={addGroupParticipants} className="space-y-3 border-b border-line bg-surface-raised p-4">
                                    <div className="flex items-center gap-2 text-sm font-black text-ink">
                                        <Users size={17} className="text-emerald-600" />{t('whatsapp.group_add_title')}
                                    </div>
                                    <p className="text-xs leading-5 text-ink-muted">{t('whatsapp.group_add_hint')}</p>
                                    <textarea
                                        value={groupPhoneDraft}
                                        onChange={(event) => setGroupPhoneDraft(event.target.value)}
                                        rows={3}
                                        maxLength={2000}
                                        disabled={groupWorking}
                                        placeholder={t('whatsapp.group_numbers_placeholder')}
                                        className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:border-brand-gold"
                                        dir="ltr"
                                    />
                                    <label className="flex items-start gap-2 text-xs leading-5 text-ink-muted">
                                        <input
                                            type="checkbox"
                                            checked={groupConsent}
                                            onChange={(event) => setGroupConsent(event.target.checked)}
                                            disabled={groupWorking}
                                            className="mt-1 accent-emerald-600"
                                        />
                                        <span>{t('whatsapp.group_consent')}</span>
                                    </label>
                                    <button
                                        type="submit"
                                        disabled={!isConnected || groupWorking || !groupConsent || !groupPhoneDraft.trim()}
                                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        {groupWorking ? <Loader size={16} className="animate-spin" /> : <UserPlus size={16} />}
                                        {t('whatsapp.group_add')}
                                    </button>
                                    {groupResults.length > 0 && (
                                        <ul className="space-y-1 text-xs">
                                            {groupResults.map((result) => (
                                                <li key={`${result.phoneNumber}-${result.status}`} className="flex items-center justify-between gap-3">
                                                    <span dir="ltr">{result.phoneNumber}</span>
                                                    <span className={result.status === 'added' ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}>
                                                        {t(`whatsapp.group_result_${result.status}`)}
                                                    </span>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </form>
                            )}
                            <div className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-6">
                                {messagesLoading && messages.length === 0 ? (
                                    <div className="flex h-full items-center justify-center text-brand-gold-dark dark:text-brand-gold"><Loader className="animate-spin" /></div>
                                ) : messages.length === 0 ? (
                                    <p className="py-12 text-center text-sm text-ink-muted">{t('whatsapp.empty_messages')}</p>
                                ) : messages.map((message) => (
                                    <div key={message.id} className={`flex ${message.fromMe ? 'justify-end' : 'justify-start'}`}>
                                        <article className={`max-w-[85%] rounded-2xl px-4 py-2.5 shadow-sm ${message.fromMe
                                            ? 'rounded-ee-md bg-emerald-600 text-white'
                                            : 'rounded-es-md border border-line bg-surface-raised text-ink'}`}>
                                            {!message.fromMe && selectedChat.isGroup && message.senderName && (
                                                <p className="mb-1 text-[11px] font-black text-emerald-700 dark:text-emerald-300">{message.senderName}</p>
                                            )}
                                            <p className="whitespace-pre-wrap break-words text-sm leading-6">{message.text}</p>
                                            <time className={`mt-1 block text-end text-[10px] ${message.fromMe ? 'text-white/70' : 'text-ink-muted'}`}>
                                                {dateTime(message.timestamp)}
                                            </time>
                                        </article>
                                    </div>
                                ))}
                            </div>
                            <form onSubmit={send} className="flex items-end gap-2 border-t border-line p-3 sm:p-4">
                                <label className={`flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-line text-ink-muted transition hover:bg-surface ${!isConnected || sending ? 'pointer-events-none opacity-50' : ''}`}>
                                    <Paperclip size={18} />
                                    <input
                                        type="file"
                                        className="sr-only"
                                        accept="image/jpeg,image/png,video/mp4,audio/mpeg,audio/mp4,audio/ogg,application/pdf,text/plain"
                                        disabled={!isConnected || sending}
                                        onChange={(event) => {
                                            const file = event.target.files?.[0] ?? null;
                                            event.target.value = '';
                                            if (!file) return;
                                            if (file.size > 5 * 1024 * 1024) {
                                                toast.error(t('whatsapp.file_too_large'));
                                                return;
                                            }
                                            const supported = new Set([
                                                'image/jpeg', 'image/png', 'video/mp4',
                                                'audio/mpeg', 'audio/mp4', 'audio/ogg',
                                                'application/pdf', 'text/plain',
                                            ]);
                                            if (!supported.has(file.type)) {
                                                toast.error(t('whatsapp.file_type_not_supported'));
                                                return;
                                            }
                                            setAttachment(file);
                                        }}
                                    />
                                </label>
                                <textarea
                                    value={draft}
                                    onChange={(event) => setDraft(event.target.value)}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter' && !event.shiftKey) {
                                            event.preventDefault();
                                            event.currentTarget.form?.requestSubmit();
                                        }
                                    }}
                                    maxLength={attachment ? 1024 : 4096}
                                    rows={1}
                                    disabled={!isConnected || sending}
                                    placeholder={isConnected ? (attachment ? t('whatsapp.caption_placeholder') : t('whatsapp.message_placeholder')) : t('whatsapp.status_disconnected')}
                                    className="max-h-32 min-h-11 flex-1 resize-y rounded-xl border border-line bg-surface-raised px-3 py-2.5 text-sm text-ink outline-none placeholder:text-ink-muted focus:border-brand-gold disabled:opacity-60"
                                />
                                {attachment && (
                                    <button
                                        type="button"
                                        onClick={() => setAttachment(null)}
                                        className="mb-1 inline-flex max-w-36 items-center gap-1 rounded-lg bg-surface px-2 py-1 text-xs text-ink-muted"
                                        title={attachment.name}
                                    >
                                        <span className="truncate">{attachment.name}</span><X size={13} />
                                    </button>
                                )}
                                <button
                                    type="submit"
                                    disabled={!isConnected || sending || (!draft.trim() && !attachment)}
                                    aria-label={t('whatsapp.send')}
                                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {sending ? <Loader size={18} className="animate-spin" /> : <Send size={18} className={isRtl ? 'rotate-180' : ''} />}
                                </button>
                            </form>
                        </>
                    ) : (
                        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
                            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">
                                <MessageCircle size={30} />
                            </div>
                            <p className="max-w-sm text-sm leading-6 text-ink-muted">{t('whatsapp.choose_chat')}</p>
                        </div>
                    )}
                </div>
            </section>

            {directDialogOpen && (
                <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto overscroll-contain bg-black/50 p-4 sm:items-center" role="presentation">
                    <section
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="whatsapp-direct-title"
                        className="my-auto flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-line bg-surface-raised shadow-2xl"
                    >
                        <header className="flex shrink-0 items-center gap-3 border-b border-line p-4">
                            <UserPlus size={20} className="text-emerald-600" />
                            <h2 id="whatsapp-direct-title" className="flex-1 font-black text-ink">{t('whatsapp.direct_title')}</h2>
                            <button
                                type="button"
                                onClick={() => setDirectDialogOpen(false)}
                                disabled={directSending}
                                aria-label={t('whatsapp.close')}
                                className="rounded-lg p-2 text-ink-muted hover:bg-surface disabled:opacity-50"
                            >
                                <X size={18} />
                            </button>
                        </header>
                        <form onSubmit={sendDirect} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4">
                            <p className="text-xs leading-5 text-ink-muted">{t('whatsapp.direct_hint')}</p>
                            <label className="space-y-1.5 text-sm font-bold text-ink">
                                <span>{t('whatsapp.direct_phone')}</span>
                                <input
                                    type="tel"
                                    autoComplete="tel"
                                    required
                                    value={directPhone}
                                    onChange={(event) => setDirectPhone(event.target.value)}
                                    disabled={directSending}
                                    placeholder={t('whatsapp.direct_phone_placeholder')}
                                    dir="ltr"
                                    className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm font-normal text-ink outline-none focus:border-brand-gold"
                                />
                            </label>
                            <label className="space-y-1.5 text-sm font-bold text-ink">
                                <span>{t('whatsapp.direct_name')}</span>
                                <input
                                    type="text"
                                    maxLength={80}
                                    value={directName}
                                    onChange={(event) => setDirectName(event.target.value)}
                                    disabled={directSending}
                                    placeholder={t('whatsapp.direct_name_placeholder')}
                                    className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm font-normal text-ink outline-none focus:border-brand-gold"
                                />
                            </label>
                            <label className="space-y-1.5 text-sm font-bold text-ink">
                                <span>{t('whatsapp.message_placeholder')}</span>
                                <textarea
                                    required
                                    value={directText}
                                    onChange={(event) => setDirectText(event.target.value)}
                                    maxLength={4096}
                                    rows={4}
                                    disabled={directSending}
                                    placeholder={t('whatsapp.message_placeholder')}
                                    className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm font-normal text-ink outline-none focus:border-brand-gold"
                                />
                            </label>
                            <label className="flex items-start gap-2 text-xs leading-5 text-ink-muted">
                                <input
                                    type="checkbox"
                                    checked={directConsent}
                                    onChange={(event) => setDirectConsent(event.target.checked)}
                                    disabled={directSending}
                                    className="mt-1 accent-emerald-600"
                                />
                                <span>{t('whatsapp.direct_consent')}</span>
                            </label>
                            <div className="flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setDirectDialogOpen(false)}
                                    disabled={directSending}
                                    className="rounded-xl border border-line px-4 py-2.5 text-sm font-bold text-ink-muted disabled:opacity-50"
                                >
                                    {t('whatsapp.cancel')}
                                </button>
                                <button
                                    type="submit"
                                    disabled={!isConnected || directSending || !directConsent || !directText.trim() || !/^\+[1-9]\d{7,14}$/.test(directPhone.trim().replace(/[()\s-]/g, ''))}
                                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {directSending ? <Loader size={16} className="animate-spin" /> : <Send size={16} />}
                                    {directSending ? t('whatsapp.direct_sending') : t('whatsapp.send')}
                                </button>
                            </div>
                        </form>
                    </section>
                </div>
            )}

            {bulkDialogOpen && (
                <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto overscroll-contain bg-black/50 p-4 sm:items-center" role="presentation">
                    <section
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="whatsapp-bulk-title"
                        className="my-auto flex max-h-[calc(100dvh-2rem)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line bg-surface-raised shadow-2xl"
                    >
                        <header className="flex shrink-0 items-center gap-3 border-b border-line p-4">
                            <Megaphone size={20} className="text-emerald-600" />
                            <h2 id="whatsapp-bulk-title" className="flex-1 font-black text-ink">{t('whatsapp.bulk_title')}</h2>
                            <button
                                type="button"
                                onClick={() => setBulkDialogOpen(false)}
                                disabled={bulkSending}
                                aria-label={t('whatsapp.close')}
                                className="rounded-lg p-2 text-ink-muted hover:bg-surface disabled:opacity-50"
                            >
                                <X size={18} />
                            </button>
                        </header>
                        <form onSubmit={sendBulk} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4">
                            <p className="text-xs leading-5 text-ink-muted">{t('whatsapp.bulk_hint')}</p>
                            <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-line p-2">
                                {chats.filter((chat) => !chat.isGroup).map((chat) => {
                                    const checked = bulkRecipients.includes(chat.jid);
                                    const limitReached = bulkRecipients.length >= 10 && !checked;
                                    return (
                                        <label key={chat.jid} className={`flex items-center gap-2 rounded-lg px-2 py-2 text-sm ${limitReached ? 'opacity-50' : 'hover:bg-surface'}`}>
                                            <input
                                                type="checkbox"
                                                checked={checked}
                                                disabled={bulkSending || limitReached}
                                                onChange={(event) => setBulkRecipients((current) => event.target.checked
                                                    ? [...current, chat.jid]
                                                    : current.filter((jid) => jid !== chat.jid))}
                                                className="accent-emerald-600"
                                            />
                                            <span className="min-w-0 flex-1 truncate text-ink">{chat.name || chat.jid}</span>
                                            <span className="text-xs text-ink-muted" dir="ltr">{chat.jid.split('@')[0]}</span>
                                        </label>
                                    );
                                })}
                            </div>
                            <p className="text-xs font-bold text-ink-muted">
                                {t('whatsapp.bulk_selected')} {bulkRecipients.length}/10
                            </p>
                            <textarea
                                value={bulkText}
                                onChange={(event) => setBulkText(event.target.value)}
                                maxLength={4096}
                                rows={4}
                                disabled={bulkSending}
                                placeholder={t('whatsapp.message_placeholder')}
                                className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:border-brand-gold"
                            />
                            <p className="text-xs text-ink-muted">{t('whatsapp.bulk_placeholders')}</p>
                            <label className="space-y-1.5 text-sm font-bold text-ink">
                                <span>{t('whatsapp.bulk_delay')}</span>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="number"
                                        min={5}
                                        max={3600}
                                        value={bulkDelay}
                                        onChange={(event) => setBulkDelay(Math.min(3600, Math.max(5, Number(event.target.value) || 5)))}
                                        disabled={bulkSending}
                                        className="w-28 rounded-xl border border-line bg-surface px-3 py-2 text-sm font-normal text-ink outline-none focus:border-brand-gold"
                                    />
                                    <span className="text-xs font-normal text-ink-muted">{t('whatsapp.campaign_delay_seconds')}</span>
                                </div>
                            </label>
                            <label className="flex items-start gap-2 text-xs leading-5 text-ink-muted">
                                <input
                                    type="checkbox"
                                    checked={bulkConsent}
                                    onChange={(event) => setBulkConsent(event.target.checked)}
                                    disabled={bulkSending}
                                    className="mt-1 accent-emerald-600"
                                />
                                <span>{t('whatsapp.bulk_consent')}</span>
                            </label>
                            <div className="flex justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={() => setBulkDialogOpen(false)}
                                    disabled={bulkSending}
                                    className="rounded-xl border border-line px-4 py-2.5 text-sm font-bold text-ink-muted disabled:opacity-50"
                                >
                                    {t('whatsapp.cancel')}
                                </button>
                                <button
                                    type="submit"
                                    disabled={!isConnected || bulkSending || !bulkConsent || !bulkText.trim() || bulkRecipients.length === 0}
                                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    {bulkSending ? <Loader size={16} className="animate-spin" /> : <Send size={16} />}
                                    {bulkSending ? t('whatsapp.bulk_sending') : t('whatsapp.bulk_send')}
                                </button>
                            </div>
                        </form>
                    </section>
                </div>
            )}
        </div>
    );
}
