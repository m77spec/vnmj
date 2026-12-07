"use client";

import { useCallback, useEffect, useState } from 'react';
import { useFetchData } from '@/lib/useFetchData';
import { API_BASE_URL } from '@/lib/deployment-urls';
import { useI18n } from '@/lib/i18n-context';
import { useTheme } from '@/lib/theme-context';
import { api, getErrorMessage } from '@/lib/api';
import toast from 'react-hot-toast';
import Link from 'next/link';
import { Activity, Database, MemoryStick, ShieldAlert, Server, Cpu, Settings, Plus, Save } from 'lucide-react';
import { PageHeader, SectionHeader, Badge, BtnPrimary } from '../components';

interface CurrencyRow {
    code: string;
    symbol: string;
    nameAr: string;
    nameEn: string;
    rate: number | string;
    isBase: boolean;
}

interface HealthResponse {
    status?: string;
    info?: {
        database?: { status: string };
        memory_heap?: { status: string };
    };
    error?: Record<string, unknown>;
}

export default function AdminSystemPage() {
    const { data: health, loading: healthLoading, error: healthError } = useFetchData<HealthResponse>('/health');
    const { t, locale } = useI18n();
    const { dark } = useTheme();
    const isArabic = locale === 'ar';

    const dbUp = health?.info?.database?.status === 'up';
    const memUp = health?.info?.memory_heap?.status === 'up';
    const healthy = health?.status === 'ok';
    const apiUrl = API_BASE_URL;
    const env = process.env.NODE_ENV || 'development';

    const [platformName, setPlatformName] = useState('LaxaLab');
    const [maxUploadSize, setMaxUploadSize] = useState(10);
    const [allowRegistration, setAllowRegistration] = useState(true);
    const [smtpHost, setSmtpHost] = useState('');
    const [smtpPort, setSmtpPort] = useState('587');
    const [currencies, setCurrencies] = useState<CurrencyRow[]>([]);
    const [currencyLoading, setCurrencyLoading] = useState(true);
    const [savingCurrency, setSavingCurrency] = useState<string | null>(null);
    const [newCurrency, setNewCurrency] = useState({ code: '', symbol: '', nameAr: '', nameEn: '', rate: '' });

    const fetchCurrencies = useCallback(async () => {
        const response = await api.get<CurrencyRow[]>('/currencies');
        return response.data.map((currency) => ({ ...currency, rate: String(currency.rate) }));
    }, []);

    useEffect(() => {
        let isMounted = true;
        const initializeCurrencies = async () => {
            try {
                const data = await fetchCurrencies();
                if (isMounted) setCurrencies(data);
            } catch (error) {
                if (isMounted) {
                    toast.error(getErrorMessage(error) || (isArabic ? 'تعذر تحميل العملات.' : 'Unable to load currencies.'));
                }
            } finally {
                if (isMounted) setCurrencyLoading(false);
            }
        };
        void initializeCurrencies();
        return () => {
            isMounted = false;
        };
    }, [fetchCurrencies, isArabic]);

    const loadCurrencies = useCallback(async () => {
        try {
            setCurrencies(await fetchCurrencies());
        } catch (error) {
            toast.error(getErrorMessage(error) || (isArabic ? 'تعذر تحميل العملات.' : 'Unable to load currencies.'));
        } finally {
            setCurrencyLoading(false);
        }
    }, [fetchCurrencies, isArabic]);

    const updateCurrencyRow = (code: string, patch: Partial<CurrencyRow>) => {
        setCurrencies((current) => current.map((currency) => (
            currency.code === code ? { ...currency, ...patch } : currency
        )));
    };

    const saveCurrency = async (currency: CurrencyRow) => {
        const rate = Number(currency.rate);
        if (!Number.isFinite(rate) || rate <= 0) {
            toast.error(isArabic ? 'أدخل سعر صرف أكبر من صفر.' : 'Enter an exchange rate greater than zero.');
            return;
        }
        if (currency.isBase && rate !== 1) {
            toast.error(isArabic ? 'سعر العملة الأساسية يجب أن يساوي 1.' : 'The base currency rate must be 1.');
            return;
        }

        setSavingCurrency(currency.code);
        try {
            await api.patch(`/currencies/${encodeURIComponent(currency.code)}`, { ...currency, rate });
            toast.success(isArabic ? 'تم حفظ العملة وسعر الصرف.' : 'Currency and exchange rate saved.');
            await loadCurrencies();
        } catch (error) {
            toast.error(getErrorMessage(error) || (isArabic ? 'تعذر حفظ العملة.' : 'Unable to save currency.'));
        } finally {
            setSavingCurrency(null);
        }
    };

    const addCurrency = async () => {
        const code = newCurrency.code.trim().toUpperCase();
        const rate = Number(newCurrency.rate);
        if (!/^[A-Z]{3}$/.test(code) || !newCurrency.symbol.trim() || !newCurrency.nameAr.trim()
            || !newCurrency.nameEn.trim() || !Number.isFinite(rate) || rate <= 0) {
            toast.error(isArabic ? 'أكمل رمز العملة واسمَيها وسعر صرف صحيح.' : 'Enter a 3-letter code, both names, symbol, and a valid rate.');
            return;
        }

        setSavingCurrency('new');
        try {
            await api.post('/currencies', { ...newCurrency, code, rate });
            setNewCurrency({ code: '', symbol: '', nameAr: '', nameEn: '', rate: '' });
            toast.success(isArabic ? 'تمت إضافة العملة.' : 'Currency added.');
            await loadCurrencies();
        } catch (error) {
            toast.error(getErrorMessage(error) || (isArabic ? 'تعذر إضافة العملة.' : 'Unable to add currency.'));
        } finally {
            setSavingCurrency(null);
        }
    };

    const handleSaveSettings = () => {
        toast.success(t('admin.settings_saved'));
    };

    const loadingBadge = <span className="text-xs font-bold text-gray-500 dark:text-gray-400">{t('admin.loading_system')}</span>;

    return (
        <div className="space-y-6 animate-fade-in">
            <PageHeader title={t('admin.system_heading')} subtitle={t('admin.system_subtitle')} />

            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-navy via-[#0e2a52] to-brand-navy-dark p-4 sm:p-6 lg:p-8 flex flex-wrap items-center justify-between gap-4">
                <div className="absolute -top-16 -right-10 w-56 h-56 bg-brand-gold/15 rounded-full blur-3xl" />
                <div className="relative flex items-center gap-5">
                    <div className={`w-14 h-14 rounded-2xl flex items-center justify-center backdrop-blur ${healthy ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'}`}>
                        <Activity size={28} />
                    </div>
                    <div>
                        <h3 className="text-2xl font-black text-white tracking-tight">{t('admin.system_status_title')}</h3>
                        <p className="text-gray-400 text-sm mt-1">{t('admin.health_check_desc')}</p>
                    </div>
                </div>
                <Badge tone={healthy ? 'green' : 'red'} dot>
                    {healthy ? t('admin.system_online') : t('admin.system_offline')}
                </Badge>
            </div>

            {healthError && <div className="p-4 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10 rounded-xl">{healthError}</div>}

            <section>
                <SectionHeader icon={Activity} title={t('admin.health_check_title')} subtitle={t('admin.health_check_subtitle')} color="green" />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-white dark:bg-brand-navy-dark border border-gray-200 dark:border-white/5 rounded-2xl p-5">
                        <div className="flex items-center justify-between mb-3">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 bg-brand-navy-light/15 text-brand-navy-light rounded-xl flex items-center justify-center"><Database size={20} /></div>
                                <span className="font-black text-brand-navy dark:text-white">{t('admin.database_label')}</span>
                            </div>
                            {healthLoading ? loadingBadge : <Badge tone={dbUp ? 'green' : 'red'} dot>{dbUp ? t('admin.status_up') : t('admin.status_down')}</Badge>}
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 font-semibold">PostgreSQL / Prisma</p>
                    </div>
                    <div className="bg-white dark:bg-brand-navy-dark border border-gray-200 dark:border-white/5 rounded-2xl p-5">
                        <div className="flex items-center justify-between mb-3">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 bg-purple-500/15 text-purple-400 rounded-xl flex items-center justify-center"><MemoryStick size={20} /></div>
                                <span className="font-black text-brand-navy dark:text-white">{t('admin.memory_heap_label')}</span>
                            </div>
                            {healthLoading ? loadingBadge : <Badge tone={memUp ? 'green' : 'red'} dot>{memUp ? t('admin.status_up') : t('admin.status_down')}</Badge>}
                        </div>
                        <p className="text-xs text-gray-500 dark:text-gray-400 font-semibold">&lt; 250 MB</p>
                    </div>
                </div>
            </section>

            <section>
                <SectionHeader icon={Cpu} title={t('admin.platform_info')} subtitle={t('admin.platform_info_desc')} color="navy" />
                <div className="bg-white dark:bg-brand-navy-dark border border-gray-200 dark:border-white/5 rounded-2xl p-6">
                    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                        <div className="bg-gray-100/60 dark:bg-white/5 rounded-xl p-4">
                            <div className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-1.5">{t('admin.app_name_label')}</div>
                            <img
                                src={dark ? '/logos/LaxaLab_Academy_Horizontal_Reverse.webp' : '/logos/LaxaLab_Academy_Horizontal_Primary.webp'}
                                alt="Laxalab Academy"
                                className="h-6 md:h-7 w-auto max-w-[85%] object-contain"
                            />
                        </div>
                        <div className="bg-gray-100/60 dark:bg-white/5 rounded-xl p-4">
                            <div className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-1.5">{t('admin.environment')}</div>
                            <div className="font-black text-brand-navy dark:text-white flex items-center gap-2">
                                <Server size={16} className="text-brand-gold-dark dark:text-brand-gold-light" />
                                {env === 'production' ? t('admin.environment_production') : t('admin.environment_development')}
                            </div>
                        </div>
                        <div className="bg-gray-100/60 dark:bg-white/5 rounded-xl p-4 md:col-span-2">
                            <div className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-1.5">{t('admin.api_url_label')}</div>
                            <div className="font-mono text-sm font-bold text-brand-navy dark:text-white truncate" title={apiUrl}>{apiUrl}</div>
                        </div>
                    </div>
                </div>
            </section>

            <section>
                <SectionHeader
                    icon={Settings}
                    title={isArabic ? 'العملات وأسعار الصرف' : 'Currencies & exchange rates'}
                    subtitle={isArabic
                        ? 'التثبيت الجديد يبدأ بالريال اليمني. أدخل قيمة وحدة العملة بعملة الأساس الحالية. عند تغيير الأساس، أدخل سعر العملة الجديدة بالأساس القديم وسيعاد تحويل بقية الأسعار تلقائياً. الأسعار يدوية.'
                        : 'New installations start with YER. Enter each currency as current-base units per one unit. When changing the base, enter the new base currency quote in the old base; other rates are recalculated. Rates are manual.'}
                    color="amber"
                />
                <div className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5 dark:border-white/5 dark:bg-brand-navy-dark">
                    {currencyLoading ? (
                        <p className="text-sm font-bold text-gray-500">{isArabic ? 'جارٍ تحميل العملات…' : 'Loading currencies…'}</p>
                    ) : (
                        <>
                            <div className="overflow-x-auto">
                                <table className="w-full min-w-[760px] text-sm">
                                    <thead>
                                        <tr className="border-b border-gray-200 text-start text-xs text-gray-500 dark:border-white/10 dark:text-gray-400">
                                            <th className="p-3 text-start">{isArabic ? 'الرمز' : 'Code'}</th>
                                            <th className="p-3 text-start">{isArabic ? 'الاسم العربي' : 'Arabic name'}</th>
                                            <th className="p-3 text-start">{isArabic ? 'الاسم الإنجليزي' : 'English name'}</th>
                                            <th className="p-3 text-start">{isArabic ? 'الرمز المختصر' : 'Symbol'}</th>
                                            <th className="p-3 text-start">{isArabic ? 'سعر الصرف' : 'Rate'}</th>
                                            <th className="p-3 text-start">{isArabic ? 'الأساس' : 'Base'}</th>
                                            <th className="p-3 text-start">{isArabic ? 'إجراء' : 'Action'}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {currencies.map((currency) => (
                                            <tr key={currency.code} className="border-b border-gray-100 dark:border-white/5">
                                                <td className="p-3 font-black text-brand-navy dark:text-white">{currency.code}</td>
                                                <td className="p-3">
                                                    <input aria-label={`${currency.code} Arabic name`} value={currency.nameAr} onChange={(event) => updateCurrencyRow(currency.code, { nameAr: event.target.value })} className="w-full min-w-28 rounded-lg border border-gray-200 bg-transparent px-2 py-2 dark:border-white/10" />
                                                </td>
                                                <td className="p-3">
                                                    <input aria-label={`${currency.code} English name`} value={currency.nameEn} onChange={(event) => updateCurrencyRow(currency.code, { nameEn: event.target.value })} className="w-full min-w-28 rounded-lg border border-gray-200 bg-transparent px-2 py-2 dark:border-white/10" />
                                                </td>
                                                <td className="p-3">
                                                    <input aria-label={`${currency.code} symbol`} value={currency.symbol} onChange={(event) => updateCurrencyRow(currency.code, { symbol: event.target.value })} className="w-20 rounded-lg border border-gray-200 bg-transparent px-2 py-2 dark:border-white/10" />
                                                </td>
                                                <td className="p-3">
                                                    <input aria-label={`${currency.code} exchange rate`} type="number" min="0.000001" step="any" value={currency.rate} onChange={(event) => updateCurrencyRow(currency.code, { rate: event.target.value })} className="w-32 rounded-lg border border-gray-200 bg-transparent px-2 py-2 dark:border-white/10" />
                                                </td>
                                                <td className="p-3">
                                                    <input aria-label={`${currency.code} set as base currency`} type="radio" name="baseCurrency" checked={currency.isBase} onChange={() => updateCurrencyRow(currency.code, { isBase: true })} className="h-4 w-4 accent-brand-gold" />
                                                </td>
                                                <td className="p-3">
                                                    <button type="button" onClick={() => void saveCurrency(currency)} disabled={savingCurrency !== null} className="inline-flex items-center gap-1.5 rounded-lg bg-brand-navy px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                                                        <Save size={14} /> {savingCurrency === currency.code ? (isArabic ? 'جارٍ الحفظ…' : 'Saving…') : (isArabic ? 'حفظ' : 'Save')}
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            <div className="grid gap-3 border-t border-gray-200 pt-5 md:grid-cols-5 dark:border-white/10">
                                <input aria-label={isArabic ? 'رمز العملة الجديدة' : 'New currency code'} maxLength={3} value={newCurrency.code} onChange={(event) => setNewCurrency({ ...newCurrency, code: event.target.value.toUpperCase() })} placeholder="YER" className="rounded-lg border border-gray-200 bg-transparent px-3 py-2 dark:border-white/10" />
                                <input aria-label={isArabic ? 'اسم العملة بالعربية' : 'Currency Arabic name'} value={newCurrency.nameAr} onChange={(event) => setNewCurrency({ ...newCurrency, nameAr: event.target.value })} placeholder={isArabic ? 'ريال يمني' : 'Arabic name'} className="rounded-lg border border-gray-200 bg-transparent px-3 py-2 dark:border-white/10" />
                                <input aria-label={isArabic ? 'اسم العملة بالإنجليزية' : 'Currency English name'} value={newCurrency.nameEn} onChange={(event) => setNewCurrency({ ...newCurrency, nameEn: event.target.value })} placeholder="Yemeni Rial" className="rounded-lg border border-gray-200 bg-transparent px-3 py-2 dark:border-white/10" />
                                <input aria-label={isArabic ? 'رمز العملة' : 'Currency symbol'} value={newCurrency.symbol} onChange={(event) => setNewCurrency({ ...newCurrency, symbol: event.target.value })} placeholder="ر.ي" className="rounded-lg border border-gray-200 bg-transparent px-3 py-2 dark:border-white/10" />
                                <div className="flex gap-2">
                                    <input aria-label={isArabic ? 'سعر صرف العملة الجديدة' : 'New currency exchange rate'} type="number" min="0.000001" step="any" value={newCurrency.rate} onChange={(event) => setNewCurrency({ ...newCurrency, rate: event.target.value })} placeholder="1.0" className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-transparent px-3 py-2 dark:border-white/10" />
                                    <button type="button" onClick={() => void addCurrency()} disabled={savingCurrency !== null} aria-label={isArabic ? 'إضافة عملة' : 'Add currency'} className="inline-flex items-center justify-center rounded-lg bg-brand-gold px-3 text-brand-navy disabled:opacity-50">
                                        <Plus size={18} />
                                    </button>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </section>

            <section>
                <SectionHeader icon={Settings} title={t('admin.platform_vars')} subtitle={t('admin.platform_vars_desc')} color="amber" />
                <div className="bg-white dark:bg-brand-navy-dark border border-gray-200 dark:border-white/5 rounded-2xl p-6">
                    <div className="grid gap-5 md:grid-cols-2">
                        <div>
                            <label htmlFor="platformName" className="block text-sm font-bold text-gray-600 dark:text-gray-300 mb-1">{t('admin.settings_platform_name')}</label>
                            <input
                                id="platformName"
                                type="text"
                                value={platformName}
                                onChange={e => setPlatformName(e.target.value)}
                                placeholder="LaxaLab"
                                className="w-full px-3 py-2 bg-white dark:bg-brand-navy-dark border border-gray-300 dark:border-white/10 rounded-xl text-sm text-brand-navy dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:ring-2 focus:ring-brand-gold outline-none transition"
                            />
                        </div>
                        <div>
                            <label htmlFor="maxUploadSize" className="block text-sm font-bold text-gray-600 dark:text-gray-300 mb-1">{t('admin.settings_max_upload')}</label>
                            <input
                                id="maxUploadSize"
                                type="number"
                                min={1}
                                value={maxUploadSize}
                                onChange={e => setMaxUploadSize(Number(e.target.value))}
                                className="w-full px-3 py-2 bg-white dark:bg-brand-navy-dark border border-gray-300 dark:border-white/10 rounded-xl text-sm text-brand-navy dark:text-white focus:ring-2 focus:ring-brand-gold outline-none transition"
                            />
                        </div>
                        <div className="flex items-end pb-2">
                            <label className="flex items-center gap-2 font-bold cursor-pointer text-sm text-gray-600 dark:text-gray-300">
                                <input
                                    type="checkbox"
                                    checked={allowRegistration}
                                    onChange={e => setAllowRegistration(e.target.checked)}
                                    className="w-4 h-4 accent-brand-gold"
                                />
                                {t('admin.settings_allow_registration')}
                            </label>
                        </div>
                        <div>
                            <label htmlFor="smtpHost" className="block text-sm font-bold text-gray-600 dark:text-gray-300 mb-1">{t('admin.settings_smtp_host')}</label>
                            <input
                                id="smtpHost"
                                type="text"
                                value={smtpHost}
                                onChange={e => setSmtpHost(e.target.value)}
                                placeholder="smtp.example.com"
                                className="w-full px-3 py-2 bg-white dark:bg-brand-navy-dark border border-gray-300 dark:border-white/10 rounded-xl text-sm text-brand-navy dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:ring-2 focus:ring-brand-gold outline-none transition"
                            />
                        </div>
                        <div>
                            <label htmlFor="smtpPort" className="block text-sm font-bold text-gray-600 dark:text-gray-300 mb-1">{t('admin.settings_smtp_port')}</label>
                            <input
                                id="smtpPort"
                                type="text"
                                value={smtpPort}
                                onChange={e => setSmtpPort(e.target.value)}
                                placeholder="587"
                                className="w-full px-3 py-2 bg-white dark:bg-brand-navy-dark border border-gray-300 dark:border-white/10 rounded-xl text-sm text-brand-navy dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:ring-2 focus:ring-brand-gold outline-none transition"
                            />
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 mt-6 pt-5 border-t border-gray-200 dark:border-white/5">
                        <p className="text-xs text-gray-500 dark:text-gray-400 font-semibold">{t('admin.settings_local_note')}</p>
                        <BtnPrimary icon={Settings} onClick={handleSaveSettings}>{t('admin.settings_save')}</BtnPrimary>
                    </div>
                </div>
            </section>

            <Link href="/dashboard/admin/audit">
                <div className="bg-white dark:bg-brand-navy-dark border border-gray-200 dark:border-white/5 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 hover:border-gray-300 dark:hover:border-white/10 dark:hover:bg-[#152540] transition cursor-pointer">
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 bg-red-500/10 text-red-600 dark:text-red-400 rounded-xl flex items-center justify-center"><ShieldAlert size={22} /></div>
                        <div>
                            <h3 className="font-black text-brand-navy dark:text-white text-lg">{t('admin.audit_logs_title')}</h3>
                            <p className="text-sm text-gray-500 dark:text-gray-400">{t('admin.audit_logs_desc')}</p>
                        </div>
                    </div>
                    <span className="inline-flex items-center gap-2 bg-gradient-to-r from-brand-gold to-brand-gold-dark text-black px-5 py-2.5 rounded-xl font-bold text-sm hover:from-brand-gold-dark hover:to-brand-gold-dark transition-all duration-200">
                        {t('admin.view_audit')}
                    </span>
                </div>
            </Link>
        </div>
    );
}
