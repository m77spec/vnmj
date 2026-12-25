"use client";

import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-context';
import { FileImage, FileText, UploadCloud, XCircle } from 'lucide-react';

interface Props {
    file: File | null;
    onChange: (file: File | null) => void;
    onError?: (message: string) => void;
    dark?: boolean;
    disabled?: boolean;
}

const MAX_RECEIPT_SIZE = 5 * 1024 * 1024;

export default function ReceiptDropzone({ file, onChange, onError, dark = false, disabled = false }: Props) {
    const { t } = useI18n();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);
    const [preview, setPreview] = useState<string | null>(null);

    useEffect(() => {
        if (!file || !file.type.startsWith('image/')) return;
        const reader = new FileReader();
        reader.onload = () => setPreview(typeof reader.result === 'string' ? reader.result : null);
        reader.readAsDataURL(file);
        return () => reader.abort();
    }, [file]);

    const acceptFile = (candidate: File) => {
        setPreview(null);
        const allowed = ['image/jpeg', 'image/png', 'application/pdf'];
        if (!allowed.includes(candidate.type)) {
            onError?.(t('payment.receipt_type_error'));
            return;
        }
        if (candidate.size <= 0 || candidate.size > MAX_RECEIPT_SIZE) {
            onError?.(t('payment.receipt_size_error'));
            return;
        }
        onChange(candidate);
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const candidate = e.target.files?.[0];
        if (candidate) acceptFile(candidate);
        e.target.value = '';
    };

    if (file) {
        return (
            <div className={`rounded-2xl p-3 flex items-center gap-3 ${dark ? 'bg-white/5 border border-white/10' : 'bg-brand-mist/60 border border-brand-mist'}`}>
                {preview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={preview} alt={file.name} className="h-16 w-16 rounded-xl object-cover border border-line flex-shrink-0" />
                ) : (
                    <div className={`h-16 w-16 rounded-xl flex items-center justify-center flex-shrink-0 ${dark ? 'bg-white/5' : 'bg-brand-white'}`}>
                        <FileText size={28} className="text-brand-gold" />
                    </div>
                )}
                <div className="min-w-0 flex-1">
                    <div className={`flex items-center gap-2 text-sm font-black truncate ${dark ? 'text-white' : 'text-brand-navy'}`}>
                        <FileImage size={16} className="text-brand-gold flex-shrink-0" />
                        <span dir="ltr" className="truncate">{file.name}</span>
                    </div>
                    <span className={`block text-xs mt-1 ${dark ? 'text-gray-400' : 'text-gray-500'}`}>
                        {(file.size / 1024 / 1024).toFixed(2)} MB
                    </span>
                </div>
                <button
                    type="button"
                    onClick={() => { setPreview(null); onChange(null); }}
                    disabled={disabled}
                    aria-label={t('common.cancel')}
                    className="text-red-500 hover:text-red-700 transition flex-shrink-0 cursor-pointer disabled:opacity-50"
                >
                    <XCircle size={22} />
                </button>
            </div>
        );
    }

    return (
        <div
            role="button"
            tabIndex={disabled ? -1 : 0}
            onKeyDown={(e) => {
                if (!disabled && (e.key === 'Enter' || e.key === ' ')) fileInputRef.current?.click();
            }}
            onClick={() => !disabled && fileInputRef.current?.click()}
            onDragEnter={(e) => { e.preventDefault(); if (!disabled) setDragging(true); }}
            onDragOver={(e) => e.preventDefault()}
            onDragLeave={(e) => { e.preventDefault(); setDragging(false); }}
            onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (disabled) return;
                const candidate = e.dataTransfer.files?.[0];
                if (candidate) acceptFile(candidate);
            }}
            className={`border-2 border-dashed rounded-2xl p-7 sm:p-8 flex flex-col items-center justify-center font-semibold transition group ${
                disabled
                    ? 'opacity-50 cursor-not-allowed'
                    : `cursor-pointer ${dragging || dark
                        ? 'bg-white/5 border-brand-gold text-white'
                        : 'bg-brand-white border-brand-gold/50 text-brand-navy hover:bg-brand-mist/50 hover:border-brand-gold'}`
            }`}
        >
            <UploadCloud size={40} className={`mb-3 text-brand-gold transition-transform ${disabled ? '' : 'group-hover:scale-110'}`} />
            <span>{t('payment.attach_receipt')}</span>
            <span className={`text-xs font-normal mt-2 ${dark ? 'text-gray-400' : 'text-gray-500'}`}>{t('explore.supports_formats')} · {t('payment.max_file_size')}</span>
            <input
                type="file"
                className="hidden"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                disabled={disabled}
            />
        </div>
    );
}
