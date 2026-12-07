import React, { useCallback, useEffect, useState } from 'react';
import { Award, Coins, Plus, Search, Users, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { coinsToEgpValue, DEFAULT_COINS_PER_ONE_EGP, formatEgp } from '../lib/posCalculations';
import type { Customer, SaleRecord } from '../types/pos';

function getMethodLabel(method: string, lang: 'ar' | 'en'): string {
  const map: Record<string, [string, string]> = {
    cash: ['نقدي (كاش)', 'Cash'],
    card: ['بطاقة بنكية', 'Bank Card'],
    wallet: ['محفظة إلكترونية', 'Wallet'],
    instapay: ['إنستاباي', 'InstaPay'],
    coins: ['الكازيونات (كوينز)', 'Kazionat Coins'],
    credit: ['آجل', 'Credit'],
  };
  const pair = map[method] || [method, method];
  return lang === 'ar' ? pair[0] : pair[1];
}

export function CustomersView() {
  const { lang, t, apiFetch, meta, can, notify } = useApp();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    code: '',
    preferredPaymentMethod: 'cash',
    email: '',
    address: '',
    discountPercent: 0,
    creditLimit: 0,
  });

  const coinsPerOneEgp = meta?.settings.business.coinsPerOneEgp ?? DEFAULT_COINS_PER_ONE_EGP;

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const qs = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
      const res = await apiFetch<{ customers: Customer[] }>(`/api/customers${qs}`);
      setCustomers(res.customers);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, notify, search]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  async function handleCreateCustomer(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch<{ customer: Customer }>('/api/customers', { method: 'POST', body: JSON.stringify(form) });
      setShowAdd(false);
      setForm({
        fullName: '',
        phone: '',
        code: '',
        preferredPaymentMethod: 'cash',
        email: '',
        address: '',
        discountPercent: 0,
        creditLimit: 0,
      });
      notify(
        'success',
        t(`تم تكويد العميل بكود ثابت: ${res.customer.code}`, `Customer coded: ${res.customer.code}`),
      );
      await loadCustomers();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#302724]">{t('العملاء ونظام الكازيونات', 'Customers & Kazionat Loyalty')}</h1>
          <p className="text-sm text-[#302724]/70">
            {t(
              `أكواد العملاء الثابتة، طرق الدفع المفضلة، ورصيد الكازيونات (كل ${coinsPerOneEgp.toLocaleString()} كوين = 1.00 ج.م)`,
              `Fixed customer codes, preferred payment methods, and Kazionat Coins (${coinsPerOneEgp.toLocaleString()} Coins = 1.00 EGP)`,
            )}
          </p>
        </div>

        {can('customers.manage') && (
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-primary text-brand-on-primary text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            <span>{t('إضافة وتكويد عميل', 'Add & Code Customer')}</span>
          </button>
        )}
      </div>

      <div className="glass-parchment rounded-2xl p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-brand-ink/50 absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('بحث بالكود الثابت (MAS-C-... / AK-C-...) أو الاسم أو الهاتف...', 'Search by fixed code, name, or phone...')}
            className="w-full ps-9 pe-3 py-2 rounded-xl bg-white/85 border border-brand-ink/15 text-sm"
          />
        </div>
      </div>

      <div className="glass-parchment rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm">{t('جاري التحميل...', 'Loading...')}</div>
        ) : customers.length === 0 ? (
          <div className="p-8 text-center text-sm text-brand-ink/65">{t('لا يوجد عملاء مطابقون', 'No customers found')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-brand-primary/8 border-b border-brand-ink/10 text-xs text-brand-ink/75">
                  <th className="py-3 px-4 text-start">{t('الكود والعميل', 'Code & Customer')}</th>
                  <th className="py-3 px-3 text-start">{t('الهاتف', 'Phone')}</th>
                  <th className="py-3 px-3 text-start">{t('الدفع المفضل', 'Preferred Method')}</th>
                  <th className="py-3 px-3 text-end">{t('الكازيونات (كوينز)', 'Kazionat Coins')}</th>
                  <th className="py-3 px-3 text-end">{t('خصم خاص', 'Discount')}</th>
                  <th className="py-3 px-3 text-end">{t('الرصيد المستحق', 'Balance Due')}</th>
                  <th className="py-3 px-4 text-end">{t('إجراء', 'Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-ink/10">
                {customers.map((c) => {
                  const coinsWorthEgp = coinsToEgpValue(c.loyalty_points, coinsPerOneEgp);
                  return (
                    <tr key={c.id} className="hover:bg-white/45">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span dir="ltr" className="px-2 py-0.5 rounded bg-brand-primary text-brand-on-primary text-[11px] font-mono-tabular font-bold">
                            {c.code}
                          </span>
                          <p className="font-semibold text-brand-ink">{c.full_name}</p>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono-tabular text-xs">{c.phone}</td>
                      <td className="py-3 px-3 text-xs font-medium text-brand-primary">
                        {getMethodLabel(c.preferred_payment_method || 'cash', lang)}
                      </td>
                      <td className="py-3 px-3 text-end font-mono-tabular">
                        <p className="font-bold text-brand-primary">{c.loyalty_points.toLocaleString()}</p>
                        <p className="text-[11px] text-brand-ink/65">= {formatEgp(coinsWorthEgp, lang)}</p>
                      </td>
                      <td className="py-3 px-3 text-end font-mono-tabular">{c.discount_percent}%</td>
                      <td className="py-3 px-3 text-end font-mono-tabular font-semibold text-brand-accent">
                        {formatEgp(c.account_balance, lang)}
                      </td>
                      <td className="py-3 px-4 text-end">
                        {c.account_balance > 0 && can('customers.manage') ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/customers/${c.id}/pay`, {
                                method: 'POST',
                                body: JSON.stringify({ amount: c.account_balance }),
                              });
                              notify('success', t('تم تحصيل مديونية العميل', 'Customer balance paid'));
                              await loadCustomers();
                            }}
                            className="text-xs font-semibold text-brand-primary hover:underline"
                          >
                            {t('سداد الرصيد', 'Settle Balance')}
                          </button>
                        ) : (
                          <span className="text-xs text-brand-ink/50">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 bg-brand-ink/60 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreateCustomer} className="glass-parchment rounded-2xl max-w-md w-full p-6 space-y-3.5">
            <div className="flex items-center justify-between border-b border-brand-ink/15 pb-2">
              <h3 className="font-bold text-brand-primary flex items-center gap-2">
                <Users className="w-4 h-4" />
                <span>{t('تكويد عميل جديد', 'Add & Code New Customer')}</span>
              </h3>
              <button type="button" onClick={() => setShowAdd(false)} aria-label={t('إغلاق', 'Close')}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              placeholder={t('الاسم الكامل *', 'Full Name *')}
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-white border border-[#302724]/20 text-sm"
            />
            <input
              type="tel"
              required
              dir="ltr"
              placeholder={t('رقم الهاتف *', 'Phone *')}
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-white border border-[#302724]/20 text-sm font-mono-tabular"
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs mb-1">{t('طريقة الدفع المفضلة', 'Preferred Method')}</label>
                <select
                  value={form.preferredPaymentMethod}
                  onChange={(e) => setForm({ ...form, preferredPaymentMethod: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#302724]/20 text-sm"
                >
                  <option value="cash">{t('نقدي (كاش)', 'Cash')}</option>
                  <option value="card">{t('بطاقة بنكية', 'Bank Card')}</option>
                  <option value="wallet">{t('محفظة إلكترونية', 'Mobile Wallet')}</option>
                  <option value="instapay">{t('إنستاباي', 'InstaPay')}</option>
                  <option value="coins">{t('الكازيونات (كوينز)', 'Kazionat Coins')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs mb-1">{t('كود ثابت مخصص (اختياري)', 'Custom Code (Optional)')}</label>
                <input
                  type="text"
                  dir="ltr"
                  placeholder="AK-C-1050"
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#302724]/20 font-mono-tabular text-sm"
                />
              </div>
            </div>
            <input
              type="email"
              placeholder={t('البريد الإلكتروني', 'Email')}
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-white border border-[#302724]/20 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs mb-1">{t('خصم العميل %', 'Discount %')}</label>
                <input
                  type="number"
                  min="0"
                  max="50"
                  value={form.discountPercent}
                  onChange={(e) => setForm({ ...form, discountPercent: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#302724]/20 font-mono-tabular text-sm"
                />
              </div>
              <div>
                <label className="block text-xs mb-1">{t('حد الائتمان (ج.م)', 'Credit Limit (EGP)')}</label>
                <input
                  type="number"
                  min="0"
                  value={form.creditLimit}
                  onChange={(e) => setForm({ ...form, creditLimit: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#302724]/20 font-mono-tabular text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2 rounded-lg bg-white/80 text-xs">
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-brand-primary text-brand-on-primary text-xs font-semibold">
                {t('حفظ وتكويد العميل', 'Save & Code Customer')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export function CustomerPortalView() {
  const { lang, t, apiFetch, account, meta, user } = useApp();
  const [portal, setPortal] = useState<{
    customer: Customer | null;
    purchases: SaleRecord[];
    loyaltyHistory: Array<{ id: string; points_delta: number; reason: string; created_at: string }>;
  } | null>(null);

  const coinsPerOneEgp = meta?.settings.business.coinsPerOneEgp ?? DEFAULT_COINS_PER_ONE_EGP;
  const brandTitle =
    lang === 'ar'
      ? account?.nameAr || meta?.settings.business.nameAr || 'Severo'
      : account?.nameEn || meta?.settings.business.nameEn || 'Severo';

  useEffect(() => {
    void apiFetch<typeof portal>('/api/customer-portal/me').then(setPortal).catch(() => {});
  }, [apiFetch]);

  return (
    <div className="space-y-6">
      <div className="glass-burgundy text-brand-on-sidebar rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-brand-on-sidebar/75">
            {t(`بوابة عملاء ${brandTitle}`, `${brandTitle} Customer Portal`)}
          </p>
          <h1 className="text-2xl font-bold mt-1">{user?.name}</h1>
          <p className="text-xs text-brand-on-sidebar/80 mt-1">{user?.email}</p>
          {portal?.customer && (
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <span dir="ltr" className="px-2.5 py-0.5 rounded bg-brand-surface text-brand-primary text-xs font-mono-tabular font-bold">
                {portal.customer.code}
              </span>
              <span className="text-xs text-brand-on-sidebar/85">
                {t('الدفع المفضل:', 'Preferred:')}{' '}
                {getMethodLabel(portal.customer.preferred_payment_method || 'cash', lang)}
              </span>
            </div>
          )}
        </div>
        {portal?.customer && (
          <div className="flex items-center gap-6">
            <div>
              <p className="text-xs text-brand-on-sidebar/75 flex items-center gap-1">
                <Coins className="w-3.5 h-3.5" />
                <span>{t('رصيد الكازيونات', 'Kazionat Coins')}</span>
              </p>
              <p className="text-3xl font-bold font-mono-tabular">{portal.customer.loyalty_points.toLocaleString()}</p>
              <p className="text-xs text-brand-on-sidebar/80 font-mono-tabular">
                = {formatEgp(coinsToEgpValue(portal.customer.loyalty_points, coinsPerOneEgp), lang)}
              </p>
            </div>
            <div>
              <p className="text-xs text-brand-on-sidebar/75 flex items-center gap-1">
                <Award className="w-3.5 h-3.5" />
                <span>{t('الرصيد الآجل', 'Account Balance')}</span>
              </p>
              <p className="text-2xl font-bold font-mono-tabular">{formatEgp(portal.customer.account_balance, lang)}</p>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 glass-parchment rounded-2xl p-5 space-y-3">
          <h2 className="font-bold text-brand-ink">{t('سجل مشترياتي وفواتيري', 'My Purchase & Invoice History')}</h2>
          {!portal || portal.purchases.length === 0 ? (
            <p className="text-sm text-brand-ink/65 py-6 text-center">{t('لا توجد مشتريات مسجلة بعد', 'No purchases recorded yet')}</p>
          ) : (
            <div className="divide-y divide-brand-ink/10">
              {portal.purchases.map((p) => (
                <div key={p.id} className="py-3 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-mono-tabular font-semibold text-brand-primary">{p.invoice_number}</p>
                    <p className="text-xs text-brand-ink/65">
                      {new Date(p.created_at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-EG')}
                    </p>
                  </div>
                  <span className="font-mono-tabular font-bold">{formatEgp(p.total_amount, lang)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 glass-parchment rounded-2xl p-5 space-y-3">
          <h2 className="font-bold text-brand-ink">{t('سجل الكازيونات والمكافآت', 'Kazionat Coins Activity')}</h2>
          {!portal || portal.loyaltyHistory.length === 0 ? (
            <p className="text-sm text-brand-ink/65 py-6 text-center">{t('لا توجد حركات كازيونات بعد', 'No coin activity yet')}</p>
          ) : (
            <div className="divide-y divide-brand-ink/10">
              {portal.loyaltyHistory.map((lt) => (
                <div key={lt.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-medium text-brand-ink">{lt.reason}</p>
                    <p className="text-brand-ink/60 font-mono-tabular">
                      {new Date(lt.created_at).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-EG')}
                    </p>
                  </div>
                  <span className={`font-mono-tabular font-bold ${lt.points_delta >= 0 ? 'text-brand-primary' : 'text-[#9B2C2C]'}`}>
                    {lt.points_delta >= 0 ? `+${lt.points_delta.toLocaleString()}` : lt.points_delta.toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

