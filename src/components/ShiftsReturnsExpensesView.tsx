import React, { useCallback, useEffect, useState } from 'react';
import { Banknote, RotateCcw, Search, Wallet } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatEgp } from '../lib/posCalculations';
import type { CashShift, SaleRecord } from '../types/pos';

export function ShiftsReturnsExpensesView() {
  const { lang, t, apiFetch, meta, activeShift, refreshShifts, can, notify } = useApp();
  const [subTab, setSubTab] = useState<'shifts' | 'returns' | 'expenses'>('shifts');

  // Shifts state
  const [shifts, setShifts] = useState<CashShift[]>([]);
  const [openingCash, setOpeningCash] = useState(500);
  const [registerId, setRegisterId] = useState('reg-1');
  const [movType, setMovType] = useState<'deposit' | 'withdrawal' | 'correction'>('deposit');
  const [movAmount, setMovAmount] = useState(0);
  const [movReason, setMovReason] = useState('');
  const [actualCloseCash, setActualCloseCash] = useState(0);
  const [discrepancyReason, setDiscrepancyReason] = useState('');

  // Returns state
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [saleSearch, setSaleSearch] = useState('');
  const [selectedSale, setSelectedSale] = useState<SaleRecord | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [returnEntries, setReturnEntries] = useState<Record<string, { qty: number; condition: 'resellable' | 'damaged' }>>({});
  const [returnsList, setReturnsList] = useState<Array<{ id: string; return_number: string; invoice_number: string; total_refund: number; reason: string; created_at: string }>>([]);

  // Expenses state
  const [expenses, setExpenses] = useState<Array<{ id: string; category: string; amount: number; expense_date: string; payment_method: string; description: string; recorded_by_name: string }>>([]);
  const [expForm, setExpForm] = useState({ category: 'supplies', amount: 0, paymentMethod: 'cash', description: '' });

  const loadShifts = useCallback(async () => {
    try {
      const res = await apiFetch<{ shifts: CashShift[] }>('/api/shifts');
      setShifts(res.shifts);
    } catch {
      // ignore
    }
  }, [apiFetch]);

  const loadReturnsData = useCallback(async () => {
    if (!can('sales.view')) return;
    try {
      const [sRes, rRes] = await Promise.all([
        apiFetch<{ sales: SaleRecord[] }>(`/api/sales${saleSearch ? `?q=${encodeURIComponent(saleSearch)}` : ''}`),
        apiFetch<{ returns: typeof returnsList }>('/api/returns'),
      ]);
      setSales(sRes.sales);
      setReturnsList(rRes.returns);
    } catch {
      // ignore
    }
  }, [apiFetch, can, saleSearch]);

  const loadExpenses = useCallback(async () => {
    if (!can('expenses.manage')) return;
    try {
      const res = await apiFetch<{ expenses: typeof expenses }>('/api/expenses');
      setExpenses(res.expenses);
    } catch {
      // ignore
    }
  }, [apiFetch, can]);

  useEffect(() => {
    void loadShifts();
    void loadReturnsData();
    void loadExpenses();
  }, [loadShifts, loadReturnsData, loadExpenses]);

  async function handleOpenShift(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/shifts/open', {
        method: 'POST',
        body: JSON.stringify({ registerId, openingCash }),
      });
      notify('success', t('تم فتح وردية الكاشير بنجاح', 'Cashier shift opened'));
      await refreshShifts();
      await loadShifts();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to open shift');
    }
  }

  async function handleCashMovement(e: React.FormEvent) {
    e.preventDefault();
    if (!activeShift || movAmount <= 0 || !movReason.trim()) return;
    try {
      await apiFetch(`/api/shifts/${activeShift.id}/movement`, {
        method: 'POST',
        body: JSON.stringify({ type: movType, amount: movAmount, reason: movReason }),
      });
      setMovAmount(0);
      setMovReason('');
      notify('success', t('تم تسجيل حركة الخزينة', 'Cash movement recorded'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed');
    }
  }

  async function handleCloseShift(e: React.FormEvent) {
    e.preventDefault();
    if (!activeShift) return;
    try {
      await apiFetch(`/api/shifts/${activeShift.id}/close`, {
        method: 'POST',
        body: JSON.stringify({ actualCash: actualCloseCash, discrepancyReason }),
      });
      notify('success', t('تم إغلاق الوردية وتسوية الخزينة', 'Shift closed and reconciled'));
      setDiscrepancyReason('');
      await refreshShifts();
      await loadShifts();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to close shift');
    }
  }

  async function handleSubmitReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSale || !returnReason.trim()) return;
    const items = Object.entries(returnEntries)
      .filter(([, v]) => v.qty > 0)
      .map(([saleItemId, v]) => ({ saleItemId, quantity: v.qty, condition: v.condition }));
    if (items.length === 0) {
      notify('warning', t('حدد كمية واحدة على الأقل للإرجاع', 'Select at least one item quantity to return'));
      return;
    }
    try {
      await apiFetch('/api/returns', {
        method: 'POST',
        body: JSON.stringify({ saleId: selectedSale.id, reason: returnReason, refundMethod: 'cash', items }),
      });
      notify('success', t('تم تسجيل المرتجع وتحديث المخزون حسب حالة الصنف', 'Return processed successfully'));
      setSelectedSale(null);
      setReturnReason('');
      setReturnEntries({});
      await loadReturnsData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Return failed');
    }
  }

  async function handleCreateExpense(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({ ...expForm, shiftId: activeShift?.id || null }),
      });
      setExpForm({ category: 'supplies', amount: 0, paymentMethod: 'cash', description: '' });
      notify('success', t('تم تسجيل المصروف بنجاح', 'Expense recorded'));
      await loadExpenses();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Expense error');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-ink">{t('الخزينة، المرتجعات والمصروفات', 'Shifts, Returns & Expenses')}</h1>
          <p className="text-sm text-brand-ink/70">
            {t('إدارة الورديات اليومية، مرتجعات العملاء (سليم/تالف)، والمصروفات التشغيلية', 'Daily register reconciliation, condition-aware returns, and operating expenses')}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-brand-ink/10">
          <button
            type="button"
            onClick={() => setSubTab('shifts')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
              subTab === 'shifts' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>{t('الورديات والخزينة', 'Shifts & Cash')}</span>
          </button>
          {can('sales.view') && (
            <button
              type="button"
              onClick={() => setSubTab('returns')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                subTab === 'returns' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t('المرتجعات', 'Returns')}</span>
            </button>
          )}
          {can('expenses.manage') && (
            <button
              type="button"
              onClick={() => setSubTab('expenses')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                subTab === 'expenses' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
              }`}
            >
              <Banknote className="w-3.5 h-3.5" />
              <span>{t('المصروفات', 'Expenses')}</span>
            </button>
          )}
        </div>
      </div>

      {/* SUBTAB 1: SHIFTS */}
      {subTab === 'shifts' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {!activeShift ? (
              <form onSubmit={handleOpenShift} className="lg:col-span-5 glass-parchment rounded-2xl p-5 space-y-4">
                <h2 className="font-bold text-brand-primary">{t('فتح وردية كاشير جديدة', 'Open Register Shift')}</h2>
                <div>
                  <label className="block text-xs font-medium mb-1">{t('الخزينة / الكاشير', 'Register')}</label>
                  <select
                    value={registerId}
                    onChange={(e) => setRegisterId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
                  >
                    {(meta?.registers || [{ id: 'reg-1', name_ar: 'كاشير 1', name_en: 'Register 1' }]).map((r) => (
                      <option key={r.id} value={r.id}>
                        {lang === 'ar' ? r.name_ar : r.name_en}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">{t('رصيد النقدية الافتتاحي (ج.م)', 'Opening Cash Balance (EGP)')}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    required
                    value={openingCash}
                    onChange={(e) => setOpeningCash(Math.max(0, Number(e.target.value)))}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular text-sm"
                  />
                </div>
                <button type="submit" className="w-full py-2.5 rounded-xl bg-brand-primary text-brand-on-primary text-sm font-semibold">
                  {t('بدء الوردية', 'Start Shift')}
                </button>
              </form>
            ) : (
              <>
                <form onSubmit={handleCashMovement} className="lg:col-span-6 glass-parchment rounded-2xl p-5 space-y-3.5">
                  <h2 className="font-bold text-brand-primary">{t('حركة نقدية أثناء الوردية', 'In-Shift Cash Movement')}</h2>
                  <div className="grid grid-cols-2 gap-3">
                    <select
                      value={movType}
                      onChange={(e) => setMovType(e.target.value as typeof movType)}
                      className="px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
                    >
                      <option value="deposit">{t('إيداع نقدية', 'Cash Deposit')}</option>
                      <option value="withdrawal">{t('سحب نقدية', 'Cash Withdrawal')}</option>
                      <option value="correction">{t('تصحيح رصيد', 'Authorized Correction')}</option>
                    </select>
                    <input
                      type="number"
                      min="1"
                      step="0.5"
                      required
                      value={movAmount}
                      onChange={(e) => setMovAmount(Number(e.target.value))}
                      placeholder={t('المبلغ', 'Amount')}
                      className="px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular text-sm"
                    />
                  </div>
                  <input
                    type="text"
                    required
                    value={movReason}
                    onChange={(e) => setMovReason(e.target.value)}
                    placeholder={t('السبب (مثال: توريد للخزينة الرئيسية)', 'Reason (e.g. Safe drop)')}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
                  />
                  <button type="submit" className="px-5 py-2 rounded-xl bg-brand-accent text-brand-on-accent text-xs font-semibold">
                    {t('تسجيل الحركة', 'Record Movement')}
                  </button>
                </form>

                <form onSubmit={handleCloseShift} className="lg:col-span-6 glass-parchment rounded-2xl p-5 space-y-3.5">
                  <h2 className="font-bold text-brand-primary">{t('إغلاق وجرد الوردية الحالية', 'Close & Reconcile Active Shift')}</h2>
                  <p className="text-xs text-brand-ink/70 font-mono-tabular">
                    {t('الرصيد الافتتاحي:', 'Opening Cash:')} {formatEgp(activeShift.opening_cash, lang)}
                  </p>
                  <div>
                    <label className="block text-xs font-medium mb-1">{t('النقدية الفعلية المعدودة بالدرج (ج.م)', 'Actual Counted Cash (EGP)')}</label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      required
                      value={actualCloseCash}
                      onChange={(e) => setActualCloseCash(Math.max(0, Number(e.target.value)))}
                      className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular text-sm"
                    />
                  </div>
                  <input
                    type="text"
                    value={discrepancyReason}
                    onChange={(e) => setDiscrepancyReason(e.target.value)}
                    placeholder={t('سبب العجز أو الزيادة (مطلوب عند وجود فرق)', 'Discrepancy reason (required if counted differs)')}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
                  />
                  <button type="submit" className="px-5 py-2.5 rounded-xl bg-brand-primary text-brand-on-primary text-xs font-semibold">
                    {t('إغلاق الوردية واعتماد التسوية', 'Close Shift')}
                  </button>
                </form>
              </>
            )}
          </div>

          <div className="glass-parchment rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-brand-ink/10 font-bold text-brand-ink">{t('سجل الورديات', 'Shift History')}</div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-brand-primary/8 border-b border-brand-ink/10 text-brand-ink/75">
                    <th className="py-2.5 px-4 text-start">{t('الكاشير / الخزينة', 'Cashier / Register')}</th>
                    <th className="py-2.5 px-3 text-start">{t('الحالة', 'Status')}</th>
                    <th className="py-2.5 px-3 text-end">{t('الافتتاحي', 'Opening')}</th>
                    <th className="py-2.5 px-3 text-end">{t('المتوقع', 'Expected')}</th>
                    <th className="py-2.5 px-3 text-end">{t('الفعلي', 'Actual')}</th>
                    <th className="py-2.5 px-4 text-end">{t('الفرق', 'Difference')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#302724]/10">
                  {shifts.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 px-4">
                        <p className="font-semibold text-brand-ink">{s.cashier_name}</p>
                        <p className="text-brand-ink/65">{lang === 'ar' ? s.register_name_ar : s.register_name_en}</p>
                      </td>
                      <td className="py-2.5 px-3 font-medium">{s.status === 'open' ? t('مفتوحة', 'Open') : t('مغلقة', 'Closed')}</td>
                      <td className="py-2.5 px-3 text-end font-mono-tabular">{formatEgp(s.opening_cash, lang)}</td>
                      <td className="py-2.5 px-3 text-end font-mono-tabular">{formatEgp(s.expected_cash, lang)}</td>
                      <td className="py-2.5 px-3 text-end font-mono-tabular">
                        {s.actual_cash !== null ? formatEgp(s.actual_cash, lang) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-end font-mono-tabular font-bold text-brand-accent">
                        {s.cash_difference !== null ? formatEgp(s.cash_difference, lang) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: RETURNS */}
      {subTab === 'returns' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 glass-parchment rounded-2xl p-5 space-y-4">
            <h2 className="font-bold text-brand-primary">{t('اختيار الفاتورة لإجراء مرتجع', 'Select Original Sale for Return')}</h2>
            <div className="relative">
              <Search className="w-4 h-4 text-brand-ink/50 absolute top-1/2 -translate-y-1/2 start-3" />
              <input
                type="search"
                value={saleSearch}
                onChange={(e) => setSaleSearch(e.target.value)}
                placeholder={t('بحث برقم الفاتورة أو العميل...', 'Search by invoice # or customer...')}
                className="w-full ps-9 pe-3 py-2 rounded-xl bg-white/85 border border-brand-ink/15 text-sm"
              />
            </div>

            <div className="space-y-2 max-h-80 overflow-y-auto">
              {sales.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setSelectedSale(s);
                    setReturnEntries({});
                  }}
                  className={`w-full text-start p-3 rounded-xl border transition-colors flex items-center justify-between ${
                    selectedSale?.id === s.id
                      ? 'bg-brand-primary text-brand-on-primary border-brand-primary'
                      : 'bg-white/75 border-brand-ink/10 hover:border-brand-primary/40'
                  }`}
                >
                  <div className="text-xs">
                    <p className="font-mono-tabular font-bold">{s.invoice_number}</p>
                    <p className="opacity-75">{new Date(s.created_at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-EG')}</p>
                  </div>
                  <div className="text-end font-mono-tabular text-xs">
                    <p className="font-bold">{formatEgp(s.total_amount, lang)}</p>
                    <p className="opacity-75">{s.status}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-6 space-y-5">
            {selectedSale ? (
              <form onSubmit={handleSubmitReturn} className="glass-parchment rounded-2xl p-5 space-y-4">
                <h3 className="font-bold text-brand-primary">
                  {t('إرجاع أصناف من الفاتورة', 'Return Items from')} {selectedSale.invoice_number}
                </h3>

                <div className="space-y-2.5">
                  {selectedSale.items.map((it) => {
                    const remaining = Math.max(0, it.quantity - it.returned_qty);
                    const entry = returnEntries[it.id] || { qty: 0, condition: 'resellable' };
                    return (
                      <div key={it.id} className="p-3 rounded-xl bg-white/80 border border-brand-ink/10 space-y-2 text-xs">
                        <div className="flex justify-between">
                          <span className="font-semibold text-brand-ink">{lang === 'ar' ? it.product_name_ar : it.product_name_en}</span>
                          <span className="font-mono-tabular text-brand-ink/70">
                            {t('قابل للإرجاع:', 'Returnable:')} {remaining}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min="0"
                            max={remaining}
                            value={entry.qty}
                            onChange={(e) =>
                              setReturnEntries({
                                ...returnEntries,
                                [it.id]: { ...entry, qty: Math.min(remaining, Math.max(0, Number(e.target.value))) },
                              })
                            }
                            aria-label={t('الكمية المرتجعة', 'Return Quantity')}
                            className="w-20 px-2 py-1.5 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
                          />
                          <select
                            value={entry.condition}
                            onChange={(e) =>
                              setReturnEntries({
                                ...returnEntries,
                                [it.id]: { ...entry, condition: e.target.value as 'resellable' | 'damaged' },
                              })
                            }
                            className="flex-1 px-2 py-1.5 rounded-lg bg-white border border-brand-ink/20"
                          >
                            <option value="resellable">{t('سليم — يُعاد للمخزون', 'Resellable — Restock Inventory')}</option>
                            <option value="damaged">{t('تالف — لا يُعاد للمخزون', 'Damaged — Do NOT Restock')}</option>
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <input
                  type="text"
                  required
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  placeholder={t('سبب الإرجاع *', 'Return Reason *')}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
                />

                {can('sales.refund') ? (
                  <button type="submit" className="w-full py-2.5 rounded-xl bg-brand-primary text-brand-on-primary text-sm font-semibold">
                    {t('تنفيذ المرتجع واسترداد القيمة', 'Process Return & Refund')}
                  </button>
                ) : (
                  <p className="text-xs text-[#9B2C2C]">{t('ليس لديك صلاحية اعتماد المرتجعات', 'You lack refund permission')}</p>
                )}
              </form>
            ) : (
              <div className="glass-parchment rounded-2xl p-8 text-center text-sm text-brand-ink/65">
                {t('اختر فاتورة من القائمة لبدء عملية الإرجاع أو الاستبدال', 'Select an invoice on the left to initiate a partial or full return')}
              </div>
            )}

            <div className="glass-parchment rounded-2xl p-5 space-y-2.5">
              <h3 className="font-bold text-brand-ink text-sm">{t('أحدث المرتجعات المعتمدة', 'Recent Processed Returns')}</h3>
              {returnsList.length === 0 ? (
                <p className="text-xs text-brand-ink/65">{t('لا توجد مرتجعات مسجلة بعد', 'No returns recorded yet')}</p>
              ) : (
                <div className="divide-y divide-[#302724]/10 text-xs">
                  {returnsList.map((r) => (
                    <div key={r.id} className="py-2 flex justify-between">
                      <div>
                        <span className="font-mono-tabular font-semibold text-brand-primary">{r.return_number}</span>
                        <span className="mx-1.5">·</span>
                        <span>{r.invoice_number}</span>
                        <p className="text-brand-ink/65">{r.reason}</p>
                      </div>
                      <span className="font-mono-tabular font-bold text-brand-accent">{formatEgp(r.total_refund, lang)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: EXPENSES */}
      {subTab === 'expenses' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleCreateExpense} className="lg:col-span-5 glass-parchment rounded-2xl p-5 space-y-3.5">
            <h2 className="font-bold text-brand-primary">{t('تسجيل مصروف تشغيلي', 'Record Operating Expense')}</h2>
            <div>
              <label className="block text-xs font-medium mb-1">{t('بند المصروف', 'Expense Category')}</label>
              <select
                value={expForm.category}
                onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
              >
                <option value="rent">{t('إيجار', 'Rent')}</option>
                <option value="utilities">{t('كهرباء وإنترنت', 'Electricity & Internet')}</option>
                <option value="salaries">{t('رواتب ومكافآت', 'Salaries')}</option>
                <option value="transport">{t('نقل وشحن', 'Transportation')}</option>
                <option value="supplies">{t('مستلزمات تشغيل', 'Operating Supplies')}</option>
                <option value="maintenance">{t('صيانة', 'Maintenance')}</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">{t('المبلغ (ج.م)', 'Amount (EGP)')}</label>
                <input
                  type="number"
                  min="1"
                  step="0.5"
                  required
                  value={expForm.amount}
                  onChange={(e) => setExpForm({ ...expForm, amount: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('طريقة الصرف', 'Payment Method')}</label>
                <select
                  value={expForm.paymentMethod}
                  onChange={(e) => setExpForm({ ...expForm, paymentMethod: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
                >
                  <option value="cash">{t('نقدي من الدرج', 'Cash Register')}</option>
                  <option value="bank">{t('تحويل بنكي', 'Bank Transfer')}</option>
                </select>
              </div>
            </div>
            <input
              type="text"
              required
              value={expForm.description}
              onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
              placeholder={t('وصف المصروف *', 'Expense Description *')}
              className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
            />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-brand-primary text-brand-on-primary text-sm font-semibold">
              {t('حفظ المصروف', 'Save Expense')}
            </button>
          </form>

          <div className="lg:col-span-7 glass-parchment rounded-2xl p-5 space-y-3">
            <h2 className="font-bold text-brand-ink">{t('سجل المصروفات التشغيلية', 'Operating Expenses Ledger')}</h2>
            {expenses.length === 0 ? (
              <p className="text-sm text-brand-ink/65 py-6 text-center">{t('لا توجد مصروفات مسجلة', 'No expenses recorded')}</p>
            ) : (
              <div className="divide-y divide-[#302724]/10 text-sm">
                {expenses.map((ex) => (
                  <div key={ex.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-semibold text-brand-ink">{ex.description}</p>
                      <p className="text-xs text-brand-ink/65">
                        {ex.category} · {ex.payment_method} · {ex.expense_date} · {ex.recorded_by_name}
                      </p>
                    </div>
                    <span className="font-mono-tabular font-bold text-brand-accent">{formatEgp(ex.amount, lang)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
