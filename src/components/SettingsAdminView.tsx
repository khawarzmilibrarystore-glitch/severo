import React, { useCallback, useEffect, useState } from 'react';
import {
  Barcode,
  BookOpen,
  Briefcase,
  Check,
  DatabaseBackup,
  Download,
  Edit3,
  ImagePlus,
  Palette,
  Plus,
  RotateCcw,
  Settings,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DEFAULT_SCANNER_CONFIG, normalizeScannedBarcode, type ScannerConfig } from '../lib/barcodeEngine';
import { BRAND_THEME_PRESETS, DEFAULT_BRAND_THEME, type BrandThemeConfig } from '../lib/brandTheme';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSION_CATALOG, type Permission, type UserRole } from '../lib/rbac';
import { COMPETITORS, FEATURE_MATRIX, RESEARCH_DATE } from '../data/competitorResearch';
import type { AccountProfile, JobRoleRecord, Product, UserProfile } from '../types/pos';

type AdminTab = 'staff' | 'branding' | 'scanner' | 'business' | 'backups' | 'research';

export function SettingsAdminView() {
  const { lang, t, apiFetch, meta, account, setAccount, setPreviewTheme, refreshMeta, can, notify } = useApp();

  const defaultTab: AdminTab = can('employees.manage')
    ? 'staff'
    : can('branding.manage')
      ? 'branding'
      : can('settings.manage')
        ? 'scanner'
        : can('backups.manage') || can('audit.view')
          ? 'backups'
          : 'research';

  const [tab, setTab] = useState<AdminTab>(defaultTab);

  // Staff & Job Positions state
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [jobs, setJobs] = useState<JobRoleRecord[]>([]);
  const [showUserModal, setShowUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [userForm, setUserForm] = useState<{
    name: string;
    email: string;
    phone: string;
    password: string;
    role: Exclude<UserRole, 'customer'>;
    jobId: string;
    jobCode: string;
    jobTitleAr: string;
    jobTitleEn: string;
    maxDiscountPercent: number;
    permissions: Permission[];
    isActive: boolean;
  }>({
    name: '',
    email: '',
    phone: '',
    password: '',
    role: 'cashier',
    jobId: '',
    jobCode: '',
    jobTitleAr: 'كاشير مبيعات',
    jobTitleEn: 'POS Cashier',
    maxDiscountPercent: 10,
    permissions: [...DEFAULT_ROLE_PERMISSIONS.cashier],
    isActive: true,
  });

  // Job Position Modal state
  const [showJobModal, setShowJobModal] = useState(false);
  const [editingJob, setEditingJob] = useState<JobRoleRecord | null>(null);
  const [jobForm, setJobForm] = useState<{
    jobCode: string;
    titleAr: string;
    titleEn: string;
    baseRole: Exclude<UserRole, 'customer'>;
    maxDiscountPercent: number;
    permissions: Permission[];
    isActive: boolean;
  }>({
    jobCode: '',
    titleAr: '',
    titleEn: '',
    baseRole: 'cashier',
    maxDiscountPercent: 10,
    permissions: [...DEFAULT_ROLE_PERMISSIONS.cashier],
    isActive: true,
  });

  // Branding & Colors state
  const [brandForm, setBrandForm] = useState<{
    nameAr: string;
    nameEn: string;
    industry: string;
    taglineAr: string;
    taglineEn: string;
    logoUrl: string;
    theme: BrandThemeConfig;
  }>({
    nameAr: account?.nameAr || '',
    nameEn: account?.nameEn || '',
    industry: account?.industry || 'Retail',
    taglineAr: account?.taglineAr || '',
    taglineEn: account?.taglineEn || '',
    logoUrl: account?.logoUrl || '',
    theme: account?.theme || DEFAULT_BRAND_THEME,
  });
  const [savingBrand, setSavingBrand] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  // Scanner settings & tester
  const [scannerCfg, setScannerCfg] = useState<ScannerConfig>(meta?.settings.scanner ?? DEFAULT_SCANNER_CONFIG);
  const [testScanInput, setTestScanInput] = useState('');
  const [lastTestResult, setLastTestResult] = useState<{ code: string; productName?: string; found: boolean } | null>(null);

  // Business & receipt settings
  const [bizForm, setBizForm] = useState(meta?.settings.business);
  const [recForm, setRecForm] = useState(meta?.settings.receipt);
  const [stockPolicy, setStockPolicy] = useState(meta?.settings.stockPolicy);

  // Backups & Audit logs
  const [backups, setBackups] = useState<Array<{ id: string; filename: string; created_by: string; size_bytes: number; created_at: string }>>([]);
  const [auditLogs, setAuditLogs] = useState<Array<{ id: string; user_name: string; action: string; entity_type: string; created_at: string }>>([]);
  const [restoreTargetId, setRestoreTargetId] = useState<string | null>(null);
  const [restoreConfirmText, setRestoreConfirmText] = useState('');

  useEffect(() => {
    if (meta) {
      setScannerCfg(meta.settings.scanner);
      setBizForm(meta.settings.business);
      setRecForm(meta.settings.receipt);
      setStockPolicy(meta.settings.stockPolicy);
    }
  }, [meta]);

  useEffect(() => {
    if (account) {
      setBrandForm({
        nameAr: account.nameAr,
        nameEn: account.nameEn,
        industry: account.industry,
        taglineAr: account.taglineAr,
        taglineEn: account.taglineEn,
        logoUrl: account.logoUrl,
        theme: account.theme,
      });
    }
  }, [account]);

  const loadAdminData = useCallback(async () => {
    try {
      if (can('employees.manage')) {
        const [uRes, jRes] = await Promise.all([
          apiFetch<{ users: UserProfile[] }>('/api/users'),
          apiFetch<{ jobs: JobRoleRecord[] }>('/api/jobs'),
        ]);
        setUsers(uRes.users);
        setJobs(jRes.jobs);
      }
      if (can('backups.manage')) {
        const bRes = await apiFetch<{ backups: typeof backups }>('/api/backups');
        setBackups(bRes.backups);
      }
      if (can('audit.view')) {
        const aRes = await apiFetch<{ logs: typeof auditLogs }>('/api/audit-logs');
        setAuditLogs(aRes.logs);
      }
    } catch {
      // ignore permission errors on partial views
    }
  }, [apiFetch, can]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  function openCreateUserModal() {
    const defaultJob = jobs.find((j) => j.baseRole === 'cashier') || jobs[0];
    setEditingUser(null);
    setUserForm({
      name: '',
      email: '',
      phone: '',
      password: '',
      role: defaultJob ? defaultJob.baseRole : 'cashier',
      jobId: defaultJob ? defaultJob.id : '',
      jobCode: defaultJob ? `${defaultJob.jobCode}-${Math.floor(10 + Math.random() * 89)}` : '',
      jobTitleAr: defaultJob ? defaultJob.titleAr : 'كاشير مبيعات',
      jobTitleEn: defaultJob ? defaultJob.titleEn : 'POS Cashier',
      maxDiscountPercent: defaultJob ? defaultJob.maxDiscountPercent : 10,
      permissions: defaultJob ? ([...defaultJob.permissions] as Permission[]) : [...DEFAULT_ROLE_PERMISSIONS.cashier],
      isActive: true,
    });
    setShowUserModal(true);
  }

  function openEditUserModal(u: UserProfile) {
    setEditingUser(u);
    setUserForm({
      name: u.name,
      email: u.email,
      phone: u.phone || '',
      password: '',
      role: (u.role === 'customer' ? 'cashier' : u.role) as Exclude<UserRole, 'customer'>,
      jobId: u.jobId || '',
      jobCode: u.jobCode || '',
      jobTitleAr: u.jobTitleAr || '',
      jobTitleEn: u.jobTitleEn || '',
      maxDiscountPercent: u.maxDiscountPercent ?? 10,
      permissions: [...(u.permissions as Permission[])],
      isActive: u.isActive,
    });
    setShowUserModal(true);
  }

  async function handleSaveUser(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingUser) {
        await apiFetch(`/api/users/${editingUser.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            name: userForm.name,
            phone: userForm.phone,
            role: userForm.role,
            jobId: userForm.jobId || null,
            jobCode: userForm.jobCode,
            jobTitleAr: userForm.jobTitleAr,
            jobTitleEn: userForm.jobTitleEn,
            maxDiscountPercent: userForm.maxDiscountPercent,
            permissions: userForm.permissions,
            isActive: userForm.isActive,
            ...(userForm.password.trim().length >= 6 ? { password: userForm.password.trim() } : {}),
          }),
        });
        notify('success', t('تم تحديث بيانات الموظف والوظيفة والصلاحيات', 'Employee Job ID and permissions updated'));
      } else {
        await apiFetch('/api/users', {
          method: 'POST',
          body: JSON.stringify(userForm),
        });
        notify('success', t('تم إنشاء حساب الموظف وصلاحياته بنجاح', 'Staff account created with Job ID and permissions'));
      }
      setShowUserModal(false);
      await loadAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save user');
    }
  }

  function openCreateJobModal() {
    setEditingJob(null);
    const prefix = (account?.code || 'SV').replace(/^ACC-/, '').slice(0, 4);
    setJobForm({
      jobCode: `JOB-${prefix}-STF`,
      titleAr: '',
      titleEn: '',
      baseRole: 'cashier',
      maxDiscountPercent: 10,
      permissions: [...DEFAULT_ROLE_PERMISSIONS.cashier],
      isActive: true,
    });
    setShowJobModal(true);
  }

  function openEditJobModal(j: JobRoleRecord) {
    setEditingJob(j);
    setJobForm({
      jobCode: j.jobCode,
      titleAr: j.titleAr,
      titleEn: j.titleEn,
      baseRole: j.baseRole,
      maxDiscountPercent: j.maxDiscountPercent,
      permissions: [...(j.permissions as Permission[])],
      isActive: j.isActive,
    });
    setShowJobModal(true);
  }

  async function handleSaveJob(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingJob) {
        await apiFetch(`/api/jobs/${editingJob.id}`, {
          method: 'PUT',
          body: JSON.stringify(jobForm),
        });
        notify('success', t('تم تحديث الوظيفة ومعرف الدخول (Job ID)', 'Job position and ID updated'));
      } else {
        await apiFetch('/api/jobs', {
          method: 'POST',
          body: JSON.stringify(jobForm),
        });
        notify('success', t('تمت إضافة الوظيفة الجديدة', 'Job position created'));
      }
      setShowJobModal(false);
      await loadAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save job');
    }
  }

  async function handleDeleteJob(j: JobRoleRecord) {
    try {
      await apiFetch(`/api/jobs/${j.id}`, { method: 'DELETE' });
      notify('info', t('تم حذف الوظيفة', 'Job position deleted'));
      await loadAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed');
    }
  }

  async function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      notify('error', t('حجم الشعار يجب أن يكون أقل من 3 ميجابايت', 'Logo size must be under 3 MB'));
      e.target.value = '';
      return;
    }
    setUploadingLogo(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch<{ imageUrl: string }>('/api/uploads/product-image', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      });
      setBrandForm((prev) => ({ ...prev, logoUrl: res.imageUrl }));
      notify('success', t('تم رفع شعار البراند بنجاح', 'Brand logo uploaded'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Logo upload failed');
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  }

  function updateBrandThemeColor(key: keyof BrandThemeConfig, val: string) {
    const nextTheme: BrandThemeConfig = {
      ...brandForm.theme,
      presetId: 'custom',
      [key]: val.toUpperCase(),
    };
    setBrandForm((prev) => ({ ...prev, theme: nextTheme }));
    setPreviewTheme(nextTheme);
  }

  function applyBrandPreset(theme: BrandThemeConfig) {
    const cloned = { ...theme };
    setBrandForm((prev) => ({ ...prev, theme: cloned }));
    setPreviewTheme(cloned);
  }

  async function handleSaveBranding(e: React.FormEvent) {
    e.preventDefault();
    setSavingBrand(true);
    try {
      const res = await apiFetch<{ account: AccountProfile }>('/api/account/branding', {
        method: 'PUT',
        body: JSON.stringify(brandForm),
      });
      setAccount(res.account);
      setPreviewTheme(null);
      await refreshMeta();
      notify('success', t('تم حفظ ألوان وهوية البراند وتطبيقها فوراً', 'Brand colors and identity saved'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save branding');
    } finally {
      setSavingBrand(false);
    }
  }

  async function handleSaveScanner() {
    try {
      await apiFetch('/api/settings/scanner', { method: 'PUT', body: JSON.stringify(scannerCfg) });
      await refreshMeta();
      notify('success', t('تم حفظ إعدادات قارئ الباركود', 'Barcode scanner settings saved'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Save failed');
    }
  }

  async function handleTestScan(e: React.FormEvent) {
    e.preventDefault();
    const normalized = normalizeScannedBarcode(testScanInput, scannerCfg.stripPrefix);
    setTestScanInput('');
    if (!normalized) return;
    try {
      const res = await apiFetch<{ product: Product }>(`/api/products/barcode/${encodeURIComponent(normalized)}`);
      setLastTestResult({
        code: normalized,
        found: true,
        productName: lang === 'ar' ? res.product.name_ar : res.product.name_en,
      });
    } catch {
      setLastTestResult({ code: normalized, found: false });
    }
  }

  async function handleSaveBusinessAndReceipt(e: React.FormEvent) {
    e.preventDefault();
    try {
      await Promise.all([
        apiFetch('/api/settings/business', { method: 'PUT', body: JSON.stringify(bizForm) }),
        apiFetch('/api/settings/receipt', { method: 'PUT', body: JSON.stringify(recForm) }),
        apiFetch('/api/settings/stockPolicy', { method: 'PUT', body: JSON.stringify(stockPolicy) }),
      ]);
      await refreshMeta();
      notify('success', t('تم حفظ إعدادات النشاط والضرائب والفواتير', 'Business, tax, and receipt settings saved'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Save failed');
    }
  }

  async function handleCreateBackup() {
    try {
      await apiFetch('/api/backups', { method: 'POST' });
      notify('success', t('تم إنشاء نسخة احتياطية كاملة بنجاح', 'Full backup snapshot created'));
      await loadAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Backup failed');
    }
  }

  async function handleRestoreBackup(e: React.FormEvent) {
    e.preventDefault();
    if (!restoreTargetId) return;
    try {
      await apiFetch(`/api/backups/${restoreTargetId}/restore`, {
        method: 'POST',
        body: JSON.stringify({ confirm: restoreConfirmText }),
      });
      setRestoreTargetId(null);
      setRestoreConfirmText('');
      notify('success', t('تمت استعادة النسخة الاحتياطية بنجاح', 'Backup restored successfully'));
      await refreshMeta();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Restore failed');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-ink">
            {t('الإدارة، الألوان، الوظائف والأجهزة', 'Account Manager, Brand & Staff Controls')}
          </h1>
          <p className="text-sm text-brand-ink/70">
            {t(
              'إدارة الوظائف ومعرفات الـ ID، صلاحيات الموظفين، ألوان البراند المنفصلة، الباركود، والنسخ الاحتياطي',
              'Manage Job IDs, employee permissions, custom brand colors, scanner hardware, and backups',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-brand-ink/10">
          {can('employees.manage') && (
            <button
              type="button"
              onClick={() => setTab('staff')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                tab === 'staff' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>{t('الموظفون والوظائف', 'Staff & Job IDs')}</span>
            </button>
          )}
          {can('branding.manage') && (
            <button
              type="button"
              onClick={() => setTab('branding')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                tab === 'branding' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              <span>{t('ألوان وهوية البراند', 'Brand Colors')}</span>
            </button>
          )}
          {can('settings.manage') && (
            <>
              <button
                type="button"
                onClick={() => setTab('scanner')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                  tab === 'scanner' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
                }`}
              >
                <Barcode className="w-3.5 h-3.5" />
                <span>{t('قارئ الباركود', 'Scanner')}</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('business')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                  tab === 'business' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
                }`}
              >
                <Settings className="w-3.5 h-3.5" />
                <span>{t('النشاط والفواتير', 'Business & Tax')}</span>
              </button>
            </>
          )}
          {(can('backups.manage') || can('audit.view')) && (
            <button
              type="button"
              onClick={() => setTab('backups')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                tab === 'backups' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
              }`}
            >
              <DatabaseBackup className="w-3.5 h-3.5" />
              <span>{t('النسخ والتدقيق', 'Backups & Audit')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('research')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
              tab === 'research' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>{t('دراسة السوق', 'Market Matrix')}</span>
          </button>
        </div>
      </div>

      {/* TAB 1: STAFF, JOB POSITIONS & PERMISSIONS */}
      {tab === 'staff' && can('employees.manage') && (
        <div className="space-y-6">
          {/* Job Positions & Job IDs Manager */}
          <div className="glass-parchment rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-brand-primary flex items-center gap-2">
                  <Briefcase className="w-4 h-4" />
                  <span>{t('الوظائف ومعرفات الدخول (Job Positions & Job IDs)', 'Job Positions & Login IDs')}</span>
                </h2>
                <p className="text-xs text-brand-ink/70 mt-0.5">
                  {t(
                    'عرّف المسمى الوظيفي والـ ID الخاص بكل وظيفة وصلاحياتها الافتراضية، وخصصها لموظفي هذا الحساب.',
                    'Define Job Titles, unique Job IDs, and default permissions for roles inside this account.',
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateJobModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-accent text-brand-on-accent text-xs font-semibold"
              >
                <Plus className="w-4 h-4" />
                <span>{t('إضافة وظيفة و ID جديد', 'Add Job Position')}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {jobs.map((j) => (
                <div key={j.id} className="p-3.5 rounded-xl bg-white/80 border border-brand-ink/15 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span dir="ltr" className="inline-block px-2 py-0.5 rounded bg-brand-primary text-brand-on-primary font-mono-tabular text-[11px] font-bold">
                        {j.jobCode}
                      </span>
                      <h3 className="font-bold text-sm text-brand-ink mt-1 truncate">
                        {lang === 'ar' ? j.titleAr : j.titleEn}
                      </h3>
                      <p className="text-[11px] text-brand-ink/60 truncate">
                        {lang === 'ar' ? j.titleEn : j.titleAr} · {j.baseRole}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditJobModal(j)}
                        aria-label={`Edit job ${j.jobCode}`}
                        className="p-1.5 rounded-lg hover:bg-brand-primary/10 text-brand-primary"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {j.baseRole !== 'owner' && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteJob(j)}
                          aria-label={`Delete job ${j.jobCode}`}
                          className="p-1.5 rounded-lg hover:bg-[#9B2C2C]/10 text-[#9B2C2C]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-brand-ink/75 pt-1 border-t border-brand-ink/10">
                    <span>{t('الصلاحيات:', 'Perms:')} {j.permissions.length}</span>
                    <span>{t('الخصم:', 'Disc:')} {j.maxDiscountPercent}%</span>
                    <span>{t('الموظفون:', 'Staff:')} {j.staffCount ?? 0}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Staff Accounts Table */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-brand-ink">{t('حسابات الموظفين والمسؤولين', 'Employees & Account Managers')}</h2>
              <button
                type="button"
                onClick={openCreateUserModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-primary text-brand-on-primary text-xs font-semibold"
              >
                <Plus className="w-4 h-4" />
                <span>{t('إضافة موظف بـ ID وظيفة', 'Add Employee with Job ID')}</span>
              </button>
            </div>

            <div className="glass-parchment rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-brand-primary/8 border-b border-brand-ink/10 text-xs text-brand-ink/75">
                      <th className="py-3 px-4 text-start">{t('الاسم / البريد', 'Name / Email')}</th>
                      <th className="py-3 px-3 text-start">{t('المسمى الوظيفي والـ ID', 'Job Title & Job ID')}</th>
                      <th className="py-3 px-3 text-start">{t('الصلاحية الأساسية', 'Base Role')}</th>
                      <th className="py-3 px-3 text-end">{t('حد الخصم', 'Max Disc')}</th>
                      <th className="py-3 px-3 text-end">{t('الصلاحيات', 'Perms')}</th>
                      <th className="py-3 px-4 text-end">{t('تعديل والحالة', 'Edit & Status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-brand-ink/10">
                    {users.map((u) => (
                      <tr key={u.id} className="hover:bg-white/40">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-brand-ink">{u.name}</p>
                          <p dir="ltr" className="text-xs font-mono-tabular text-brand-ink/65 text-start">{u.email}</p>
                        </td>
                        <td className="py-3 px-3 text-xs">
                          <p className="font-semibold text-brand-ink">
                            {(lang === 'ar' ? u.jobTitleAr : u.jobTitleEn) || u.role}
                          </p>
                          {u.jobCode && (
                            <span dir="ltr" className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-brand-primary/10 text-brand-primary font-mono-tabular text-[11px] font-bold">
                              {u.jobCode}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-xs font-semibold text-brand-primary">
                          {u.role} {u.isProtectedOwner ? `(${t('مدير رئيسي', 'Main Mgr')})` : ''}
                        </td>
                        <td className="py-3 px-3 text-end font-mono-tabular text-xs">{u.maxDiscountPercent}%</td>
                        <td className="py-3 px-3 text-end font-mono-tabular text-xs">{u.permissions.length}</td>
                        <td className="py-3 px-4 text-end">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditUserModal(u)}
                              aria-label={`Edit employee ${u.name}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-primary/10 text-brand-primary text-xs font-semibold hover:bg-brand-primary hover:text-brand-on-primary transition-colors"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>{t('تعديل', 'Edit')}</span>
                            </button>
                            {u.isProtectedOwner ? (
                              <span className="text-xs text-brand-primary font-medium">{t('نشط', 'Active')}</span>
                            ) : (
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiFetch(`/api/users/${u.id}`, {
                                    method: 'PUT',
                                    body: JSON.stringify({ isActive: !u.isActive }),
                                  });
                                  await loadAdminData();
                                }}
                                className={`text-xs font-semibold ${u.isActive ? 'text-brand-primary' : 'text-[#9B2C2C]'}`}
                              >
                                {u.isActive ? t('تعطيل', 'Disable') : t('تفعيل', 'Enable')}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BRANDING & CUSTOM COLORS */}
      {tab === 'branding' && can('branding.manage') && (
        <form onSubmit={handleSaveBranding} className="space-y-6">
          <div className="glass-parchment rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-brand-primary flex items-center gap-2">
                  <Palette className="w-5 h-5" />
                  <span>{t('ألوان وهوية البراند المنفصلة داخل Severo', 'Per-Brand Visual Identity & Color System')}</span>
                </h2>
                <p className="text-xs text-brand-ink/75 mt-1">
                  {t(
                    'اختر الألوان المخصصة لنشاطك (مثل ألوان الخوارزمي العنابية أو ألوان دكتور فون الأزرق والأسود والأبيض)، وتُطبق المعاينة فورياً على النظام بالكامل.',
                    'Choose preset or custom hex colors for your business brand. Live preview updates the entire Severo POS workspace instantly.',
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (account) {
                    setBrandForm({
                      nameAr: account.nameAr,
                      nameEn: account.nameEn,
                      industry: account.industry,
                      taglineAr: account.taglineAr,
                      taglineEn: account.taglineEn,
                      logoUrl: account.logoUrl,
                      theme: account.theme,
                    });
                    setPreviewTheme(null);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-white/80 border border-brand-ink/15 text-xs font-semibold text-brand-ink"
              >
                {t('استعادة المحفوظ', 'Reset to Saved')}
              </button>
            </div>

            {/* Preset Palettes */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-brand-ink">
                {t('قوالب الألوان الجاهزة للبراندات', 'Ready Brand Color Palettes')}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {BRAND_THEME_PRESETS.map((preset) => {
                  const selected = brandForm.theme.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyBrandPreset(preset.theme)}
                      className={`p-3 rounded-xl border text-start transition-all space-y-2 ${
                        selected
                          ? 'border-brand-primary bg-brand-primary/10 shadow-sm'
                          : 'border-brand-ink/15 bg-white/80 hover:border-brand-primary/40'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span className="w-4 h-4 rounded-full border border-black/15" style={{ backgroundColor: preset.theme.primaryColor }} />
                          <span className="w-4 h-4 rounded-full border border-black/15" style={{ backgroundColor: preset.theme.sidebarColor }} />
                          <span className="w-4 h-4 rounded-full border border-black/15" style={{ backgroundColor: preset.theme.surfaceColor }} />
                          <span className="w-4 h-4 rounded-full border border-black/15" style={{ backgroundColor: preset.theme.accentColor }} />
                        </div>
                        {selected && <Check className="w-4 h-4 text-brand-primary" />}
                      </div>
                      <p className="text-xs font-bold text-brand-ink">{lang === 'ar' ? preset.nameAr : preset.nameEn}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Color Pickers */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              {(
                [
                  ['primaryColor', t('اللون الرئيسي (الأزرار)', 'Primary Color')],
                  ['sidebarColor', t('لون القائمة الجانبية / الداكن', 'Sidebar / Dark')],
                  ['surfaceColor', t('لون الخلفية العامة', 'Surface Background')],
                  ['cardColor', t('لون البطاقات', 'Card Surface')],
                  ['accentColor', t('لون التمييز الثانوي', 'Accent Color')],
                  ['secondaryColor', t('لون الحدود والتدرجات', 'Secondary Trim')],
                  ['inkColor', t('لون النصوص الأساسية', 'Primary Text Ink')],
                  ['mutedColor', t('لون التفاصيل الهادئة', 'Muted Tone')],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="p-2.5 rounded-xl bg-white/80 border border-brand-ink/15 space-y-1.5">
                  <label className="block font-semibold text-brand-ink/85">{label}</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={brandForm.theme[key]}
                      onChange={(e) => updateBrandThemeColor(key, e.target.value)}
                      className="w-9 h-8 rounded cursor-pointer border border-brand-ink/20 bg-white shrink-0"
                    />
                    <input
                      type="text"
                      dir="ltr"
                      value={brandForm.theme[key]}
                      onChange={(e) => updateBrandThemeColor(key, e.target.value)}
                      className="w-full px-2 py-1 rounded bg-white border border-brand-ink/15 font-mono-tabular text-xs"
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Business Brand Name, Logo & Tagline */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-brand-ink/10 text-sm">
              <div>
                <label className="block text-xs font-medium mb-1">{t('اسم البراند بالعربية *', 'Brand Name (AR) *')}</label>
                <input
                  type="text"
                  required
                  value={brandForm.nameAr}
                  onChange={(e) => setBrandForm({ ...brandForm, nameAr: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('اسم البراند بالإنجليزية *', 'Brand Name (EN) *')}</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={brandForm.nameEn}
                  onChange={(e) => setBrandForm({ ...brandForm, nameEn: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('مجال النشاط', 'Industry')}</label>
                <input
                  type="text"
                  value={brandForm.industry}
                  onChange={(e) => setBrandForm({ ...brandForm, industry: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('شعار البراند (Logo)', 'Brand Logo')}</label>
                <div className="flex items-center gap-2">
                  {brandForm.logoUrl && (
                    <img src={brandForm.logoUrl} alt="Logo" className="w-9 h-9 rounded-lg object-cover border border-brand-ink/15 bg-white" />
                  )}
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-brand-primary/10 text-brand-primary text-xs font-semibold cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>{uploadingLogo ? t('جاري الرفع...', 'Uploading...') : t('رفع شعار', 'Upload Logo')}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={brandForm.logoUrl}
                    onChange={(e) => setBrandForm({ ...brandForm, logoUrl: e.target.value })}
                    placeholder="https://... or /uploads/..."
                    className="flex-1 px-2.5 py-2 rounded-lg bg-white border border-brand-ink/20 text-xs font-mono-tabular"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('الوصف التعريفي بالعربية', 'Tagline (AR)')}</label>
                <input
                  type="text"
                  value={brandForm.taglineAr}
                  onChange={(e) => setBrandForm({ ...brandForm, taglineAr: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('الوصف التعريفي بالإنجليزية', 'Tagline (EN)')}</label>
                <input
                  type="text"
                  dir="ltr"
                  value={brandForm.taglineEn}
                  onChange={(e) => setBrandForm({ ...brandForm, taglineEn: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-xs"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingBrand}
              className="px-6 py-2.5 rounded-xl bg-brand-primary text-brand-on-primary text-sm font-semibold hover:bg-brand-primary-deep disabled:opacity-50"
            >
              {savingBrand ? t('جاري الحفظ...', 'Saving...') : t('حفظ وتطبيق ألوان وهوية البراند', 'Save & Apply Brand Identity')}
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: BARCODE SCANNER SETTINGS & DIAGNOSTICS */}
      {tab === 'scanner' && can('settings.manage') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 glass-parchment rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-brand-primary">{t('إعدادات قارئ الباركود (Barcode Scanner Settings)', 'Barcode Scanner Settings')}</h2>
            <p className="text-xs text-brand-ink/80 leading-relaxed">
              {t(
                'معظم أجهزة قارئ الباركود USB و Bluetooth HID تعمل كلوحة مفاتيح (Keyboard-Wedge) وترسل الرمز متبوعًا بمفتاح Enter تلقائيًا دون الحاجة لتعريفات خاصة. الأجهزة التسلسلية (Serial/COM) تتطلب إذن Web Serial أو تعريف الشركة المصنعة.',
                'Most USB and Bluetooth HID barcode scanners operate as standard keyboard-wedge devices sending digits followed by Enter without proprietary SDKs. Serial/COM devices require vendor drivers or Web Serial permissions.',
              )}
            </p>

            <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={scannerCfg.enabled}
                onChange={(e) => setScannerCfg({ ...scannerCfg, enabled: e.target.checked })}
                className="accent-brand-primary"
              />
              <span>{t('تفعيل قارئ الباركود في شاشة الكاشير', 'Enable Barcode Scanner in POS')}</span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium mb-1">{t('مفتاح الإنهاء (Suffix)', 'Auto-Submit Suffix Key')}</label>
                <select
                  value={scannerCfg.suffixKey}
                  onChange={(e) => setScannerCfg({ ...scannerCfg, suffixKey: e.target.value as ScannerConfig['suffixKey'] })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                >
                  <option value="Enter">Enter (Recommended)</option>
                  <option value="Tab">Tab</option>
                  <option value="None">{t('يدوي بدون مفتاح إنهاء', 'Manual Submit')}</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">{t('تكرار مسح نفس الصنف', 'Duplicate Scan Behavior')}</label>
                <select
                  value={scannerCfg.duplicateBehavior}
                  onChange={(e) =>
                    setScannerCfg({ ...scannerCfg, duplicateBehavior: e.target.value as ScannerConfig['duplicateBehavior'] })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                >
                  <option value="increment">{t('زيادة الكمية تلقائيًا', 'Increment Quantity')}</option>
                  <option value="new_line">{t('إضافة سطر منفصل', 'Add New Line')}</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">{t('إزالة بادئة (Prefix Strip)', 'Strip Prefix (Optional)')}</label>
                <input
                  type="text"
                  dir="ltr"
                  value={scannerCfg.stripPrefix}
                  onChange={(e) => setScannerCfg({ ...scannerCfg, stripPrefix: e.target.value })}
                  placeholder="]C1"
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">{t('مهلة اكتشاف المسح (مللي ثانية)', 'Scan Timeout (ms)')}</label>
                <input
                  type="number"
                  min="40"
                  max="500"
                  value={scannerCfg.scanTimeoutMs}
                  onChange={(e) => setScannerCfg({ ...scannerCfg, scanTimeoutMs: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={scannerCfg.playSoundOnScan}
                onChange={(e) => setScannerCfg({ ...scannerCfg, playSoundOnScan: e.target.checked })}
                className="accent-brand-primary"
              />
              <span>{t('تشغيل صوت تأكيد عند المسح', 'Play confirmation beep on scan')}</span>
            </label>

            <button
              type="button"
              onClick={() => void handleSaveScanner()}
              className="px-5 py-2.5 rounded-xl bg-brand-primary text-brand-on-primary text-xs font-semibold"
            >
              {t('حفظ إعدادات الماسح', 'Save Scanner Settings')}
            </button>
          </div>

          <div className="lg:col-span-6 glass-parchment rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-brand-primary">{t('اختبار قارئ الباركود المباشر', 'Live Barcode Scanner Tester')}</h2>
            <form onSubmit={handleTestScan} className="flex gap-2">
              <input
                type="text"
                dir="ltr"
                value={testScanInput}
                onChange={(e) => setTestScanInput(e.target.value)}
                placeholder={t('انقر هنا وامسح أي باركود للاختبار...', 'Focus here and scan any barcode to test...')}
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-white border border-brand-ink/20 font-mono-tabular text-sm"
              />
              <button type="submit" className="px-4 py-2.5 rounded-xl bg-brand-accent text-brand-on-accent text-xs font-semibold">
                {t('اختبار', 'Test')}
              </button>
            </form>

            {lastTestResult && (
              <div className="p-4 rounded-xl bg-white/80 border border-brand-ink/15 space-y-1 text-sm">
                <p className="text-xs text-brand-ink/65">{t('آخر باركود مقروء:', 'Last Scanned Barcode:')}</p>
                <p className="font-mono-tabular font-bold text-brand-primary">{lastTestResult.code}</p>
                <p className="text-xs pt-1">
                  {lastTestResult.found
                    ? `${t('تم العثور على المنتج:', 'Product Found:')} ${lastTestResult.productName}`
                    : t('الباركود مقروء بنجاح لكنه غير مسجل في الكتالوج', 'Barcode read cleanly, but not registered in catalog yet')}
                </p>
              </div>
            )}

            <div className="p-4 rounded-xl bg-brand-surface-light/90 border border-brand-secondary/25 text-xs space-y-1.5 text-brand-ink/85">
              <p className="font-bold text-brand-primary">{t('دليل استكشاف الأعطال', 'Scanner Troubleshooting Guide')}</p>
              <p>• {t('تأكد أن الماسح مضبوط على وضع USB HID Keyboard وليس Virtual COM.', 'Ensure scanner is in USB HID Keyboard mode (not Virtual COM).')}</p>
              <p>• {t('فعّل إرسال Enter Suffix من كتيب برمجة الماسح (Add CR/Enter Suffix).', 'Enable Enter/CR suffix in your scanner programming sheet.')}</p>
              <p>• {t('تأكد أن لغة لوحة المفاتيح على نظام التشغيل تدعم الأرقام الإنجليزية القياسية.', 'Keep OS keyboard digits in standard ASCII/Latin mode.')}</p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: BUSINESS, TAX, RECEIPT & STOCK POLICY */}
      {tab === 'business' && can('settings.manage') && bizForm && recForm && stockPolicy && (
        <form onSubmit={handleSaveBusinessAndReceipt} className="glass-parchment rounded-2xl p-6 space-y-5">
          <h2 className="text-lg font-bold text-brand-primary">{t('إعدادات النشاط، الضرائب، والفواتير', 'Business, Tax & Receipt Configuration')}</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div>
              <label className="block text-xs font-medium mb-1">{t('اسم النشاط بالعربية', 'Business Name (AR)')}</label>
              <input
                type="text"
                value={bizForm.nameAr}
                onChange={(e) => setBizForm({ ...bizForm, nameAr: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t('اسم النشاط بالإنجليزية', 'Business Name (EN)')}</label>
              <input
                type="text"
                dir="ltr"
                value={bizForm.nameEn}
                onChange={(e) => setBizForm({ ...bizForm, nameEn: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t('العنوان في الفاتورة', 'Branch Address')}</label>
              <input
                type="text"
                value={bizForm.branchAddress}
                onChange={(e) => setBizForm({ ...bizForm, branchAddress: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t('رقم التسجيل الضريبي (اختياري)', 'Tax Registration No. (Optional)')}</label>
              <input
                type="text"
                dir="ltr"
                value={bizForm.taxRegistrationNumber}
                onChange={(e) => setBizForm({ ...bizForm, taxRegistrationNumber: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t('مقاس الطباعة الافتراضي', 'Default Receipt Paper Size')}</label>
              <select
                value={recForm.defaultPaperSize}
                onChange={(e) => setRecForm({ ...recForm, defaultPaperSize: e.target.value as '58mm' | '80mm' | 'a4' })}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
              >
                <option value="58mm">58mm Thermal</option>
                <option value="80mm">80mm Thermal</option>
                <option value="a4">A4 Invoice</option>
              </select>
            </div>
            <div className="flex flex-col justify-center gap-2 pt-2">
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={stockPolicy.allowNegativeStock}
                  onChange={(e) => setStockPolicy({ ...stockPolicy, allowNegativeStock: e.target.checked })}
                  className="accent-brand-primary"
                />
                <span>{t('السماح بالبيع عند نفاد المخزون (مخزون سالب)', 'Allow Negative Stock Sales')}</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={recForm.isLegalTaxInvoice}
                  onChange={(e) => setRecForm({ ...recForm, isLegalTaxInvoice: e.target.checked })}
                  className="accent-brand-primary"
                />
                <span>{t('تفعيل ترويسة الفاتورة الضريبية (عند استيفاء الربط الضريبي)', 'Label Receipts as Tax Invoices')}</span>
              </label>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {t('كسب الكازيونات لكل 1 ج.م مشتريات (كوين/جنيه)', 'Kazionat Coins Earned per 1 EGP')}
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={bizForm.coinsEarnedPerEgp ?? 50}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  setBizForm({ ...bizForm, coinsEarnedPerEgp: val, loyaltyPointsPerEgp: val });
                }}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                {t('سعر التحويل: كم كوين يساوي 1.00 ج.م؟', 'Conversion Rate: Coins per 1.00 EGP')}
              </label>
              <input
                type="number"
                min="1"
                step="10"
                value={bizForm.coinsPerOneEgp ?? 1000}
                onChange={(e) => setBizForm({ ...bizForm, coinsPerOneEgp: Math.max(1, Number(e.target.value) || 1000) })}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-brand-surface-light border border-brand-secondary/30 text-xs text-brand-ink/85">
            {t(
              `مثال توضيحي: عند شراء عميل بمبلغ 100 ج.م يكسب ${(100 * (bizForm.coinsEarnedPerEgp ?? 50)).toLocaleString()} كوين، ويمكنه استبدال كل ${(bizForm.coinsPerOneEgp ?? 1000).toLocaleString()} كوين بمبلغ 1.00 ج.م عند الدفع.`,
              `Preview: A 100 EGP purchase earns ${(100 * (bizForm.coinsEarnedPerEgp ?? 50)).toLocaleString()} Coins, and every ${(bizForm.coinsPerOneEgp ?? 1000).toLocaleString()} Coins equals 1.00 EGP at checkout.`,
            )}
          </div>

          <button type="submit" className="px-6 py-2.5 rounded-xl bg-brand-primary text-brand-on-primary text-sm font-semibold">
            {t('حفظ الإعدادات', 'Save Configuration')}
          </button>
        </form>
      )}

      {/* TAB 5: BACKUPS & AUDIT TRAIL */}
      {tab === 'backups' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {can('backups.manage') && (
            <div className="lg:col-span-5 glass-parchment rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-brand-primary">{t('النسخ الاحتياطي والاستعادة', 'Backups & Recovery')}</h2>
                <button
                  type="button"
                  onClick={() => void handleCreateBackup()}
                  className="px-3.5 py-2 rounded-xl bg-brand-primary text-brand-on-primary text-xs font-semibold"
                >
                  + {t('إنشاء نسخة الآن', 'Create Backup')}
                </button>
              </div>
              <p className="text-xs text-brand-ink/70">
                {t('يتم حفظ نسخة كاملة من المنتجات والعملاء والمبيعات والإعدادات مع إمكانية التنزيل أو الاستعادة المحمية.', 'Manual snapshots capture catalog, customers, sales, and settings with validated restore confirmation.')}
              </p>

              <div className="space-y-2 max-h-72 overflow-y-auto">
                {backups.map((b) => (
                  <div key={b.id} className="p-3 rounded-xl bg-white/80 border border-brand-ink/10 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-mono-tabular font-semibold truncate">{b.filename}</p>
                      <p className="text-brand-ink/65">
                        {(b.size_bytes / 1024).toFixed(1)} KB · {new Date(b.created_at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-EG')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const payload = await apiFetch<unknown>(`/api/backups/${b.id}/download`);
                            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = b.filename;
                            a.click();
                            URL.revokeObjectURL(url);
                          } catch (err) {
                            notify('error', err instanceof Error ? err.message : 'Download failed');
                          }
                        }}
                        className="p-1.5 rounded-lg hover:bg-brand-primary/10 text-brand-primary"
                        aria-label={`Download ${b.filename}`}
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRestoreTargetId(b.id)}
                        className="p-1.5 rounded-lg hover:bg-brand-accent/15 text-brand-accent"
                        aria-label={`Restore ${b.filename}`}
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {can('audit.view') && (
            <div className="lg:col-span-7 glass-parchment rounded-2xl p-5 space-y-3">
              <h2 className="font-bold text-brand-ink flex items-center gap-2">
                <Shield className="w-4 h-4 text-brand-primary" />
                <span>{t('سجل التدقيق الأمني والعمليات', 'Security & Operations Audit Log')}</span>
              </h2>
              <div className="max-h-80 overflow-y-auto divide-y divide-brand-ink/10 text-xs">
                {auditLogs.map((log) => (
                  <div key={log.id} className="py-2 flex items-center justify-between gap-3">
                    <div>
                      <span className="font-semibold text-brand-primary">{log.action}</span>
                      <span className="mx-1.5 text-brand-ink/40">·</span>
                      <span>{log.user_name}</span>
                      <span className="mx-1.5 text-brand-ink/40">·</span>
                      <span className="font-mono-tabular text-brand-ink/65">{log.entity_type}</span>
                    </div>
                    <span className="font-mono-tabular text-brand-ink/65 shrink-0">
                      {new Date(log.created_at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-EG')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 6: COMPETITOR RESEARCH & SEVERO MATRIX */}
      {tab === 'research' && (
        <div className="space-y-6">
          <div className="glass-parchment rounded-2xl p-6 space-y-3">
            <h2 className="text-lg font-bold text-brand-primary">
              {t('المرحلة 1 — دراسة المنافسين والسوق المصري', 'Phase 1 — Verified Competitor Research & Egyptian Retail Fit')}
            </h2>
            <p className="text-xs text-brand-ink/75">
              {t(`تاريخ المراجعة والتحقق: ${RESEARCH_DATE}`, `Verified Research Date: ${RESEARCH_DATE}`)}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              {COMPETITORS.map((c) => (
                <div key={c.name} className="p-4 rounded-xl bg-white/75 border border-brand-ink/10 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-sm text-brand-primary">{c.name}</h3>
                    <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="text-brand-accent underline">
                      {t('المصدر', 'Source')}
                    </a>
                  </div>
                  <p className="text-brand-ink/75">{c.pricingVerified}</p>
                  <p className="text-brand-ink">{c.egpNotes}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-parchment rounded-2xl p-5 overflow-x-auto">
            <h3 className="font-bold text-brand-ink mb-3">{t('مصفوفة مقارنة المزايا', 'Feature Comparison Matrix')}</h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-brand-ink/15 text-brand-ink/75">
                  <th className="py-2 text-start">{t('الميزة', 'Feature')}</th>
                  <th className="py-2 text-center">Square</th>
                  <th className="py-2 text-center">Shopify</th>
                  <th className="py-2 text-center">Lightspeed</th>
                  <th className="py-2 text-center">Loyverse</th>
                  <th className="py-2 text-center">Odoo</th>
                  <th className="py-2 text-center">Poster</th>
                  <th className="py-2 text-center">Zoho</th>
                  <th className="py-2 text-center text-brand-primary font-bold">Severo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-ink/10">
                {FEATURE_MATRIX.map((row, idx) => {
                  const badge = (v: string) =>
                    v === 'verified' ? '✓' : v === 'paid_addon' ? t('مدفوع', 'Paid') : v === 'na' ? '—' : '?';
                  return (
                    <tr key={idx}>
                      <td className="py-2 font-medium text-brand-ink">{lang === 'ar' ? row.featureAr : row.featureEn}</td>
                      <td className="py-2 text-center">{badge(row.square)}</td>
                      <td className="py-2 text-center">{badge(row.shopify)}</td>
                      <td className="py-2 text-center">{badge(row.lightspeed)}</td>
                      <td className="py-2 text-center">{badge(row.loyverse)}</td>
                      <td className="py-2 text-center">{badge(row.odoo)}</td>
                      <td className="py-2 text-center">{badge(row.poster)}</td>
                      <td className="py-2 text-center">{badge(row.zoho)}</td>
                      <td className="py-2 text-center font-bold text-brand-primary">✓</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Staff User Modal */}
      {showUserModal && (
        <div className="fixed inset-0 z-50 bg-brand-ink/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveUser} className="glass-parchment rounded-2xl max-w-2xl w-full p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-brand-ink/15 pb-2">
              <h3 className="font-bold text-brand-primary">
                {editingUser
                  ? t(`تعديل الموظف والوظيفة والصلاحيات: ${editingUser.name}`, `Edit Employee & Permissions: ${editingUser.name}`)
                  : t('إضافة حساب موظف بـ ID وظيفة', 'Create Staff Account & Job ID')}
              </h3>
              <button type="button" onClick={() => setShowUserModal(false)} aria-label={t('إغلاق', 'Close')}>
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div>
                <label className="block text-xs font-medium mb-1">{t('الاسم الكامل *', 'Full Name *')}</label>
                <input
                  type="text"
                  required
                  value={userForm.name}
                  onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('البريد الإلكتروني *', 'Email *')}</label>
                <input
                  type="email"
                  required
                  disabled={Boolean(editingUser)}
                  dir="ltr"
                  placeholder="staff@severo.local"
                  value={userForm.email}
                  onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 disabled:opacity-65"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('الوظيفة (Job Position)', 'Job Position')}</label>
                <select
                  value={userForm.jobId}
                  onChange={(e) => {
                    const jid = e.target.value;
                    const job = jobs.find((j) => j.id === jid);
                    if (job) {
                      setUserForm({
                        ...userForm,
                        jobId: job.id,
                        role: editingUser?.isProtectedOwner ? 'owner' : job.baseRole,
                        jobTitleAr: job.titleAr,
                        jobTitleEn: job.titleEn,
                        jobCode: editingUser ? userForm.jobCode : `${job.jobCode}-${Math.floor(10 + Math.random() * 89)}`,
                        maxDiscountPercent: job.maxDiscountPercent,
                        permissions: [...(job.permissions as Permission[])],
                      });
                    } else {
                      setUserForm({ ...userForm, jobId: '' });
                    }
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                >
                  <option value="">{t('تخصيص يدوي بدون قالب وظيفة', 'Custom / Manual Job')}</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      [{j.jobCode}] {lang === 'ar' ? j.titleAr : j.titleEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('رقم / ID الوظيفة (للدخول) *', 'Employee Job ID (Login) *')}</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={userForm.jobCode}
                  onChange={(e) => setUserForm({ ...userForm, jobCode: e.target.value.toUpperCase() })}
                  placeholder="JOB-DRP-CSH-01"
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('المسمى الوظيفي بالعربية', 'Job Title (AR)')}</label>
                <input
                  type="text"
                  value={userForm.jobTitleAr}
                  onChange={(e) => setUserForm({ ...userForm, jobTitleAr: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('المسمى الوظيفي بالإنجليزية', 'Job Title (EN)')}</label>
                <input
                  type="text"
                  dir="ltr"
                  value={userForm.jobTitleEn}
                  onChange={(e) => setUserForm({ ...userForm, jobTitleEn: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('الدور الأساسي', 'Base Role')}</label>
                <select
                  value={userForm.role}
                  disabled={Boolean(editingUser?.isProtectedOwner)}
                  onChange={(e) => {
                    const r = e.target.value as Exclude<UserRole, 'customer'>;
                    setUserForm({
                      ...userForm,
                      role: r,
                      permissions: [...DEFAULT_ROLE_PERMISSIONS[r]],
                      maxDiscountPercent: r === 'owner' ? 100 : r === 'supervisor' ? 25 : 10,
                    });
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 disabled:opacity-65"
                >
                  <option value="cashier">{t('كاشير / موظف مبيعات', 'Cashier')}</option>
                  <option value="supervisor">{t('مشرف فرع', 'Supervisor')}</option>
                  <option value="owner">{t('مدير حساب (Owner)', 'Account Manager (Owner)')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {editingUser
                    ? t('كلمة مرور جديدة (اختياري)', 'New Password (Optional)')
                    : t('كلمة المرور (6 أحرف+) *', 'Password (min 6 chars) *')}
                </label>
                <input
                  type="password"
                  required={!editingUser}
                  minLength={6}
                  placeholder={editingUser ? t('اتركه فارغاً للإبقاء على الحالية', 'Leave blank to keep unchanged') : ''}
                  value={userForm.password}
                  onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <label className="font-medium">{t('أقصى نسبة خصم مسموحة (%):', 'Max Discount %:')}</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={userForm.maxDiscountPercent}
                  onChange={(e) => setUserForm({ ...userForm, maxDiscountPercent: Number(e.target.value) })}
                  className="w-20 px-2.5 py-1.5 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
                />
              </div>
              {editingUser && !editingUser.isProtectedOwner && (
                <label className="flex items-center gap-2 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={userForm.isActive}
                    onChange={(e) => setUserForm({ ...userForm, isActive: e.target.checked })}
                    className="accent-brand-primary"
                  />
                  <span>{t('الحساب نشط', 'Account Active')}</span>
                </label>
              )}
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-bold text-brand-primary">{t('صلاحيات الموظف المخصصة:', 'Employee Custom Permissions:')}</p>
              <div className="max-h-52 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-3 rounded-xl bg-white/75 border border-brand-ink/10 text-xs">
                {PERMISSION_CATALOG.map((p) => (
                  <label key={p.key} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={userForm.permissions.includes(p.key)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...userForm.permissions, p.key]
                          : userForm.permissions.filter((k) => k !== p.key);
                        setUserForm({ ...userForm, permissions: next });
                      }}
                      className="accent-brand-primary"
                    />
                    <span>{lang === 'ar' ? p.labelAr : p.labelEn}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowUserModal(false)} className="px-4 py-2 rounded-lg bg-white/80 text-xs">
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-brand-primary text-brand-on-primary text-xs font-semibold">
                {editingUser ? t('حفظ التعديلات', 'Save Changes') : t('إنشاء الحساب', 'Create Staff Account')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create / Edit Job Position Modal */}
      {showJobModal && (
        <div className="fixed inset-0 z-50 bg-brand-ink/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveJob} className="glass-parchment rounded-2xl max-w-xl w-full p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-brand-ink/15 pb-2">
              <h3 className="font-bold text-brand-primary">
                {editingJob ? t(`تعديل الوظيفة (${editingJob.jobCode})`, `Edit Job Position (${editingJob.jobCode})`) : t('إنشاء وظيفة و ID جديد', 'Create Job Position & ID')}
              </h3>
              <button type="button" onClick={() => setShowJobModal(false)} aria-label={t('إغلاق', 'Close')}>
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div>
                <label className="block text-xs font-medium mb-1">{t('معرف الوظيفة (Job ID) *', 'Job ID Code *')}</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={jobForm.jobCode}
                  onChange={(e) => setJobForm({ ...jobForm, jobCode: e.target.value.toUpperCase() })}
                  placeholder="JOB-DRP-TECH"
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('الدور الأساسي', 'Base Role')}</label>
                <select
                  value={jobForm.baseRole}
                  disabled={editingJob?.baseRole === 'owner'}
                  onChange={(e) => {
                    const r = e.target.value as Exclude<UserRole, 'customer'>;
                    setJobForm({
                      ...jobForm,
                      baseRole: r,
                      permissions: [...DEFAULT_ROLE_PERMISSIONS[r]],
                      maxDiscountPercent: r === 'owner' ? 100 : r === 'supervisor' ? 25 : 10,
                    });
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                >
                  <option value="cashier">{t('كاشير / موظف', 'Cashier / Staff')}</option>
                  <option value="supervisor">{t('مشرف', 'Supervisor')}</option>
                  <option value="owner">{t('مدير حساب', 'Account Manager')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('المسمى الوظيفي بالعربية *', 'Job Title (AR) *')}</label>
                <input
                  type="text"
                  required
                  value={jobForm.titleAr}
                  onChange={(e) => setJobForm({ ...jobForm, titleAr: e.target.value })}
                  placeholder={t('مثال: فني صيانة ومبيعات', 'e.g. Sales & Repair Tech')}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('المسمى الوظيفي بالإنجليزية', 'Job Title (EN)')}</label>
                <input
                  type="text"
                  dir="ltr"
                  value={jobForm.titleEn}
                  onChange={(e) => setJobForm({ ...jobForm, titleEn: e.target.value })}
                  placeholder="Repair & Sales Specialist"
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                />
              </div>
            </div>

            <div className="flex items-center gap-3 text-xs">
              <label className="font-medium">{t('أقصى نسبة خصم للوظيفة (%):', 'Job Max Discount %:')}</label>
              <input
                type="number"
                min="0"
                max="100"
                value={jobForm.maxDiscountPercent}
                onChange={(e) => setJobForm({ ...jobForm, maxDiscountPercent: Number(e.target.value) })}
                className="w-20 px-2.5 py-1.5 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
              />
            </div>

            <div className="max-h-48 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-3 rounded-xl bg-white/75 border border-brand-ink/10 text-xs">
              {PERMISSION_CATALOG.map((p) => (
                <label key={p.key} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={jobForm.permissions.includes(p.key)}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...jobForm.permissions, p.key]
                        : jobForm.permissions.filter((k) => k !== p.key);
                      setJobForm({ ...jobForm, permissions: next });
                    }}
                    className="accent-brand-primary"
                  />
                  <span>{lang === 'ar' ? p.labelAr : p.labelEn}</span>
                </label>
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowJobModal(false)} className="px-4 py-2 rounded-lg bg-white/80 text-xs">
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-brand-primary text-brand-on-primary text-xs font-semibold">
                {editingJob ? t('حفظ الوظيفة', 'Save Job Position') : t('إنشاء الوظيفة', 'Create Job Position')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Restore Confirmation Modal */}
      {restoreTargetId && (
        <div className="fixed inset-0 z-50 bg-brand-ink/60 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleRestoreBackup} className="glass-parchment rounded-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="font-bold text-[#9B2C2C]">{t('تأكيد استعادة النسخة الاحتياطية', 'Confirm Backup Restore')}</h3>
            <p className="text-xs text-brand-ink/80">
              {t('اكتب كلمة RESTORE للتأكيد واستعادة المنتجات والإعدادات من هذه النسخة.', 'Type RESTORE to confirm restoring products and settings from this snapshot.')}
            </p>
            <input
              type="text"
              required
              dir="ltr"
              value={restoreConfirmText}
              onChange={(e) => setRestoreConfirmText(e.target.value)}
              placeholder="RESTORE"
              className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRestoreTargetId(null)} className="px-4 py-2 rounded-lg bg-white/80 text-xs">
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-[#9B2C2C] text-white text-xs font-semibold">
                {t('تأكيد الاستعادة', 'Restore Now')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
