"use client";

import { useFetchData } from '@/lib/useFetchData';
import { api, getErrorMessage, fetchProtectedFile, downloadProtectedFile } from '@/lib/api';
import { useI18n } from '@/lib/i18n-context';
import { useEffect, useState } from 'react';
import Image from 'next/image';
import toast from 'react-hot-toast';
import { Check, X, FileImage, ExternalLink, RefreshCw, ShieldCheck, Wallet, CreditCard, Save, Tag, RotateCcw, UserRound, CalendarDays, FileText, Download, Mail } from 'lucide-react';
import { PageHeader, Badge, EmptyState, BtnSoft, BtnPrimary, type Tone } from '../components';
import { formatPrice } from '@/lib/format';

interface FinanceReviewer {
    id: string;
    email: string;
    role: string;
}

interface FinanceCoupon {
    id: string;
    name: string;
    sourceName?: string | null;
    channel?: string | null;
    type: 'PERCENT' | 'AMOUNT';
    value: number | string;
}

interface CouponPayment {
    id: string;
    status: string;
    amount: number | string;
    couponCode?: string | null;
    coupon?: FinanceCoupon | null;
    redemption?: { amountOff: number | string } | null;
}

type EnrollmentPayment = CouponPayment;

interface Enrollment {
    id: string;
    createdAt: string;
    status: string;
    receiptFileUrl?: string | null;
    financeOfficerNotes?: string | null;
    reviewedAt?: string | null;
    reviewedBy?: FinanceReviewer | null;
    student?: { id?: string; email: string } | null;
    course?: { titleAr?: string | null; titleEn?: string | null } | null;
    opening?: { price: string; currency?: string; nameAr?: string | null; nameEn?: string | null; isPublished: boolean } | null;
    payments?: EnrollmentPayment[] | null;
}

interface Payment {
    id: string;
    amount: number | string;
    currency: string;
    status: string;
    provider: string;
    method?: string | null;
    createdAt: string;
    hasReceipt: boolean;
    enrollmentId?: string | null;
    couponCode?: string | null;
    coupon?: FinanceCoupon | null;
    redemption?: { amountOff: number | string } | null;
    student?: { id: string; email: string; fullName: string } | null;
    opening?: {
        price: number | string;
        nameAr?: string | null;
        nameEn?: string | null;
        course?: { titleAr?: string | null; titleEn?: string | null } | null;
    } | null;
    enrollment?: {
        id: string;
        status: string;
        reviewedAt?: string | null;
        reviewedBy?: FinanceReviewer | null;
        course?: { titleAr?: string | null; titleEn?: string | null } | null;
    } | null;
}

interface PaymentReceipt {
    id: string;
    receiptNumber: string;
    paymentId: string;
    studentEmail: string;
    student: { id: string; email: string };
    courseTitleAr: string;
    courseTitleEn: string;
    amount: number | string;
    currency: string;
    paymentMethod?: string | null;
    paymentProvider: string;
    paidAt: string;
    deliveredAt: string;
    emailSentAt?: string | null;
    emailAttempts?: number;
    emailLastError?: string | null;
    createdAt: string;
}

interface RefundRequest {
    id: string;
    status: string;
    amount: number | string;
    currency: string;
    method: string;
    accountName: string;
    accountNumber: string;
    studentNote?: string | null;
    reviewerNote?: string | null;
    reviewedAt?: string | null;
    completedAt?: string | null;
    payoutReference?: string | null;
    payoutProofFileUrl?: string | null;
    createdAt: string;
    student?: { email: string } | null;
    course?: { titleAr?: string | null; titleEn?: string | null } | null;
    opening?: { nameAr?: string | null; nameEn?: string | null } | null;
    payment?: {
        id: string;
        provider?: string | null;
        providerRef?: string | null;
        receiptFileUrl?: string | null;
        enrollmentId?: string | null;
        couponCode?: string | null;
        coupon?: { name: string; type: 'PERCENT' | 'AMOUNT'; value: number | string } | null;
    } | null;
}

const statusTone: Record<string, Tone> = {
    PENDING: 'amber',
    PROCESSING: 'blue',
    APPROVED: 'green',
    REJECTED: 'red',
    RESERVED: 'blue',
    PAID: 'green',
    FAILED: 'red',
    REFUNDED: 'purple',
    CANCELLED: 'gray',
    REVOKED: 'navy',
};

type Filter = 'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'RESERVED';

export default function AdminFinancePage() {
    const { data: enrollments, loading, error, refetch } = useFetchData<Enrollment[]>('/enrollments/all');
    const [activeTab, setActiveTab] = useState<'enrollments' | 'reservations' | 'payments' | 'receipts' | 'refunds'>('enrollments');
    const { data: payments, loading: paymentsLoading, error: paymentsError, refetch: refetchPayments } = useFetchData<Payment[]>(activeTab === 'payments' ? '/payments' : null);
    const { data: paymentReceipts, loading: paymentReceiptsLoading, error: paymentReceiptsError, refetch: refetchPaymentReceipts } = useFetchData<PaymentReceipt[]>(activeTab === 'receipts' ? '/api/admin/finance/receipts' : null);
    const { data: refunds, loading: refundsLoading, error: refundsError, refetch: refetchRefunds } = useFetchData<RefundRequest[]>(activeTab === 'refunds' ? '/refunds' : null);
    const { t, pick, locale } = useI18n();
    const [statusFilter, setStatusFilter] = useState<Filter>('PENDING');
    const [selected, setSelected] = useState<Enrollment | null>(null);
    const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
    const [receiptLoading, setReceiptLoading] = useState(false);
    const [receiptError, setReceiptError] = useState<string | null>(null);
    const [isRejecting, setIsRejecting] = useState(false);
    const [reason, setReason] = useState('');
    const [reviewPassword, setReviewPassword] = useState('');
    const [processing, setProcessing] = useState(false);
    const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);
    const [paymentReviewStatus, setPaymentReviewStatus] = useState<'APPROVED' | 'REJECTED' | null>(null);
    const [paymentReviewReason, setPaymentReviewReason] = useState('');
    const [paymentReviewPassword, setPaymentReviewPassword] = useState('');
    const [paymentReceiptUrl, setPaymentReceiptUrl] = useState<string | null>(null);
    const [paymentReceiptName, setPaymentReceiptName] = useState('');
    const [paymentReceiptLoading, setPaymentReceiptLoading] = useState(false);
    const [paymentReceiptError, setPaymentReceiptError] = useState<string | null>(null);
    const [selectedRefund, setSelectedRefund] = useState<RefundRequest | null>(null);
    const [refundRejecting, setRefundRejecting] = useState(false);
    const [refundReason, setRefundReason] = useState('');
    const [refundPayoutReference, setRefundPayoutReference] = useState('');
    const [refundProcessing, setRefundProcessing] = useState(false);
    const [refundReceiptUrl, setRefundReceiptUrl] = useState<string | null>(null);
    const [refundReceiptLoading, setRefundReceiptLoading] = useState(false);
    const [refundReceiptError, setRefundReceiptError] = useState<string | null>(null);
    const [refundProofUrl, setRefundProofUrl] = useState<string | null>(null);
    const [refundProofFile, setRefundProofFile] = useState<File | null>(null);
    const [refundProofLoading, setRefundProofLoading] = useState(false);
    const [refundProofError, setRefundProofError] = useState<string | null>(null);
    const [downloadingPaymentReceiptId, setDownloadingPaymentReceiptId] = useState<string | null>(null);
    const [resendingPaymentReceiptId, setResendingPaymentReceiptId] = useState<string | null>(null);

    const downloadPaymentReceipt = async (receipt: PaymentReceipt) => {
        setDownloadingPaymentReceiptId(receipt.id);
        try {
            await downloadProtectedFile(`/receipts/${encodeURIComponent(receipt.id)}/pdf`);
            toast.success(t('finance.receipt_downloaded'));
        } catch (error) {
            toast.error(getErrorMessage(error) || t('finance.receipt_download_failed'));
        } finally {
            setDownloadingPaymentReceiptId(null);
        }
    };

    const resendPaymentReceiptEmail = async (receipt: PaymentReceipt) => {
        setResendingPaymentReceiptId(receipt.id);
        try {
            await api.post(`/api/admin/finance/receipts/${encodeURIComponent(receipt.id)}/resend-email`);
            toast.success(t('finance.receipt_email_resent'));
            await refetchPaymentReceipts();
        } catch (error) {
            toast.error(getErrorMessage(error) || t('finance.receipt_email_resend_failed'));
        } finally {
            setResendingPaymentReceiptId(null);
        }
    };

    useEffect(() => {
        if (activeTab !== 'enrollments' && activeTab !== 'reservations') return;
        const refreshVisible = () => {
            if (document.visibilityState === 'visible') void refetch({ silent: true });
        };
        const timer = window.setInterval(refreshVisible, 30_000);
        window.addEventListener('focus', refreshVisible);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener('focus', refreshVisible);
        };
    }, [activeTab, refetch]);

    const counts = {
        ALL: (enrollments || []).length,
        PENDING: (enrollments || []).filter(e => e.status === 'PENDING').length,
        APPROVED: (enrollments || []).filter(e => e.status === 'APPROVED').length,
        REJECTED: (enrollments || []).filter(e => e.status === 'REJECTED').length,
        RESERVED: (enrollments || []).filter(e => e.status === 'RESERVED').length,
    };

    const filtered = (enrollments || []).filter(e => statusFilter === 'ALL' || e.status === statusFilter);
    const reservations = (enrollments || []).filter(e => e.status === 'RESERVED');

    const handleVerify = async (id: string, status: 'APPROVED' | 'REJECTED') => {
        if (status === 'REJECTED' && !reason.trim()) {
            toast.error(t('finance.provided_reason'));
            return;
        }
        if (!reviewPassword.trim()) {
            toast.error(t('finance.password_required'));
            return;
        }
        setProcessing(true);
        try {
            await api.patch(`/enrollments/${id}/review`, {
                status,
                notes: status === 'REJECTED' ? reason : undefined,
                currentPassword: reviewPassword,
            });
            toast.success(status === 'APPROVED' ? t('finance.approved_msg') : t('finance.rejected_msg'));
            setSelected(null);
            setIsRejecting(false);
            setReason('');
            setReviewPassword('');
            refetch();
        } catch (err) {
            toast.error(getErrorMessage(err) || (status === 'APPROVED' ? t('finance.approve_fail') : t('finance.reject_fail')));
        }
        setProcessing(false);
    };

    const openReceipt = async (e: Enrollment, reject = false) => {
        setSelected(e);
        setIsRejecting(reject);
        setReason('');
        setReviewPassword('');
        setReceiptUrl(null);
        setReceiptError(null);
        if (e.receiptFileUrl) {
            setReceiptLoading(true);
            try {
                const { url } = await fetchProtectedFile(`/enrollments/${e.id}/receipt`);
                setReceiptUrl(url);
            } catch (err) {
                setReceiptError(getErrorMessage(err) || t('finance.receipt_load_failed'));
            } finally {
                setReceiptLoading(false);
            }
        }
    };

    const closeModal = () => {
        setSelected(null);
        setIsRejecting(false);
        setReason('');
        setReviewPassword('');
        if (receiptUrl) URL.revokeObjectURL(receiptUrl);
        setReceiptUrl(null);
        setReceiptError(null);
    };

    const openPaymentReview = async (payment: Payment, status: 'APPROVED' | 'REJECTED' | null) => {
        setSelectedPayment(payment);
        setPaymentReviewStatus(status);
        setPaymentReviewReason('');
        setPaymentReviewPassword('');
        setPaymentReceiptUrl(null);
        setPaymentReceiptName('');
        setPaymentReceiptError(null);
        if (payment.hasReceipt) {
            setPaymentReceiptLoading(true);
            try {
                const { url, name } = await fetchProtectedFile(`/payments/${encodeURIComponent(payment.id)}/receipt`);
                setPaymentReceiptUrl(url);
                setPaymentReceiptName(name);
            } catch (err) {
                setPaymentReceiptError(getErrorMessage(err) || t('finance.receipt_load_failed'));
            } finally {
                setPaymentReceiptLoading(false);
            }
        }
    };

    const closePaymentReview = () => {
        if (paymentReceiptUrl?.startsWith('blob:')) URL.revokeObjectURL(paymentReceiptUrl);
        setSelectedPayment(null);
        setPaymentReviewStatus(null);
        setPaymentReviewReason('');
        setPaymentReviewPassword('');
        setPaymentReceiptUrl(null);
        setPaymentReceiptName('');
        setPaymentReceiptError(null);
    };

    const submitPaymentReview = async () => {
        if (!selectedPayment?.enrollmentId || !paymentReviewStatus) return;
        if (!paymentReviewPassword.trim()) {
            toast.error(t('finance.password_required'));
            return;
        }
        if (paymentReviewStatus === 'REJECTED' && !paymentReviewReason.trim()) {
            toast.error(t('finance.provided_reason'));
            return;
        }
        setProcessing(true);
        try {
            await api.patch(`/enrollments/${encodeURIComponent(selectedPayment.enrollmentId)}/review`, {
                status: paymentReviewStatus,
                notes: paymentReviewStatus === 'REJECTED' ? paymentReviewReason.trim() : undefined,
                currentPassword: paymentReviewPassword,
                paymentId: selectedPayment.id,
            });
            toast.success(paymentReviewStatus === 'APPROVED' ? t('finance.approved_msg') : t('finance.rejected_msg'));
            closePaymentReview();
            await Promise.all([refetchPayments(), refetch()]);
        } catch (err) {
            toast.error(getErrorMessage(err) || (paymentReviewStatus === 'APPROVED' ? t('finance.approve_fail') : t('finance.reject_fail')));
        } finally {
            setProcessing(false);
        }
    };

    const openRefund = async (r: RefundRequest, reject = false) => {
        if (refundReceiptUrl?.startsWith('blob:')) URL.revokeObjectURL(refundReceiptUrl);
        if (refundProofUrl?.startsWith('blob:')) URL.revokeObjectURL(refundProofUrl);
        setSelectedRefund(r);
        setRefundRejecting(reject);
        setRefundReason('');
        setRefundPayoutReference('');
        setRefundReceiptUrl(null);
        setRefundReceiptError(null);
        setRefundProofUrl(null);
        setRefundProofFile(null);
        setRefundProofError(null);
        const enrollmentId = r.payment?.enrollmentId;
        if (enrollmentId && r.payment?.receiptFileUrl) {
            setRefundReceiptLoading(true);
            try {
                const { url } = await fetchProtectedFile(`/enrollments/${enrollmentId}/receipt`);
                setRefundReceiptUrl(url);
            } catch (err) {
                setRefundReceiptError(getErrorMessage(err) || t('finance.receipt_load_failed'));
            } finally {
                setRefundReceiptLoading(false);
            }
        }
        if (r.payoutProofFileUrl) {
            setRefundProofLoading(true);
            try {
                const { url } = await fetchProtectedFile(`/refunds/${encodeURIComponent(r.id)}/payout-proof`);
                setRefundProofUrl(url);
            } catch (err) {
                setRefundProofError(getErrorMessage(err) || t('refunds.proof_load_failed'));
            } finally {
                setRefundProofLoading(false);
            }
        }
    };

    const closeRefund = () => {
        if (refundReceiptUrl && refundReceiptUrl.startsWith('blob:')) URL.revokeObjectURL(refundReceiptUrl);
        if (refundProofUrl && refundProofUrl.startsWith('blob:')) URL.revokeObjectURL(refundProofUrl);
        setSelectedRefund(null);
        setRefundRejecting(false);
        setRefundReason('');
        setRefundPayoutReference('');
        setRefundReceiptUrl(null);
        setRefundReceiptError(null);
        setRefundProofUrl(null);
        setRefundProofFile(null);
        setRefundProofError(null);
    };

    const reviewRefund = async (status: 'APPROVED' | 'REJECTED') => {
        if (!selectedRefund) return;
        if (status === 'REJECTED' && !refundReason.trim()) {
            toast.error(t('finance.provided_reason'));
            return;
        }
        setRefundProcessing(true);
        try {
            await api.patch(`/refunds/${selectedRefund.id}`, {
                status,
                reviewerNote: status === 'REJECTED' ? refundReason.trim() : undefined,
            });
            toast.success(status === 'APPROVED' ? t('refunds.processing_msg') : t('refunds.rejected_msg'));
            closeRefund();
            refetchRefunds();
        } catch (err) {
            toast.error(getErrorMessage(err) || t('refunds.review_failed'));
        } finally {
            setRefundProcessing(false);
        }
    };

    const completeRefund = async () => {
        if (!selectedRefund) return;
        setRefundProcessing(true);
        try {
            if (refundProofFile) {
                const formData = new FormData();
                if (refundPayoutReference.trim()) formData.append('payoutReference', refundPayoutReference.trim());
                formData.append('payoutProof', refundProofFile);
                await api.post(`/refunds/${selectedRefund.id}/complete`, formData, {
                    headers: { 'Content-Type': 'multipart/form-data' },
                });
            } else {
                await api.post(`/refunds/${selectedRefund.id}/complete`, {
                    payoutReference: refundPayoutReference.trim() || undefined,
                });
            }
            toast.success(t('refunds.completed_msg'));
            closeRefund();
            refetchRefunds();
        } catch (err) {
            toast.error(getErrorMessage(err) || t('refunds.review_failed'));
        } finally {
            setRefundProcessing(false);
        }
    };

    const statBtn = (s: Filter) => (        <button
            key={s}
            onClick={() => setStatusFilter(s)}
            className={`rounded-xl p-3 text-start transition-all duration-200 ${statusFilter === s
                ? 'bg-gradient-to-br from-brand-navy to-brand-navy-dark text-white shadow-lg shadow-black/25 scale-[1.02] border border-white/10'
                : 'bg-white dark:bg-brand-navy-dark border border-gray-200 dark:border-white/5 hover:shadow-md'
                }`}
        >
            <div className="admin-stat-value">{counts[s]}</div>
            <div className={`text-[11px] font-black mt-1 ${statusFilter === s ? 'text-brand-gold-light' : 'text-gray-500 dark:text-gray-400'}`}>
                {s === 'ALL' ? t('admin.filter_all') : s === 'PENDING' ? t('finance.recent_records') : t('statuses.' + s.toLowerCase())}
            </div>
        </button>
    );

    const couponSummary = (payment: CouponPayment | null | undefined, currency: string, originalPrice?: number | string) => {
        if (!payment || (!payment.coupon && !payment.couponCode)) return null;
        const coupon = payment.coupon;
        const code = payment.couponCode || coupon?.name;
        const amount = Number(payment.amount);
        const original = Number(originalPrice);
        const saved = payment.redemption?.amountOff != null
            ? Number(payment.redemption.amountOff)
            : Number.isFinite(original) && Number.isFinite(amount)
                ? Math.max(0, Math.round((original - amount) * 100) / 100)
                : null;
        const statusLabel = payment.status === 'PAID' || payment.status === 'REFUNDED'
            ? t('finance.coupon_redeemed')
            : payment.status === 'REJECTED' || payment.status === 'FAILED' || payment.status === 'CANCELLED'
                ? t('finance.coupon_not_redeemed')
                : t('finance.coupon_pending');
        const statusClass = payment.status === 'PAID' || payment.status === 'REFUNDED'
            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            : payment.status === 'REJECTED' || payment.status === 'FAILED' || payment.status === 'CANCELLED'
                ? 'bg-gray-500/10 text-gray-600 dark:text-gray-300'
                : 'bg-amber-500/10 text-amber-700 dark:text-amber-300';

        return (
            <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 dark:border-emerald-400/15 dark:bg-emerald-400/5">
                <div className="flex flex-wrap items-center gap-2">
                    <Tag size={14} className="shrink-0 text-emerald-700 dark:text-emerald-300" />
                    <span className="font-black text-emerald-950 dark:text-emerald-100">{coupon?.name || t('finance.coupon_label')}</span>
                    <span className="rounded-md border border-emerald-300/70 bg-white/70 px-1.5 py-0.5 font-mono text-[11px] font-black text-emerald-900 dark:border-emerald-300/20 dark:bg-white/5 dark:text-emerald-100" dir="ltr">
                        {code}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${statusClass}`}>{statusLabel}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-emerald-900/80 dark:text-emerald-100/75">
                    {coupon && (
                        <span>
                            {t('finance.coupon_discount')}: {coupon.type === 'PERCENT'
                                ? `${Number(coupon.value)}%`
                                : formatPrice(Number(coupon.value), { currency, locale })}
                        </span>
                    )}
                    {saved != null && (
                        <span className="font-black text-emerald-800 dark:text-emerald-200">
                            {t('finance.coupon_saved')}: {formatPrice(saved, { currency, locale })}
                        </span>
                    )}
                    {coupon?.sourceName && <span>{t('finance.coupon_owner')}: {coupon.sourceName}</span>}
                    {coupon?.channel && <span>{t('finance.coupon_channel')}: {coupon.channel}</span>}
                </div>
            </div>
        );
    };

    return (
        <div className="space-y-6 animate-fade-in">
            <PageHeader
                title={t('admin.finance_heading')}
                subtitle={t('admin.finance_subtitle')}
                actions={
                    <div className="flex flex-wrap gap-2">
                        <BtnPrimary icon={Wallet} href="/dashboard/admin/finance/accounting">{locale === 'ar' ? 'الحسابات والربحية' : 'Accounting'}</BtnPrimary>
                        <BtnPrimary icon={Tag} href="/dashboard/admin/finance/coupons">{t('finance.coupons.title')}</BtnPrimary>
                        <BtnSoft icon={RefreshCw} onClick={refetch}>{t('admin.refresh')}</BtnSoft>
                    </div>
                }
            />

            {/* Tabs */}
            <div className="flex gap-2 p-1.5 bg-white dark:bg-brand-navy-dark border border-gray-200 dark:border-white/5 rounded-2xl w-full max-w-full overflow-x-auto animate-fade-in-up">
                <button
                    onClick={() => setActiveTab('enrollments')}
                    className={`inline-flex shrink-0 whitespace-nowrap items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-black transition-all duration-200 ${activeTab === 'enrollments'
                        ? 'bg-gradient-to-br from-brand-navy to-brand-navy-dark text-white shadow-lg shadow-black/25 border border-white/10'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'
                        }`}
                >
                    <ShieldCheck size={16} /> {t('finance.tab_enrollments')}
                </button>
                <button
                    onClick={() => setActiveTab('payments')}
                    className={`inline-flex shrink-0 whitespace-nowrap items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-black transition-all duration-200 ${activeTab === 'payments'
                        ? 'bg-gradient-to-br from-brand-navy to-brand-navy-dark text-white shadow-lg shadow-black/25 border border-white/10'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'
                        }`}
                >
                    <Wallet size={16} /> {t('finance.tab_payments')}
                </button>
                <button
                    onClick={() => setActiveTab('receipts')}
                    className={`inline-flex shrink-0 whitespace-nowrap items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-black transition-all duration-200 ${activeTab === 'receipts'
                        ? 'bg-gradient-to-br from-brand-navy to-brand-navy-dark text-white shadow-lg shadow-black/25 border border-white/10'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'
                        }`}
                >
                    <FileText size={16} /> {t('finance.tab_receipts')}
                </button>
                <button
                    onClick={() => setActiveTab('reservations')}
                    className={`inline-flex shrink-0 whitespace-nowrap items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-black transition-all duration-200 ${activeTab === 'reservations'
                        ? 'bg-gradient-to-br from-brand-navy to-brand-navy-dark text-white shadow-lg shadow-black/25 border border-white/10'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'
                        }`}
                >
                    <CalendarDays size={16} /> {t('finance.tab_reservations')}
                    <span className={`min-w-5 h-5 px-1.5 rounded-full text-[10px] font-black inline-flex items-center justify-center ${activeTab === 'reservations' ? 'bg-brand-gold text-brand-navy-dark' : 'bg-gray-100 dark:bg-white/10 text-gray-600 dark:text-gray-300'}`}>
                        {counts.RESERVED.toLocaleString(locale)}
                    </span>
                </button>
                <button
                    onClick={() => setActiveTab('refunds')}
                    className={`inline-flex shrink-0 whitespace-nowrap items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-black transition-all duration-200 ${activeTab === 'refunds'
                        ? 'bg-gradient-to-br from-brand-navy to-brand-navy-dark text-white shadow-lg shadow-black/25 border border-white/10'
                        : 'text-gray-500 dark:text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'
                        }`}
                >
                    <RotateCcw size={16} /> {t('finance.tab_refunds')}
                </button>
            </div>

            {activeTab === 'reservations' && (
                <section className="space-y-4 animate-fade-in">
                    <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-400/15 dark:bg-sky-400/5">
                        <div>
                            <h2 className="font-black text-brand-navy dark:text-white">{t('finance.reservations_title')}</h2>
                            <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{t('finance.reservations_description')}</p>
                        </div>
                        <span className="rounded-full bg-sky-100 px-3 py-1 text-sm font-black text-sky-800 dark:bg-sky-400/10 dark:text-sky-200">
                            {counts.RESERVED.toLocaleString(locale)}
                        </span>
                    </div>

                    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-600 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400">{error}</div>}

                    {loading ? (
                        <div className="flex h-40 items-center justify-center font-bold text-gray-500 dark:text-gray-400">{t('finance.loading')}</div>
                    ) : reservations.length === 0 ? (
                        <EmptyState icon={CalendarDays} title={t('finance.no_reservations')} />
                    ) : (
                        <div className="admin-table-wrap animate-fade-in-up">
                            <table className="admin-table text-left">
                                <thead>
                                    <tr>
                                        <th>{t('finance.col_student')}</th>
                                        <th>{t('finance.col_course')}</th>
                                        <th>{t('finance.col_reservation_date')}</th>
                                        <th>{t('admin.col_status')}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-200 dark:divide-white/5">
                                    {reservations.map(enrollment => (
                                        <tr key={enrollment.id} className="animate-fade-in hover:bg-gray-100 dark:hover:bg-white/5">
                                            <td className="p-4">
                                                <div className="font-bold text-brand-navy dark:text-gray-200">{enrollment.student?.email || t('finance.unknown_student')}</div>
                                                <div className="mt-1 font-mono text-[10px] text-gray-500 dark:text-gray-400">{enrollment.id}</div>
                                            </td>
                                            <td className="p-4">
                                                <div className="font-bold text-brand-navy dark:text-white">{pick(enrollment.course, 'title')}</div>
                                                {pick(enrollment.opening, 'name') && <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{pick(enrollment.opening, 'name')}</div>}
                                            </td>
                                            <td className="p-4 text-sm text-gray-600 dark:text-gray-300">{new Date(enrollment.createdAt).toLocaleString(locale)}</td>
                                            <td className="p-4">
                                                <Badge tone={statusTone.RESERVED} dot>{t('statuses.reserved')}</Badge>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>
            )}

            {activeTab === 'enrollments' && (<>
                {/* Stats */}
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3 animate-fade-in-up">
                {(['ALL', 'PENDING', 'APPROVED', 'REJECTED', 'RESERVED'] as const).map(s => statBtn(s))}
            </div>
            <p className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                <RefreshCw size={13} /> {t('finance.auto_refresh')}
            </p>

            {error && <div className="p-4 bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-500/20 rounded-xl">{error}</div>}

            {loading ? (
                <div className="h-40 flex items-center justify-center font-bold text-gray-500 dark:text-gray-400">{t('finance.loading')}</div>
            ) : (
                <div className="admin-table-wrap animate-fade-in-up">
                    <table className="admin-table text-left">
                        <thead>
                            <tr>
                                <th>{t('finance.col_student')}</th>
                                <th>{t('finance.col_course')}</th>
                                <th>{t('admin.col_status')}</th>
                                <th className="text-center">{t('finance.col_receipt')}</th>
                                <th>{t('finance.review_action')}</th>
                                <th className="text-right">{t('finance.col_actions')}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200 dark:divide-white/5">
                            {filtered.map(e => {
                                const payment = e.payments?.[0];
                                return (
                                <tr key={e.id} className="animate-fade-in hover:bg-gray-100 dark:hover:bg-white/5">
                                    <td className="p-4">
                                        <div className="font-bold text-brand-navy dark:text-gray-200">{e.student?.email || t('finance.unknown_student')}</div>
                                        <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">{new Date(e.createdAt).toLocaleDateString()}</div>
                                    </td>
                                    <td className="p-4">
                                        <div className="font-bold text-brand-navy dark:text-white">{pick(e.course, 'title')}</div>
                                        <div className="text-sm font-black text-brand-gold-dark dark:text-brand-gold-light">
                                            {e.opening?.price != null
                                                ? formatPrice(e.opening.price, { currency: e.opening.currency || 'YER', locale })
                                                : '—'}
                                        </div>
                                        {pick(e.opening, 'name') && <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{pick(e.opening, 'name')}</div>}
                                        {couponSummary(payment, e.opening?.currency || 'YER', e.opening?.price)}
                                    </td>
                                    <td className="p-4">
                                        <Badge tone={statusTone[e.status] || 'gray'} dot>{t('statuses.' + (e.status || '').toLowerCase())}</Badge>
                                    </td>
                                    <td className="p-4 text-center">
                                        <button onClick={() => openReceipt(e)} className="inline-flex items-center gap-2 px-3.5 py-2 bg-gray-100 dark:bg-white/5 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-white/10 hover:text-brand-navy dark:hover:text-white rounded-xl text-sm font-bold transition-all duration-200">
                                            <FileImage size={16} /> {t('finance.view_receipt')}
                                        </button>
                                    </td>
                                    <td className="p-4">
                                        {e.reviewedAt ? (
                                            <div className="space-y-1.5 text-xs">
                                                <div className={`font-bold ${e.status === 'APPROVED' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                                                    {e.status === 'APPROVED' ? t('finance.action_approved') : t('finance.action_rejected')}
                                                </div>
                                                <div className="flex items-center gap-1.5 text-gray-500 dark:text-gray-400">
                                                    <UserRound size={13} />
                                                    <span>{e.reviewedBy ? `${e.reviewedBy.email} · ${t('roles.' + e.reviewedBy.role.toLowerCase())}` : t('finance.reviewer_unavailable')}</span>
                                                </div>
                                                <div className="text-gray-500 dark:text-gray-400">{new Date(e.reviewedAt).toLocaleString(locale)}</div>
                                                {e.financeOfficerNotes && <div className="max-w-xs whitespace-normal text-gray-600 dark:text-gray-300">{e.financeOfficerNotes}</div>}
                                            </div>
                                        ) : (
                                            <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">{t('finance.new_review')}</span>
                                        )}
                                    </td>
                                    <td className="p-4 text-right whitespace-nowrap">
                                        {e.status === 'PENDING' ? (
                                            <>
                                                <button onClick={() => openReceipt(e)} disabled={processing} className="inline-flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-500/10 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 ring-1 ring-emerald-200 dark:ring-emerald-500/20 px-3.5 py-2 rounded-lg text-sm font-bold transition disabled:opacity-40">
                                                    <Check size={16} /> {t('finance.approve')}
                                                </button>
                                                <button onClick={() => openReceipt(e, true)} disabled={processing} className="inline-flex items-center gap-1.5 bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 text-red-600 dark:text-red-400 ring-1 ring-red-200 dark:ring-red-500/20 px-3.5 py-2 rounded-lg text-sm font-bold transition disabled:opacity-40 ms-2">
                                                    <X size={16} /> {t('finance.reject')}
                                                </button>
                                            </>
                                        ) : (
                                            <span className="text-xs text-gray-500 dark:text-gray-400">{t('admin.no_action')}</span>
                                        )}
                                    </td>
                                </tr>
                                );
                            })}
                            {filtered.length === 0 && (
                                <EmptyState icon={ShieldCheck} title={t('finance.all_caught_up')} color="green" />
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Receipt modal */}
            {selected && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in">
                    <div className="bg-brand-navy border border-white/10 rounded-3xl w-full max-w-3xl flex flex-col max-h-[90vh] overflow-hidden shadow-2xl animate-scale-in">
                        <div className="p-6 border-b border-white/10 flex justify-between items-center gap-4 bg-gradient-to-r from-brand-navy to-brand-navy-dark">
                            <div className="min-w-0">
                                <h3 className="text-xl font-black text-white">{isRejecting ? t('finance.reject_title') : t('finance.verification_title')}</h3>
                                <p className="text-sm text-gray-400 mt-1 min-w-0">
                                    {t('finance.student_label')} <span className="font-bold text-white break-all">{selected.student?.email}</span> | {t('finance.course_label')} <span className="font-bold text-white break-all">{pick(selected.course, 'title')}</span>
                                </p>
                                {couponSummary(selected.payments?.[0], selected.opening?.currency || 'YER', selected.opening?.price)}
                            </div>
                            <button onClick={closeModal} className="admin-action-btn bg-white/5 text-gray-400 hover:text-white hover:bg-white/10 transition"><X size={22} /></button>
                        </div>

                        <div className="p-6 overflow-y-auto flex-1 bg-brand-navy-dark flex flex-col items-center justify-center relative">
                            {receiptLoading ? (
                                <div className="text-center space-y-4">
                                    <div className="admin-tile w-20 h-20 bg-white/10 text-gray-400 mx-auto animate-pulse">
                                        <FileImage size={36} />
                                    </div>
                                    <p className="text-gray-500 font-semibold">{t('finance.receipt_loading')}</p>
                                </div>
                            ) : receiptUrl ? (
                                <>
                                    {selected.receiptFileUrl?.toLowerCase().endsWith('.pdf') ? (
                                        <iframe src={receiptUrl} className="w-full h-[500px] rounded-xl shadow-md border border-white/10" title="PDF Receipt" />
                                    ) : (
                                        <Image src={receiptUrl} alt="Receipt" width={800} height={600} unoptimized className="max-w-full rounded-xl shadow-md border border-white/10" />
                                    )}
                                    <button
                                        onClick={() => downloadProtectedFile(`/enrollments/${selected.id}/receipt`)}
                                        className="absolute top-8 left-8 bg-brand-navy-dark border border-white/10 p-2.5 rounded-xl shadow-md hover:shadow-lg hover:-translate-y-0.5 transition text-gray-300 hover:text-white"
                                        title={t('finance.download_receipt')}
                                    >
                                        <Save size={20} />
                                    </button>
                                </>
                            ) : (
                                <div className="text-center space-y-4">
                                    <div className="admin-tile w-20 h-20 bg-white/10 text-gray-400 mx-auto">
                                        <FileImage size={36} />
                                    </div>
                                    <p className="text-gray-500 font-semibold">
                                        {receiptError ? t('finance.receipt_load_failed') : t('finance.no_receipt')}
                                    </p>
                                </div>
                            )}
                            {receiptUrl && (
                                <a href={receiptUrl} target="_blank" rel="noreferrer" className="absolute top-8 right-8 bg-brand-navy-dark border border-white/10 p-2.5 rounded-xl shadow-md hover:shadow-lg hover:-translate-y-0.5 transition text-gray-300 hover:text-white">
                                    <ExternalLink size={20} />
                                </a>
                            )}
                        </div>

                        {isRejecting ? (
                            <div className="p-6 border-t border-white/10 bg-brand-navy">
                                <label className="block text-sm font-bold text-gray-300 mb-2">{t('finance.reason_label')}</label>
                                <textarea className="w-full border border-white/10 rounded-xl p-4 bg-brand-navy-dark text-white placeholder:text-gray-500 focus:ring-2 focus:ring-red-400 outline-none transition" rows={3} placeholder={t('finance.reason_placeholder')} value={reason} onChange={e => setReason(e.target.value)} />
                                <label className="mt-4 block text-sm font-bold text-gray-300">{t('finance.password_label')}</label>
                                <input type="password" autoComplete="current-password" className="mt-2 w-full border border-white/10 rounded-xl p-3 bg-brand-navy-dark text-white focus:ring-2 focus:ring-brand-gold outline-none transition" value={reviewPassword} onChange={e => setReviewPassword(e.target.value)} />
                                <div className="flex gap-4 mt-4">
                                    <button onClick={() => handleVerify(selected.id, 'REJECTED')} disabled={processing} className="flex-1 bg-gradient-to-r from-red-600 to-red-500 hover:from-red-700 hover:to-red-600 text-white font-bold py-3.5 rounded-xl disabled:opacity-50 transition shadow-md shadow-red-500/20">
                                        {processing ? t('common.processing') : t('finance.confirm_rejection')}
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div className="p-6 border-t border-white/10 bg-brand-navy">
                                <label className="block text-sm font-bold text-gray-300">{t('finance.password_label')}</label>
                                <input type="password" autoComplete="current-password" className="mt-2 w-full border border-white/10 rounded-xl p-3 bg-brand-navy-dark text-white focus:ring-2 focus:ring-brand-gold outline-none transition" value={reviewPassword} onChange={e => setReviewPassword(e.target.value)} />
                                <div className="mt-4 flex gap-4">
                                    <button onClick={() => handleVerify(selected.id, 'APPROVED')} disabled={processing} className="flex-1 bg-gradient-to-r from-brand-gold to-brand-gold-dark hover:opacity-90 text-black font-black py-4 rounded-xl shadow-md shadow-brand-gold/25 disabled:opacity-50 transition flex items-center justify-center gap-2">
                                        <Check size={20} /> {t('finance.approve_activate')}
                                    </button>
                                    <button onClick={() => setIsRejecting(true)} disabled={processing} className="flex-1 bg-white/5 hover:bg-white/10 text-gray-300 font-bold py-4 rounded-xl disabled:opacity-50 transition flex items-center justify-center gap-2">
                                        <X size={20} /> {t('finance.mark_invalid')}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}</>)}

            {selectedPayment && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
                    <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-brand-navy shadow-2xl">
                        <div className="flex items-start justify-between gap-4 border-b border-white/10 p-6">
                            <div>
                                <h3 className="text-xl font-black text-white">
                                    {paymentReviewStatus ? paymentReviewStatus === 'APPROVED' ? t('finance.approve_enrollment_title') : t('finance.reject_enrollment_title') : t('finance.view_receipt')}
                                </h3>
                                <p className="mt-2 text-sm text-gray-300">
                                    <span className="font-bold text-white">{selectedPayment.student?.fullName || t('finance.unknown_student')}</span>
                                    <span className="mx-2">·</span>
                                    <span dir="ltr">{selectedPayment.student?.email}</span>
                                </p>
                                <p className="mt-1 text-sm text-gray-400">{pick(selectedPayment.enrollment?.course, 'title') || '—'}</p>
                            </div>
                            <button onClick={closePaymentReview} className="rounded-xl p-2 text-gray-400 transition hover:bg-white/10 hover:text-white" aria-label={t('common.close')}>
                                <X size={20} />
                            </button>
                        </div>
                        <div className="flex-1 overflow-y-auto bg-brand-navy-dark p-6">
                            <div className="mb-4 flex flex-wrap gap-3 text-sm text-gray-300">
                                <span><strong>{t('finance.col_amount')}:</strong> {formatPrice(selectedPayment.amount, { currency: selectedPayment.currency, locale })}</span>
                                <span><strong>{t('admin.col_status')}:</strong> {t('statuses.' + selectedPayment.status.toLowerCase())}</span>
                            </div>
                            {couponSummary(selectedPayment, selectedPayment.currency, selectedPayment.opening?.price)}
                            {paymentReceiptLoading ? (
                                <div className="flex h-64 items-center justify-center text-gray-400">{t('finance.receipt_loading')}</div>
                            ) : paymentReceiptUrl ? (
                                paymentReceiptName.toLowerCase().endsWith('.pdf') ? (
                                    <iframe src={paymentReceiptUrl} className="h-[55vh] w-full rounded-xl border border-white/10 bg-white" title="Payment receipt" />
                                ) : (
                                    <Image src={paymentReceiptUrl} alt="Payment receipt" width={1000} height={750} unoptimized className="mx-auto max-h-[55vh] w-auto rounded-xl border border-white/10 object-contain" />
                                )
                            ) : (
                                <p className="py-16 text-center text-gray-400">{paymentReceiptError || t('finance.no_receipt')}</p>
                            )}
                        </div>
                        {paymentReviewStatus && (
                            <div className="space-y-4 border-t border-white/10 p-6">
                                {paymentReviewStatus === 'REJECTED' && (
                                    <>
                                        {selectedPayment.status === 'PAID' && (
                                            <p className="rounded-xl border border-amber-400/20 bg-amber-400/10 p-3 text-sm text-amber-200">{t('finance.no_refund_notice')}</p>
                                        )}
                                        <label className="block text-sm font-bold text-gray-300">{t('finance.reason_label')}</label>
                                        <textarea rows={3} value={paymentReviewReason} onChange={event => setPaymentReviewReason(event.target.value)} className="w-full rounded-xl border border-white/10 bg-brand-navy-dark p-3 text-white outline-none focus:ring-2 focus:ring-red-400" />
                                    </>
                                )}
                                <label className="block text-sm font-bold text-gray-300">{t('finance.password_label')}</label>
                                <input type="password" autoComplete="current-password" value={paymentReviewPassword} onChange={event => setPaymentReviewPassword(event.target.value)} className="w-full rounded-xl border border-white/10 bg-brand-navy-dark p-3 text-white outline-none focus:ring-2 focus:ring-brand-gold" />
                                <button onClick={submitPaymentReview} disabled={processing || paymentReceiptLoading} className={`w-full rounded-xl py-3.5 font-black transition disabled:opacity-50 ${paymentReviewStatus === 'REJECTED' ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-brand-gold text-black hover:opacity-90'}`}>
                                    {processing ? t('common.processing') : paymentReviewStatus === 'APPROVED' ? t('finance.approve_activate') : t('finance.confirm_rejection')}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {activeTab === 'payments' && (
                <>
                    {paymentsError && <div className="p-4 bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-500/20 rounded-xl">{paymentsError}</div>}

                    {paymentsLoading ? (
                        <div className="h-40 flex items-center justify-center font-bold text-gray-500 dark:text-gray-400">{t('payments.loading')}</div>
                    ) : (
                        <div className="admin-table-wrap animate-fade-in-up">
                            <table className="admin-table text-left">
                                <thead>
                                    <tr>
                                        <th>{t('finance.col_student')}</th>
                                        <th>{t('finance.col_course')}</th>
                                        <th>{t('finance.col_amount')}</th>
                                        <th>{t('admin.col_status')}</th>
                                        <th>{t('finance.col_method')}</th>
                                        <th>{t('finance.col_date')}</th>
                                        <th>{t('finance.review_action')}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-200 dark:divide-white/5">
                                    {(payments || []).map(p => (
                                        <tr key={p.id} className="animate-fade-in hover:bg-gray-100 dark:hover:bg-white/5">
                                            <td className="p-4">
                                                <div className="font-bold text-brand-navy dark:text-gray-200">{p.student?.fullName || t('finance.unknown_student')}</div>
                                                <div className="mt-1 text-xs text-gray-500 dark:text-gray-400" dir="ltr">{p.student?.email || t('finance.unknown_student')}</div>
                                            </td>
                                            <td className="p-4">
                                                <div className="font-bold text-brand-navy dark:text-white">{pick(p.enrollment?.course || p.opening?.course, 'title') || '—'}</div>
                                                {pick(p.opening, 'name') && <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">{pick(p.opening, 'name')}</div>}
                                                {couponSummary(p, p.currency, p.opening?.price)}
                                            </td>
                                            <td className="p-4 font-black text-brand-gold-dark dark:text-brand-gold-light">{formatPrice(p.amount, { currency: p.currency, locale })}</td>
                                            <td className="p-4">
                                                <Badge tone={statusTone[p.status] || 'gray'} dot>{t('statuses.' + (p.status || '').toLowerCase())}</Badge>
                                            </td>
                                            <td className="p-4">
                                                {p.method ? (
                                                    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600 dark:text-gray-300">
                                                        <CreditCard size={14} /> {p.method}
                                                    </span>
                                                ) : (
                                                    <span className="text-gray-600 dark:text-gray-300">—</span>
                                                )}
                                            </td>
                                            <td className="p-4 text-sm text-gray-500 dark:text-gray-400">{new Date(p.createdAt).toLocaleDateString()}</td>
                                            <td className="p-4">
                                                <div className="flex flex-wrap items-center justify-start gap-2">
                                                    {p.hasReceipt && (
                                                        <button onClick={() => openPaymentReview(p, null)} className="inline-flex items-center gap-1.5 rounded-lg bg-gray-100 px-3 py-2 text-sm font-bold text-gray-700 transition hover:bg-gray-200 dark:bg-white/5 dark:text-gray-200 dark:hover:bg-white/10">
                                                            <FileImage size={15} /> {t('finance.view_receipt')}
                                                        </button>
                                                    )}
                                                    {p.provider === 'MANUAL' && p.enrollmentId && p.status === 'PENDING' && p.enrollment?.status === 'PENDING' && (
                                                        <>
                                                            <button onClick={() => openPaymentReview(p, 'APPROVED')} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-700 transition hover:bg-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-400">
                                                                <Check size={15} /> {t('finance.approve')}
                                                            </button>
                                                            <button onClick={() => openPaymentReview(p, 'REJECTED')} className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-sm font-bold text-red-700 transition hover:bg-red-100 dark:bg-red-500/10 dark:text-red-400">
                                                                <X size={15} /> {t('finance.reject')}
                                                            </button>
                                                        </>
                                                    )}
                                                    {p.provider === 'MANUAL' && p.enrollmentId && p.status === 'PAID' && ['APPROVED', 'RESERVED'].includes(p.enrollment?.status || '') && (
                                                        <button onClick={() => openPaymentReview(p, 'REJECTED')} className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-sm font-bold text-red-700 transition hover:bg-red-100 dark:bg-red-500/10 dark:text-red-400">
                                                            <X size={15} /> {t('finance.reject')}
                                                        </button>
                                                    )}
                                                    {p.provider === 'MANUAL' && p.enrollmentId && p.status === 'REJECTED' && p.enrollment?.status === 'REJECTED' && (
                                                        <button onClick={() => openPaymentReview(p, 'APPROVED')} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-700 transition hover:bg-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-400">
                                                            <Check size={15} /> {t('finance.approve')}
                                                        </button>
                                                    )}
                                                </div>
                                                {p.enrollment?.reviewedAt ? (
                                                    <div className="space-y-1 text-xs">
                                                        <div className={`font-bold ${p.status === 'PAID' ? 'text-emerald-600 dark:text-emerald-400' : p.status === 'REJECTED' ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}>
                                                            {p.status === 'PAID' ? t('finance.action_approved') : p.status === 'REJECTED' ? t('finance.action_rejected') : t('statuses.' + p.status.toLowerCase())}
                                                        </div>
                                                        <div className="flex items-center gap-1.5 text-gray-500 dark:text-gray-400">
                                                            <UserRound size={13} />
                                                            <span>{p.enrollment.reviewedBy ? `${p.enrollment.reviewedBy.email} · ${t('roles.' + p.enrollment.reviewedBy.role.toLowerCase())}` : t('finance.reviewer_unavailable')}</span>
                                                        </div>
                                                        <div className="text-gray-500 dark:text-gray-400">{new Date(p.enrollment.reviewedAt).toLocaleString(locale)}</div>
                                                    </div>
                                                ) : <span className="text-xs text-gray-500 dark:text-gray-400">—</span>}
                                            </td>
                                        </tr>
                                    ))}
                                    {(payments || []).length === 0 && (
                                        <EmptyState icon={Wallet} title={t('payments.empty_history')} color="blue" />
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}
                </>
            )}

            {activeTab === 'receipts' && (
                <>
                    <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm leading-6 text-sky-950 dark:border-sky-400/15 dark:bg-sky-400/5 dark:text-sky-100">
                        {t('finance.receipts_description')}
                    </div>
                    {paymentReceiptsError && (
                        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-600 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400">
                            {paymentReceiptsError}
                        </div>
                    )}
                    {paymentReceiptsLoading ? (
                        <div className="flex h-40 items-center justify-center font-bold text-gray-500 dark:text-gray-400">{t('finance.loading')}</div>
                    ) : (paymentReceipts || []).length === 0 ? (
                        <EmptyState icon={FileText} title={t('finance.receipts_empty')} color="blue" />
                    ) : (
                        <div className="admin-table-wrap animate-fade-in-up">
                            <table className="admin-table text-left">
                                <thead>
                                    <tr>
                                        <th>{t('finance.receipt_number')}</th>
                                        <th>{t('finance.col_student')}</th>
                                        <th>{t('finance.col_course')}</th>
                                        <th>{t('finance.col_amount')}</th>
                                        <th>{t('finance.col_method')}</th>
                                        <th>{t('finance.receipt_paid_at')}</th>
                                        <th>{t('finance.receipt_delivered_at')}</th>
                                        <th>{t('finance.receipt_email_status')}</th>
                                        <th>{t('finance.col_actions')}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-200 dark:divide-white/5">
                                    {paymentReceipts!.map((receipt) => (
                                        <tr key={receipt.id} className="hover:bg-gray-100 dark:hover:bg-white/5">
                                            <td className="p-4 font-mono text-xs font-bold text-brand-navy dark:text-gray-200">{receipt.receiptNumber}</td>
                                            <td className="p-4 font-bold text-brand-navy dark:text-gray-200">{receipt.studentEmail || receipt.student?.email || '—'}</td>
                                            <td className="p-4 font-bold text-brand-navy dark:text-white">
                                                {locale === 'ar' ? receipt.courseTitleAr : receipt.courseTitleEn}
                                            </td>
                                            <td className="p-4 font-black text-brand-gold-dark dark:text-brand-gold-light">
                                                {formatPrice(receipt.amount, { currency: receipt.currency, locale })}
                                            </td>
                                            <td className="p-4 text-sm text-gray-600 dark:text-gray-300">
                                                {receipt.paymentMethod || receipt.paymentProvider}
                                            </td>
                                            <td className="p-4 text-sm text-gray-500 dark:text-gray-400">{new Date(receipt.paidAt).toLocaleString(locale)}</td>
                                            <td className="p-4 text-sm text-gray-500 dark:text-gray-400">{new Date(receipt.deliveredAt).toLocaleString(locale)}</td>
                                            <td className="p-4 text-sm">
                                                <span className={receipt.emailSentAt ? 'font-bold text-emerald-700 dark:text-emerald-300' : 'font-bold text-amber-700 dark:text-amber-300'}>
                                                    {receipt.emailSentAt ? t('finance.receipt_email_sent') : t('finance.receipt_email_pending')}
                                                </span>
                                                {receipt.emailLastError && (
                                                    <p className="mt-1 max-w-xs truncate text-xs text-red-600 dark:text-red-400" title={receipt.emailLastError}>
                                                        {receipt.emailLastError}
                                                    </p>
                                                )}
                                            </td>
                                            <td className="p-4">
                                                <div className="flex flex-wrap gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => void downloadPaymentReceipt(receipt)}
                                                        disabled={downloadingPaymentReceiptId === receipt.id}
                                                        className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold text-brand-navy hover:border-brand-gold disabled:opacity-50 dark:border-white/10 dark:text-white"
                                                    >
                                                        <Download size={14} />
                                                        {t('finance.download_receipt')}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => void resendPaymentReceiptEmail(receipt)}
                                                        disabled={resendingPaymentReceiptId === receipt.id}
                                                        className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold text-brand-navy hover:border-brand-gold disabled:opacity-50 dark:border-white/10 dark:text-white"
                                                    >
                                                        <Mail size={14} />
                                                        {t('finance.resend_receipt_email')}
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </>
            )}

            {activeTab === 'refunds' && (
                <>
                    {refundsError && <div className="p-4 bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-500/20 rounded-xl">{refundsError}</div>}

                    {refundsLoading ? (
                        <div className="h-40 flex items-center justify-center font-bold text-gray-500 dark:text-gray-400">{t('payments.loading')}</div>
                    ) : (
                        <div className="admin-table-wrap animate-fade-in-up">
                            <table className="admin-table text-left">
                                <thead>
                                    <tr>
                                        <th>{t('finance.col_student')}</th>
                                        <th>{t('finance.col_course')}</th>
                                        <th>{t('refunds.amount')}</th>
                                        <th>{t('refunds.method')}</th>
                                        <th>{t('admin.col_status')}</th>
                                        <th>{t('finance.col_date')}</th>
                                        <th className="text-right">{t('finance.col_actions')}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-200 dark:divide-white/5">
                                    {(refunds || []).map(r => (
                                        <tr key={r.id} className="animate-fade-in hover:bg-gray-100 dark:hover:bg-white/5">
                                            <td className="p-4">
                                                <div className="font-bold text-brand-navy dark:text-gray-200">{r.student?.email || t('finance.unknown_student')}</div>
                                                <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">{new Date(r.createdAt).toLocaleDateString()}</div>
                                            </td>
                                            <td className="p-4">
                                                <div className="font-bold text-brand-navy dark:text-white">{pick(r.course, 'title') || '—'}</div>
                                                {pick(r.opening, 'name') && <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{pick(r.opening, 'name')}</div>}
                                                {r.payment?.couponCode && (
                                                    <div className="text-xs font-bold text-brand-gold-dark dark:text-brand-gold-light mt-1">
                                                        {t('refunds.coupon_used')}: {r.payment.couponCode}
                                                        {r.payment.coupon?.name ? ` · ${r.payment.coupon.name}` : ''}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="p-4 font-black text-brand-gold-dark dark:text-brand-gold-light">{formatPrice(Number(r.amount), { currency: r.currency, locale })}</td>
                                            <td className="p-4">
                                                <div className="text-sm font-bold text-gray-700 dark:text-gray-200">{r.method === 'WALLET' ? t('refunds.method_wallet') : t('refunds.method_bank')}</div>
                                                <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                                                    {r.method === 'WALLET' ? t('refunds.wallet_name') : t('refunds.account_holder')}: {r.accountName}
                                                </div>
                                                <div className="text-xs text-gray-500 dark:text-gray-400 font-mono break-all" dir="ltr">
                                                    {r.method === 'WALLET' ? t('refunds.wallet_phone') : t('refunds.account_number')}: {r.accountNumber}
                                                </div>
                                            </td>
                                            <td className="p-4">
                                                <Badge tone={statusTone[r.status] || 'gray'} dot>{t('statuses.' + (r.status || '').toLowerCase())}</Badge>
                                            </td>
                                            <td className="p-4 text-sm text-gray-500 dark:text-gray-400">{new Date(r.createdAt).toLocaleDateString()}</td>
                                            <td className="p-4 text-right whitespace-nowrap">
                                                <button onClick={() => openRefund(r)} className="inline-flex items-center gap-1.5 bg-gray-100 dark:bg-white/5 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-white/10 px-3.5 py-2 rounded-lg text-sm font-bold transition">
                                                    <FileImage size={16} /> {t('refunds.review')}
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                    {(refunds || []).length === 0 && (
                                        <EmptyState icon={RotateCcw} title={t('refunds.empty')} color="blue" />
                                    )}
                                </tbody>
                            </table>
                        </div>
                    )}
                </>
            )}

            {activeTab === 'refunds' && selectedRefund && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in">
                    <div className="bg-brand-navy border border-white/10 rounded-3xl w-full max-w-3xl flex flex-col max-h-[90vh] overflow-hidden shadow-2xl animate-scale-in">
                        <div className="p-6 border-b border-white/10 flex justify-between items-center gap-4 bg-gradient-to-r from-brand-navy to-brand-navy-dark">
                            <div className="min-w-0">
                                <h3 className="text-xl font-black text-white">{refundRejecting ? t('refunds.reject_title') : t('refunds.review_title')}</h3>
                                <p className="text-sm text-gray-400 mt-1 min-w-0">
                                    {t('finance.student_label')} <span className="font-bold text-white break-all">{selectedRefund.student?.email}</span>
                                </p>
                            </div>
                            <button onClick={closeRefund} className="admin-action-btn bg-white/5 text-gray-400 hover:text-white hover:bg-white/10 transition"><X size={22} /></button>
                        </div>
                        <div className="p-6 overflow-y-auto flex-1 bg-brand-navy-dark space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm text-gray-300">
                                <span>{t('finance.col_course')}: <strong className="text-white">{pick(selectedRefund.course, 'title')}</strong></span>
                                <span>{t('refunds.amount')}: <strong className="text-brand-gold-light">{formatPrice(Number(selectedRefund.amount), { currency: selectedRefund.currency, locale })}</strong></span>
                                <span>{t('refunds.method')}: <strong className="text-white">{selectedRefund.method === 'WALLET' ? t('refunds.method_wallet') : t('refunds.method_bank')}</strong></span>
                                <span>{t('refunds.payment_provider')}: <strong className="text-white">{selectedRefund.payment?.provider === 'STRIPE' ? t('refunds.stripe_provider') : t('refunds.manual_provider')}</strong></span>
                                {selectedRefund.payment?.providerRef && (
                                    <span className="break-all">{t('refunds.provider_reference')}: <strong className="text-white font-mono">{selectedRefund.payment.providerRef}</strong></span>
                                )}
                                <span>{selectedRefund.method === 'WALLET' ? t('refunds.wallet_name') : t('refunds.account_holder')}: <strong className="text-white">{selectedRefund.accountName}</strong></span>
                                <span className="break-all">{selectedRefund.method === 'WALLET' ? t('refunds.wallet_phone') : t('refunds.account_number')}: <strong className="text-white font-mono" dir="ltr">{selectedRefund.accountNumber}</strong></span>
                            </div>
                            {selectedRefund.studentNote && (
                                <p className="text-sm text-gray-400"><strong className="text-gray-200">{t('refunds.note')}:</strong> {selectedRefund.studentNote}</p>
                            )}
                            {selectedRefund.payment?.couponCode && (
                                <p className="text-sm text-brand-gold-light">
                                    <strong>{t('refunds.coupon_used')}:</strong> {selectedRefund.payment.couponCode}
                                    {selectedRefund.payment.coupon && (
                                        <> · {selectedRefund.payment.coupon.name || (selectedRefund.payment.coupon.type === 'PERCENT'
                                            ? `${Number(selectedRefund.payment.coupon.value)}%`
                                            : formatPrice(Number(selectedRefund.payment.coupon.value), { locale }))}</>
                                    )}
                                </p>
                            )}
                            {selectedRefund.reviewerNote && (
                                <p className="text-sm text-gray-400"><strong className="text-gray-200">{t('refunds.reviewer_note')}:</strong> {selectedRefund.reviewerNote}</p>
                            )}
                            {selectedRefund.payoutReference && (
                                <p className="text-sm text-gray-400"><strong className="text-gray-200">{t('refunds.payout_reference')}:</strong> <span dir="ltr">{selectedRefund.payoutReference}</span></p>
                            )}
                            {selectedRefund.completedAt && (
                                <p className="text-sm text-gray-400"><strong className="text-gray-200">{t('refunds.completed_at')}:</strong> {new Date(selectedRefund.completedAt).toLocaleString(locale === 'ar' ? 'ar' : 'en')}</p>
                            )}
                            {selectedRefund.status === 'PROCESSING' && (
                                <div className="rounded-xl border border-blue-500/20 bg-blue-500/10 p-4 text-sm text-blue-100">
                                    {t('refunds.manual_transfer_notice')}
                                </div>
                            )}
                            <div>
                                <label className="block text-sm font-bold text-gray-300 uppercase tracking-wider mb-2">{t('refunds.registration_receipt')}</label>
                                {refundReceiptLoading ? (
                                    <div className="text-gray-500 font-semibold">{t('finance.receipt_loading')}</div>
                                ) : refundReceiptUrl ? (
                                    (selectedRefund.payment?.receiptFileUrl || '').toLowerCase().endsWith('.pdf') ? (
                                        <iframe src={refundReceiptUrl} className="w-full h-[420px] rounded-xl shadow-md border border-white/10" title="Refund Receipt" />
                                    ) : (
                                        <Image src={refundReceiptUrl} alt="Receipt" width={800} height={600} unoptimized className="max-w-full rounded-xl shadow-md border border-white/10" />
                                    )
                                ) : (
                                    <p className="text-sm text-gray-500">{refundReceiptError || t('finance.no_receipt')}</p>
                                )}
                            </div>
                            {selectedRefund.payoutProofFileUrl && (
                                <div>
                                    <label className="block text-sm font-bold text-gray-300 uppercase tracking-wider mb-2">{t('refunds.payout_proof')}</label>
                                    {refundProofLoading ? (
                                        <div className="text-gray-500 font-semibold">{t('refunds.proof_loading')}</div>
                                    ) : refundProofUrl ? (
                                        <Image
                                            src={refundProofUrl}
                                            alt={t('refunds.payout_proof')}
                                            width={1000}
                                            height={800}
                                            unoptimized
                                            className="max-h-[480px] max-w-full rounded-xl border border-white/10 object-contain"
                                        />
                                    ) : (
                                        <p className="text-sm text-gray-500">{refundProofError || t('refunds.proof_load_failed')}</p>
                                    )}
                                </div>
                            )}
                        </div>
                        {refundRejecting ? (
                            <div className="p-6 border-t border-white/10 bg-brand-navy">
                                <label className="block text-sm font-bold text-gray-300 mb-2">{t('finance.reason_label')}</label>
                                <textarea className="w-full border border-white/10 rounded-xl p-4 bg-brand-navy-dark text-white placeholder:text-gray-500 focus:ring-2 focus:ring-red-400 outline-none transition" rows={3} placeholder={t('finance.reason_placeholder')} value={refundReason} onChange={e => setRefundReason(e.target.value)} />
                                <div className="flex gap-4 mt-4">
                                    <button onClick={() => reviewRefund('REJECTED')} disabled={refundProcessing} className="flex-1 bg-gradient-to-r from-red-600 to-red-500 hover:from-red-700 hover:to-red-600 text-white font-bold py-3.5 rounded-xl disabled:opacity-50 transition">
                                        {refundProcessing ? t('common.processing') : t('refunds.confirm_reject')}
                                    </button>
                                </div>
                            </div>
                        ) : selectedRefund.status === 'PROCESSING' ? (
                            <div className="p-6 border-t border-white/10 bg-brand-navy space-y-4">
                                <div>
                                    <label className="block text-sm font-bold text-gray-300 mb-2">{t('refunds.payout_reference')}</label>
                                    <input
                                        value={refundPayoutReference}
                                        onChange={e => setRefundPayoutReference(e.target.value)}
                                        maxLength={120}
                                        dir="ltr"
                                        className="w-full border border-white/10 rounded-xl p-3 bg-brand-navy-dark text-white placeholder:text-gray-500 focus:ring-2 focus:ring-brand-gold outline-none transition"
                                        placeholder={t('refunds.payout_reference_ph')}
                                    />
                                </div>
                                {!selectedRefund.payoutProofFileUrl && (
                                    <div>
                                        <label htmlFor="refund-payout-proof" className="block text-sm font-bold text-gray-300 mb-2">{t('refunds.payout_proof')}</label>
                                        <input
                                            id="refund-payout-proof"
                                            type="file"
                                            accept="image/jpeg,image/png,image/webp"
                                            onChange={(event) => {
                                                const file = event.target.files?.[0] ?? null;
                                                if (refundProofUrl?.startsWith('blob:')) URL.revokeObjectURL(refundProofUrl);
                                                setRefundProofUrl(file ? URL.createObjectURL(file) : null);
                                                setRefundProofFile(file);
                                                setRefundProofError(null);
                                            }}
                                            disabled={refundProcessing}
                                            className="block w-full text-sm text-gray-300 file:me-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:font-bold file:text-white hover:file:bg-white/15"
                                        />
                                        <p className="mt-1 text-xs text-gray-500">{t('refunds.payout_proof_help')}</p>
                                        {refundProofUrl && refundProofFile && (
                                            <Image
                                                src={refundProofUrl}
                                                alt={t('refunds.payout_proof')}
                                                width={1000}
                                                height={800}
                                                unoptimized
                                                className="mt-3 max-h-[360px] max-w-full rounded-xl border border-white/10 object-contain"
                                            />
                                        )}
                                    </div>
                                )}
                                <button onClick={completeRefund} disabled={refundProcessing} className="w-full bg-gradient-to-r from-brand-gold to-brand-gold-dark hover:opacity-90 text-black font-black py-4 rounded-xl shadow-md shadow-brand-gold/25 disabled:opacity-50 transition flex items-center justify-center gap-2">
                                    <Check size={20} /> {refundProcessing ? t('common.processing') : t('refunds.confirm_transfer')}
                                </button>
                            </div>
                        ) : selectedRefund.status === 'PENDING' ? (
                            <div className="p-6 border-t border-white/10 bg-brand-navy flex gap-4">
                                <button onClick={() => reviewRefund('APPROVED')} disabled={refundProcessing || selectedRefund.status !== 'PENDING'} className="flex-1 bg-gradient-to-r from-brand-gold to-brand-gold-dark hover:opacity-90 text-black font-black py-4 rounded-xl shadow-md shadow-brand-gold/25 disabled:opacity-50 transition flex items-center justify-center gap-2">
                                    <Check size={20} /> {t('refunds.approve_for_transfer')}
                                </button>
                                <button onClick={() => setRefundRejecting(true)} disabled={refundProcessing || selectedRefund.status !== 'PENDING'} className="flex-1 bg-white/5 hover:bg-white/10 text-gray-300 font-bold py-4 rounded-xl disabled:opacity-50 transition flex items-center justify-center gap-2">
                                    <X size={20} /> {t('refunds.reject')}
                                </button>
                            </div>
                        ) : null}
                    </div>
                </div>
            )}
        </div>
    );
}
