import React, { useEffect, useState } from 'react';
import {
  Building2,
  Check,
  Globe,
  IdCard,
  KeyRound,
  Lock,
  Palette,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BRAND_THEME_PRESETS, type BrandThemeConfig } from '../lib/brandTheme';
import type { AccountProfile, UserProfile } from '../types/pos';

type AuthTab = 'job' | 'email' | 'new_business' | 'customer';

export function AuthScreen() {
  const { lang, setLang, t, setSession, setPreviewTheme, notify } = useApp();

  const [accounts, setAccounts] = useState<AccountProfile[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('acc-alkhwarizmi');
  const [loadingDirectory, setLoadingDirectory] = useState(true);
  const [authTab, setAuthTab] = useState<AuthTab>('job');

  // Account Manager one-time initialization state (when selected account has no owner yet)
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [seedDemoStaff, setSeedDemoStaff] = useState(true);

  // Job ID Login state
  const [jobAccountCode, setJobAccountCode] = useState('');
  const [jobCode, setJobCode] = useState('');
  const [jobPassword, setJobPassword] = useState('');

  // Email / Phone Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // New Business Account registration state
  const [bizNameAr, setBizNameAr] = useState('');
  const [bizNameEn, setBizNameEn] = useState('');
  const [bizCode, setBizCode] = useState('');
  const [bizIndustry, setBizIndustry] = useState('Retail Store');
  const [bizMgrName, setBizMgrName] = useState('');
  const [bizMgrEmail, setBizMgrEmail] = useState('');
  const [bizMgrPhone, setBizMgrPhone] = useState('');
  const [bizMgrPassword, setBizMgrPassword] = useState('');
  const [bizTheme, setBizTheme] = useState<BrandThemeConfig>(BRAND_THEME_PRESETS[1].theme);

  // Customer register state
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custPassword, setCustPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    fetch('/api/accounts/directory')
      .then((r) => r.json())
      .then((data: { accounts?: AccountProfile[] }) => {
        const list = data.accounts || [];
        setAccounts(list);
        if (list.length > 0) {
          const initial = list.find((a) => a.id === 'acc-alkhwarizmi') || list[0];
          setSelectedAccountId(initial.id);
          setJobAccountCode(initial.code);
          setPreviewTheme(initial.theme);
        }
      })
      .catch(() => {
        setErrorMsg('Unable to connect to local server / تعذر الاتصال بالخادم المحلي');
      })
      .finally(() => setLoadingDirectory(false));
  }, [setPreviewTheme]);

  const selectedAccount = accounts.find((a) => a.id === selectedAccountId) || accounts[0] || null;

  // Keep owner setup defaults aligned to whichever client account is selected
  useEffect(() => {
    if (!selectedAccount) return;
    if (selectedAccount.id === 'acc-drphone') {
      setOwnerName('إدارة دكتور فون');
      setOwnerEmail('drphone@severo.local');
    } else if (selectedAccount.id === 'acc-mas') {
      setOwnerName('إدارة مكتبة ماس (م أ س)');
      setOwnerEmail('mas@severo.local');
    } else if (selectedAccount.id === 'acc-alkhwarizmi') {
      setOwnerName('إدارة مكتبة الخوارزمي');
      setOwnerEmail('khawarzmi.library.store@gmail.com');
    } else {
      setOwnerName(`${selectedAccount.nameAr} Manager`);
      setOwnerEmail('');
    }
    setJobAccountCode(selectedAccount.code);
  }, [selectedAccount]);

  // Update live preview theme whenever tab or selected account changes
  useEffect(() => {
    if (authTab === 'new_business') {
      setPreviewTheme(bizTheme);
    } else if (selectedAccount) {
      setPreviewTheme(selectedAccount.theme);
    }
  }, [authTab, bizTheme, selectedAccount, setPreviewTheme]);

  function handleSelectAccount(acc: AccountProfile) {
    setSelectedAccountId(acc.id);
    setJobAccountCode(acc.code);
    setErrorMsg('');
    if (authTab === 'new_business') {
      setAuthTab('job');
    }
    setPreviewTheme(acc.theme);
  }

  async function handleOwnerBootstrap(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedAccount) return;
    setErrorMsg('');
    if (ownerPassword.length < 6) {
      setErrorMsg(t('كلمة المرور يجب أن تكون 6 أحرف على الأقل', 'Password must be at least 6 characters'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/bootstrap-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: selectedAccount.id,
          name: ownerName,
          email: ownerEmail,
          password: ownerPassword,
          seedDemoStaff,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Setup failed');
      setSession(data.token, data.user as UserProfile, data.account as AccountProfile);
      notify('success', t('تم إعداد مدير الحساب والدخول بنجاح', 'Account Manager initialized successfully'));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Setup error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleJobLogin(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountCode: jobAccountCode.trim() || selectedAccount?.code,
          jobCode: jobCode.trim(),
          password: jobPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Login failed');
      setSession(data.token, data.user as UserProfile, data.account as AccountProfile);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Login error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEmailLogin(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: selectedAccount?.id,
          email: loginEmail.trim(),
          password: loginPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Login failed');
      setSession(data.token, data.user as UserProfile, data.account as AccountProfile);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Login error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegisterBusiness(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    if (bizMgrPassword.length < 6) {
      setErrorMsg(t('كلمة المرور يجب أن تكون 6 أحرف على الأقل', 'Password must be at least 6 characters'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/accounts/register-business', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nameAr: bizNameAr.trim() || bizNameEn.trim(),
          nameEn: bizNameEn.trim() || bizNameAr.trim(),
          accountCode: bizCode.trim(),
          industry: bizIndustry,
          managerName: bizMgrName.trim(),
          managerEmail: bizMgrEmail.trim(),
          managerPhone: bizMgrPhone.trim(),
          managerPassword: bizMgrPassword,
          theme: bizTheme,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create business account');
      setSession(data.token, data.user as UserProfile, data.account as AccountProfile);
      notify(
        'success',
        t(
          `تم إنشاء حساب "${data.account.nameAr}" بألوانه وهويته المخصصة`,
          `Created "${data.account.nameEn}" workspace with custom brand theme`,
        ),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Business creation failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCustomerRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedAccount) return;
    setErrorMsg('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/register-customer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: selectedAccount.id,
          name: custName,
          phone: custPhone,
          email: custEmail,
          password: custPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed');
      setSession(data.token, data.user as UserProfile, data.account as AccountProfile);
      notify('success', t('تم إنشاء حساب العميل بنجاح', 'Customer account created'));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration error');
    } finally {
      setSubmitting(false);
    }
  }

  const jobHints =
    selectedAccount?.id === 'acc-drphone'
      ? ['JOB-DRP-MGR', 'JOB-DRP-SUP', 'JOB-DRP-CSH']
      : selectedAccount?.id === 'acc-mas'
        ? ['JOB-MAS-MGR', 'JOB-MAS-SUP', 'JOB-MAS-CSH']
        : selectedAccount?.id === 'acc-alkhwarizmi'
          ? ['JOB-KHW-MGR', 'JOB-KHW-SUP', 'JOB-KHW-CSH']
          : [`JOB-${(selectedAccount?.code || 'BIZ').replace(/^ACC-/, '').slice(0, 5)}-MGR`];

  const displayAccountName = selectedAccount
    ? lang === 'ar'
      ? selectedAccount.nameAr
      : selectedAccount.nameEn
    : 'Severo';

  return (
    <div className="min-h-screen ak-ambient-canvas flex flex-col justify-between p-4 md:p-8">
      <header className="max-w-6xl w-full mx-auto flex items-center justify-between gap-6 pb-4">
        <div className="flex items-center gap-3">
          <span dir="ltr" className="font-wordmark text-3xl font-bold text-brand-primary whitespace-nowrap tracking-tight">
            Severo
          </span>
          <span className="hidden sm:inline-block text-xs font-medium px-2.5 py-1 rounded-lg bg-brand-primary/10 text-brand-primary">
            {t('منصة الكاشير متعددة البراندات', 'Multi-Brand POS Platform')}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg glass-parchment text-sm font-medium text-brand-ink hover:border-brand-primary/50 transition-colors whitespace-nowrap shrink-0"
        >
          <Globe className="w-4 h-4 text-brand-primary" />
          <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
        </button>
      </header>

      <main className="max-w-6xl w-full mx-auto my-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Live Brand Preview & Editorial Showcase Panel */}
        <section className="lg:col-span-5 rounded-2xl overflow-hidden relative min-h-[300px] lg:min-h-[580px] border border-brand-secondary/35 shadow-lg flex flex-col justify-between bg-brand-primary-deep text-brand-on-sidebar">
          {selectedAccount?.id === 'acc-alkhwarizmi' && authTab !== 'new_business' ? (
            <img
              src="/src/assets/images/alkhwarizmi_literary_hero_1796583738739.jpg"
              alt={displayAccountName}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-55"
            />
          ) : (
            <div
              className="absolute inset-0 opacity-95"
              style={{
                background:
                  'radial-gradient(circle at 20% 20%, rgba(var(--brand-primary-rgb), 0.78), transparent 60%), radial-gradient(circle at 85% 85%, rgba(var(--brand-accent-rgb), 0.55), transparent 55%), var(--brand-primary-deep)',
              }}
            />
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-brand-primary-deep/95 via-brand-primary-deep/45 to-transparent" />

          <div className="relative z-10 p-6 flex items-center justify-between gap-2">
            <span dir="ltr" className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-brand-accent text-brand-on-accent shadow-sm text-xs font-mono-tabular font-bold">
              <span className="w-2 h-2 rounded-full bg-white/90" />
              {authTab === 'new_business' ? bizCode || 'ACC-NEW' : selectedAccount?.code || 'SEVERO'}
            </span>
            <div className="flex items-center gap-1.5">
              {['primaryColor', 'sidebarColor', 'accentColor', 'surfaceColor'].map((k) => {
                const th = authTab === 'new_business' ? bizTheme : selectedAccount?.theme;
                const hex = th ? th[k as keyof BrandThemeConfig] : '#572A35';
                return (
                  <span
                    key={k}
                    className="w-4 h-4 rounded-full border border-white/60 shadow-sm"
                    style={{ backgroundColor: String(hex) }}
                    title={String(hex)}
                  />
                );
              })}
            </div>
          </div>

          <div className="relative z-10 p-6 md:p-8 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-on-sidebar/80">
              Severo · {authTab === 'new_business' ? bizIndustry : selectedAccount?.industry || 'Retail POS'}
            </p>
            <h1 className="font-wordmark text-3xl md:text-4xl font-bold text-brand-on-sidebar leading-tight">
              {authTab === 'new_business'
                ? (lang === 'ar' ? bizNameAr || bizNameEn : bizNameEn || bizNameAr) || t('براندك الجديد على Severo', 'Your New Brand on Severo')
                : displayAccountName}
            </h1>
            <p className="text-sm text-brand-on-sidebar/90 leading-relaxed">
              {authTab === 'new_business'
                ? t(
                    'صمّم هوية وألوان الكاشير الخاصة بمتجرك، وأدر المنتجات والصور والمقاسات والوظائف لكل موظف.',
                    'Customize your store colors, products, images, sizes, and role-based Job IDs in one workspace.',
                  )
                : lang === 'ar'
                  ? selectedAccount?.taglineAr || 'منظومة Severo لإدارة المبيعات والمخزون وصلاحيات الموظفين.'
                  : selectedAccount?.taglineEn || 'Severo integrated POS, inventory, and employee Job ID management.'}
            </p>

            <div className="pt-2 flex flex-wrap gap-2 text-[11px] text-brand-on-sidebar/85">
              <span className="px-2.5 py-1 rounded-lg bg-white/10">{t('Account Manager لكل عميل', 'Dedicated Account Manager')}</span>
              <span className="px-2.5 py-1 rounded-lg bg-white/10">{t('دخول بـ ID الوظيفة', 'Job ID Access Control')}</span>
              <span className="px-2.5 py-1 rounded-lg bg-white/10">{t('ألوان وهوية منفصلة', 'Custom Brand Colors')}</span>
            </div>
          </div>
        </section>

        {/* Interactive Multi-Account Auth & Onboarding Panel */}
        <section className="lg:col-span-7 glass-parchment rounded-2xl p-5 md:p-7 flex flex-col justify-center space-y-5">
          {loadingDirectory ? (
            <div className="space-y-4 py-12 text-center">
              <div className="w-8 h-8 border-2 border-brand-primary border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-sm text-brand-ink/70">{t('جاري تحميل حسابات Severo...', 'Loading Severo business accounts...')}</p>
            </div>
          ) : (
            <>
              {/* Client Business Account Switcher */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-brand-primary flex items-center gap-1.5">
                    <Building2 className="w-4 h-4" />
                    <span>{t('اختر حساب الشركة / المتجر (العميل)', 'Select Client Business Account')}</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('new_business');
                      setErrorMsg('');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-brand-accent hover:underline"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>{t('+ إنشاء حساب نشاط جديد', '+ New Business Account')}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {accounts.map((acc) => {
                    const active = acc.id === selectedAccount?.id && authTab !== 'new_business';
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => handleSelectAccount(acc)}
                        className={`text-start p-2.5 rounded-xl border transition-all flex items-center justify-between gap-2 ${
                          active
                            ? 'bg-brand-primary text-brand-on-primary border-brand-primary shadow-sm'
                            : 'bg-white/75 text-brand-ink border-brand-ink/15 hover:border-brand-primary/50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold truncate">{lang === 'ar' ? acc.nameAr : acc.nameEn}</p>
                          <p dir="ltr" className={`text-[11px] font-mono-tabular ${active ? 'text-brand-on-primary/80' : 'text-brand-ink/60'}`}>
                            {acc.code} · {acc.industry}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-white/70"
                            style={{ backgroundColor: acc.theme.primaryColor }}
                          />
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-white/70"
                            style={{ backgroundColor: acc.theme.accentColor }}
                          />
                          <span
                            className="w-3.5 h-3.5 rounded-full border border-white/70"
                            style={{ backgroundColor: acc.theme.sidebarColor }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* If the selected account still needs initial Account Manager setup */}
              {selectedAccount?.needsOwnerSetup && authTab !== 'new_business' ? (
                <form onSubmit={handleOwnerBootstrap} className="space-y-4 pt-2 border-t border-brand-ink/10">
                  <div className="flex items-center gap-2 text-brand-primary">
                    <ShieldCheck className="w-5 h-5" />
                    <h2 className="text-lg font-bold">
                      {t(`تهيئة Account Manager لحساب: ${displayAccountName}`, `Initialize Account Manager for ${displayAccountName}`)}
                    </h2>
                  </div>
                  <p className="text-xs text-brand-ink/80 leading-relaxed">
                    {t(
                      'هذا الحساب جاهز للتفعيل لأول مرة. أنشئ حساب مدير الحساب الرئيسي (Account Manager) لتخصيص الألوان والمنتجات وصلاحيات الوظائف.',
                      'Initialize the protected Account Manager for this workspace to manage colors, products, and employee Job IDs.',
                    )}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <div>
                      <label htmlFor="owner-name" className="block text-xs font-medium mb-1">
                        {t('اسم مدير الحساب (Account Manager)', 'Account Manager Name')}
                      </label>
                      <input
                        id="owner-name"
                        type="text"
                        required
                        value={ownerName}
                        onChange={(e) => setOwnerName(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20 focus:outline-none focus:border-brand-primary"
                      />
                    </div>
                    <div>
                      <label htmlFor="owner-email" className="block text-xs font-medium mb-1">
                        {t('البريد الإلكتروني', 'Manager Email')}
                      </label>
                      <input
                        id="owner-email"
                        type="email"
                        required
                        dir="ltr"
                        value={ownerEmail}
                        onChange={(e) => setOwnerEmail(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20 focus:outline-none focus:border-brand-primary"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="owner-pass" className="block text-xs font-medium mb-1">
                      {t('كلمة المرور (6 أحرف فأكثر)', 'Password (min 6 characters)')}
                    </label>
                    <input
                      id="owner-pass"
                      type="password"
                      required
                      minLength={6}
                      value={ownerPassword}
                      onChange={(e) => setOwnerPassword(e.target.value)}
                      placeholder={t('أدخل كلمة مرور قوية', 'Enter a secure password')}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-white/90 border border-brand-ink/20 focus:outline-none focus:border-brand-primary text-sm"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 p-3 rounded-lg bg-brand-surface-light/90 border border-brand-secondary/30 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={seedDemoStaff}
                      onChange={(e) => setSeedDemoStaff(e.target.checked)}
                      className="mt-1 accent-brand-primary"
                    />
                    <span className="text-xs text-brand-ink/85 leading-relaxed">
                      {t(
                        'تفعيل حسابات الوظائف التجريبية (المشرف والكاشير وبوابة العميل) بنفس كلمة المرور لاختبار الصلاحيات والـ IDs فوراً.',
                        'Also initialize demo staff Job IDs (Supervisor, Cashier & Customer) with this password for testing.',
                      )}
                    </span>
                  </label>

                  {errorMsg && (
                    <p role="alert" className="text-sm text-[#9B2C2C] bg-[#9B2C2C]/10 px-3 py-2 rounded-lg">
                      {errorMsg}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 px-5 rounded-xl bg-brand-primary text-brand-on-primary font-semibold hover:bg-brand-primary-deep transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>{submitting ? t('جاري التفعيل...', 'Initializing...') : t('تفعيل حساب مدير الحساب والدخول', 'Activate Account Manager & Enter')}</span>
                  </button>
                </form>
              ) : (
                <div className="space-y-4 pt-1">
                  {/* Auth Mode Tabs */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-brand-ink/10 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthTab('job');
                        setErrorMsg('');
                      }}
                      className={`py-2 px-2 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                        authTab === 'job' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink hover:bg-white/50'
                      }`}
                    >
                      {t('دخول بـ ID الوظيفة', 'Job ID Sign In')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthTab('email');
                        setErrorMsg('');
                      }}
                      className={`py-2 px-2 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                        authTab === 'email' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink hover:bg-white/50'
                      }`}
                    >
                      {t('البريد / الهاتف', 'Email / Phone')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthTab('new_business');
                        setErrorMsg('');
                      }}
                      className={`py-2 px-2 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                        authTab === 'new_business' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink hover:bg-white/50'
                      }`}
                    >
                      {t('متجر / براند جديد', 'New Brand')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthTab('customer');
                        setErrorMsg('');
                      }}
                      className={`py-2 px-2 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                        authTab === 'customer' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink hover:bg-white/50'
                      }`}
                    >
                      {t('بوابة العميل', 'Customer')}
                    </button>
                  </div>

                  {/* TAB 1: JOB ID SIGN IN */}
                  {authTab === 'job' && (
                    <form onSubmit={handleJobLogin} className="space-y-3.5">
                      <div className="flex items-center gap-2 text-brand-primary">
                        <IdCard className="w-5 h-5" />
                        <h2 className="text-lg font-bold">
                          {t(`الدخول عبر ID الوظيفة — ${displayAccountName}`, `Job ID Sign In — ${displayAccountName}`)}
                        </h2>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                        <div>
                          <label htmlFor="job-acc-code" className="block text-xs font-medium mb-1">
                            {t('كود حساب الشركة (Account Code)', 'Business Account Code')}
                          </label>
                          <input
                            id="job-acc-code"
                            type="text"
                            dir="ltr"
                            required
                            value={jobAccountCode}
                            onChange={(e) => setJobAccountCode(e.target.value)}
                            placeholder="ACC-DRP"
                            className="w-full px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20 font-mono-tabular focus:outline-none focus:border-brand-primary"
                          />
                        </div>
                        <div>
                          <label htmlFor="job-id-input" className="block text-xs font-medium mb-1">
                            {t('رقم / ID الوظيفة *', 'Job ID *')}
                          </label>
                          <input
                            id="job-id-input"
                            type="text"
                            dir="ltr"
                            required
                            value={jobCode}
                            onChange={(e) => setJobCode(e.target.value)}
                            placeholder={jobHints[0]}
                            className="w-full px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20 font-mono-tabular focus:outline-none focus:border-brand-primary"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="text-brand-ink/65">{t('أمثلة IDs الحساب:', 'Account Job IDs:')}</span>
                        {jobHints.map((hint) => (
                          <button
                            key={hint}
                            type="button"
                            onClick={() => setJobCode(hint)}
                            dir="ltr"
                            className="px-2 py-0.5 rounded bg-brand-primary/10 text-brand-primary font-mono-tabular font-semibold hover:bg-brand-primary hover:text-brand-on-primary transition-colors"
                          >
                            {hint}
                          </button>
                        ))}
                      </div>

                      <div>
                        <label htmlFor="job-pass" className="block text-xs font-medium mb-1">
                          {t('كلمة المرور *', 'Password *')}
                        </label>
                        <input
                          id="job-pass"
                          type="password"
                          required
                          value={jobPassword}
                          onChange={(e) => setJobPassword(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-lg bg-white/90 border border-brand-ink/20 focus:outline-none focus:border-brand-primary text-sm"
                        />
                      </div>

                      {errorMsg && (
                        <p role="alert" className="text-sm text-[#9B2C2C] bg-[#9B2C2C]/10 px-3 py-2 rounded-lg">
                          {errorMsg}
                        </p>
                      )}

                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full py-3 px-5 rounded-xl bg-brand-primary text-brand-on-primary font-semibold hover:bg-brand-primary-deep transition-colors disabled:opacity-50"
                      >
                        {submitting ? t('جاري التحقق...', 'Signing in...') : t('دخول بالوظيفة المحددة', 'Sign In with Job ID')}
                      </button>
                    </form>
                  )}

                  {/* TAB 2: EMAIL / PHONE SIGN IN */}
                  {authTab === 'email' && (
                    <form onSubmit={handleEmailLogin} className="space-y-3.5">
                      <div className="flex items-center gap-2 text-brand-primary">
                        <Lock className="w-5 h-5" />
                        <h2 className="text-lg font-bold">
                          {t(`تسجيل الدخول — ${displayAccountName}`, `Account Sign In — ${displayAccountName}`)}
                        </h2>
                      </div>

                      <div>
                        <label htmlFor="login-email" className="block text-xs font-medium mb-1">
                          {t('البريد الإلكتروني أو الهاتف أو ID الوظيفة', 'Email, Phone, or Job ID')}
                        </label>
                        <input
                          id="login-email"
                          type="text"
                          required
                          dir="ltr"
                          value={loginEmail}
                          onChange={(e) => setLoginEmail(e.target.value)}
                          placeholder={
                            selectedAccount?.id === 'acc-drphone'
                              ? 'drphone@severo.local'
                              : selectedAccount?.id === 'acc-mas'
                                ? 'mas@severo.local'
                                : 'khawarzmi.library.store@gmail.com'
                          }
                          className="w-full px-3.5 py-2.5 rounded-lg bg-white/90 border border-brand-ink/20 focus:outline-none focus:border-brand-primary text-sm"
                        />
                      </div>

                      <div>
                        <label htmlFor="login-pass" className="block text-xs font-medium mb-1">
                          {t('كلمة المرور', 'Password')}
                        </label>
                        <input
                          id="login-pass"
                          type="password"
                          required
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-lg bg-white/90 border border-brand-ink/20 focus:outline-none focus:border-brand-primary text-sm"
                        />
                      </div>

                      {errorMsg && (
                        <p role="alert" className="text-sm text-[#9B2C2C] bg-[#9B2C2C]/10 px-3 py-2 rounded-lg">
                          {errorMsg}
                        </p>
                      )}

                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full py-3 px-5 rounded-xl bg-brand-primary text-brand-on-primary font-semibold hover:bg-brand-primary-deep transition-colors disabled:opacity-50"
                      >
                        {submitting ? t('جاري التحقق...', 'Signing in...') : t('دخول', 'Sign In')}
                      </button>
                    </form>
                  )}

                  {/* TAB 3: CREATE NEW BUSINESS ACCOUNT WITH CUSTOM COLORS */}
                  {authTab === 'new_business' && (
                    <form onSubmit={handleRegisterBusiness} className="space-y-3">
                      <div className="flex items-center gap-2 text-brand-primary">
                        <Sparkles className="w-5 h-5" />
                        <h2 className="text-lg font-bold">
                          {t('إنشاء حساب براند / متجر جديد على Severo', 'Create New Business Account on Severo')}
                        </h2>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <div>
                          <label className="block font-medium mb-1">{t('اسم البراند بالعربية *', 'Brand Name (AR) *')}</label>
                          <input
                            type="text"
                            required
                            value={bizNameAr}
                            onChange={(e) => setBizNameAr(e.target.value)}
                            placeholder={t('مثال: دكتور فون', 'e.g. Dr. Phone')}
                            className="w-full px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20"
                          />
                        </div>
                        <div>
                          <label className="block font-medium mb-1">{t('اسم البراند بالإنجليزية *', 'Brand Name (EN) *')}</label>
                          <input
                            type="text"
                            required
                            dir="ltr"
                            value={bizNameEn}
                            onChange={(e) => setBizNameEn(e.target.value)}
                            placeholder="Dr. Phone"
                            className="w-full px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20"
                          />
                        </div>
                        <div>
                          <label className="block font-medium mb-1">{t('كود الحساب (اختياري)', 'Account Code (Optional)')}</label>
                          <input
                            type="text"
                            dir="ltr"
                            value={bizCode}
                            onChange={(e) => setBizCode(e.target.value)}
                            placeholder="ACC-STORE"
                            className="w-full px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20 font-mono-tabular"
                          />
                        </div>
                        <div>
                          <label className="block font-medium mb-1">{t('مجال النشاط', 'Industry')}</label>
                          <input
                            type="text"
                            value={bizIndustry}
                            onChange={(e) => setBizIndustry(e.target.value)}
                            placeholder="Mobile & Electronics / Retail"
                            className="w-full px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20"
                          />
                        </div>
                      </div>

                      {/* Brand Color Palette Picker */}
                      <div className="p-3 rounded-xl bg-white/75 border border-brand-ink/15 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-brand-primary flex items-center gap-1.5">
                            <Palette className="w-3.5 h-3.5" />
                            <span>{t('اختر ألوان البراند (معاينة فورية)', 'Choose Brand Colors (Live Preview)')}</span>
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                          {BRAND_THEME_PRESETS.map((preset) => {
                            const selected = bizTheme.presetId === preset.id;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() => setBizTheme({ ...preset.theme })}
                                className={`p-2 rounded-lg border text-start text-[11px] transition-all ${
                                  selected ? 'border-brand-primary bg-brand-primary/10 font-bold' : 'border-brand-ink/15 bg-white/80'
                                }`}
                              >
                                <div className="flex items-center justify-between mb-1">
                                  <div className="flex items-center gap-1">
                                    <span className="w-3 h-3 rounded-full border border-black/15" style={{ backgroundColor: preset.theme.primaryColor }} />
                                    <span className="w-3 h-3 rounded-full border border-black/15" style={{ backgroundColor: preset.theme.sidebarColor }} />
                                    <span className="w-3 h-3 rounded-full border border-black/15" style={{ backgroundColor: preset.theme.surfaceColor }} />
                                  </div>
                                  {selected && <Check className="w-3 h-3 text-brand-primary" />}
                                </div>
                                <span className="line-clamp-1">{lang === 'ar' ? preset.nameAr : preset.nameEn}</span>
                              </button>
                            );
                          })}
                        </div>
                        <div className="grid grid-cols-5 gap-2 text-[10px]">
                          {(
                            [
                              ['primaryColor', t('الأساسي', 'Primary')],
                              ['sidebarColor', t('الداكن/القائمة', 'Dark/Nav')],
                              ['surfaceColor', t('الخلفية', 'Surface')],
                              ['cardColor', t('البطاقة', 'Card')],
                              ['accentColor', t('التمييز', 'Accent')],
                            ] as const
                          ).map(([key, label]) => (
                            <label key={key} className="flex flex-col items-center gap-1 cursor-pointer">
                              <input
                                type="color"
                                value={bizTheme[key]}
                                onChange={(e) => setBizTheme({ ...bizTheme, presetId: 'custom', [key]: e.target.value.toUpperCase() })}
                                className="w-8 h-7 rounded cursor-pointer border border-brand-ink/20 bg-white"
                              />
                              <span className="text-brand-ink/75">{label}</span>
                            </label>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        <input
                          type="text"
                          required
                          value={bizMgrName}
                          onChange={(e) => setBizMgrName(e.target.value)}
                          placeholder={t('اسم مدير الحساب (Account Manager) *', 'Account Manager Name *')}
                          className="px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20"
                        />
                        <input
                          type="email"
                          required
                          dir="ltr"
                          value={bizMgrEmail}
                          onChange={(e) => setBizMgrEmail(e.target.value)}
                          placeholder="manager@brand.com *"
                          className="px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20"
                        />
                        <input
                          type="tel"
                          dir="ltr"
                          value={bizMgrPhone}
                          onChange={(e) => setBizMgrPhone(e.target.value)}
                          placeholder={t('هاتف المدير (اختياري)', 'Manager Phone')}
                          className="px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20 font-mono-tabular"
                        />
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={bizMgrPassword}
                          onChange={(e) => setBizMgrPassword(e.target.value)}
                          placeholder={t('كلمة المرور (6 أحرف+) *', 'Password (6+ chars) *')}
                          className="px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20"
                        />
                      </div>

                      {errorMsg && (
                        <p role="alert" className="text-sm text-[#9B2C2C] bg-[#9B2C2C]/10 px-3 py-2 rounded-lg">
                          {errorMsg}
                        </p>
                      )}

                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full py-2.5 px-5 rounded-xl bg-brand-primary text-brand-on-primary font-semibold hover:bg-brand-primary-deep transition-colors disabled:opacity-50"
                      >
                        {submitting ? t('جاري إنشاء الحساب...', 'Creating Workspace...') : t('إنشاء حساب المتجر والدخول', 'Create Business Workspace & Enter')}
                      </button>
                    </form>
                  )}

                  {/* TAB 4: CUSTOMER PORTAL REGISTER */}
                  {authTab === 'customer' && (
                    <form onSubmit={handleCustomerRegister} className="space-y-3.5">
                      <div className="flex items-center gap-2 text-brand-primary">
                        <UserPlus className="w-5 h-5" />
                        <h2 className="text-lg font-bold">
                          {t(`بوابة العملاء — ${displayAccountName}`, `Customer Portal — ${displayAccountName}`)}
                        </h2>
                      </div>
                      <div>
                        <label htmlFor="cust-name" className="block text-xs font-medium mb-1">
                          {t('الاسم الكامل', 'Full Name')}
                        </label>
                        <input
                          id="cust-name"
                          type="text"
                          required
                          value={custName}
                          onChange={(e) => setCustName(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20 text-sm"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="cust-phone" className="block text-xs font-medium mb-1">
                            {t('رقم الهاتف', 'Phone')}
                          </label>
                          <input
                            id="cust-phone"
                            type="tel"
                            required
                            dir="ltr"
                            value={custPhone}
                            onChange={(e) => setCustPhone(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20 text-sm"
                          />
                        </div>
                        <div>
                          <label htmlFor="cust-email" className="block text-xs font-medium mb-1">
                            {t('البريد الإلكتروني', 'Email')}
                          </label>
                          <input
                            id="cust-email"
                            type="email"
                            required
                            dir="ltr"
                            value={custEmail}
                            onChange={(e) => setCustEmail(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20 text-sm"
                          />
                        </div>
                      </div>
                      <div>
                        <label htmlFor="cust-pass" className="block text-xs font-medium mb-1">
                          {t('كلمة المرور', 'Password (min 6 chars)')}
                        </label>
                        <input
                          id="cust-pass"
                          type="password"
                          required
                          minLength={6}
                          value={custPassword}
                          onChange={(e) => setCustPassword(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg bg-white/90 border border-brand-ink/20 text-sm"
                        />
                      </div>

                      {errorMsg && (
                        <p role="alert" className="text-sm text-[#9B2C2C] bg-[#9B2C2C]/10 px-3 py-2 rounded-lg">
                          {errorMsg}
                        </p>
                      )}

                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full py-3 px-5 rounded-xl bg-brand-accent text-brand-on-accent font-semibold hover:bg-brand-accent/90 transition-colors"
                      >
                        {submitting ? t('جاري التسجيل...', 'Creating account...') : t('إنشاء حساب العميل', 'Register Customer Account')}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </main>

      <footer className="max-w-6xl w-full mx-auto pt-4 text-center text-xs text-brand-ink/65">
        <span>Severo · Multi-Brand POS & Account Platform · Egypt (EGP / Africa-Cairo)</span>
      </footer>
    </div>
  );
}
