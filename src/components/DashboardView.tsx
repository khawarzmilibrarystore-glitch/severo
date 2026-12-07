import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CreditCard,
  Package,
  Receipt,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatEgp } from '../lib/posCalculations';

interface DashboardData {
  range: string;
  kpis: {
    transactionCount: number;
    grossSales: number;
    netSales: number;
    discounts: number;
    refunds: number;
    cogs: number | null;
    grossProfit: number | null;
    operatingExpenses: number | null;
    netProfit: number | null;
    inventoryValue: number | null;
    lowStockCount: number;
    outOfStockCount: number;
    customerReceivables: number | null;
    supplierPayables: number | null;
  };
  paymentBreakdown: Record<string, number>;
  activeShifts: Array<{
    id: string;
    cashier_name: string;
    register_name_ar: string;
    register_name_en: string;
    opening_cash: number;
    opened_at: string;
  }>;
  topProducts: Array<{
    product_id: string;
    product_name_ar: string;
    product_name_en: string;
    units_sold: number;
    revenue: number;
  }>;
  recentSales: Array<{
    id: string;
    invoiceNumber: string;
    totalAmount: number;
    status: string;
    isDemo: boolean;
    createdAt: string;
  }>;
  hasDemoData: boolean;
}

export function DashboardView({ onNavigate }: { onNavigate: (tab: string) => void }) {
  const { lang, t, apiFetch, user, activeShift, can } = useApp();
  const [range, setRange] = useState<'today' | 'yesterday' | 'week' | 'month' | 'year' | 'custom'>('month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ range });
      if (range === 'custom' && customFrom) qs.set('from', customFrom);
      if (range === 'custom' && customTo) qs.set('to', customTo);
      const res = await apiFetch<DashboardData>(`/api/dashboard?${qs.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, range, customFrom, customTo]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const rangeOptions: Array<{ id: typeof range; ar: string; en: string }> = [
    { id: 'today', ar: 'اليوم', en: 'Today' },
    { id: 'yesterday', ar: 'أمس', en: 'Yesterday' },
    { id: 'week', ar: 'الأسبوع', en: 'This Week' },
    { id: 'month', ar: 'الشهر', en: 'This Month' },
    { id: 'year', ar: 'السنة', en: 'This Year' },
    { id: 'custom', ar: 'مخصص', en: 'Custom' },
  ];

  const paymentTotal = data
    ? Object.values(data.paymentBreakdown).reduce((sum, v) => sum + v, 0)
    : 0;

  return (
    <div className="space-y-6">
      {/* Header & Date Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-ink">
            {user?.role === 'cashier'
              ? t('لوحة الكاشير الشخصية', 'Cashier Shift Overview')
              : t('لوحة المتابعة والأداء', 'Executive Retail Overview')}
          </h1>
          <p className="text-sm text-brand-ink/70 mt-0.5">
            {t('مرحبًا', 'Welcome')}, {user?.name} · {t('العملة: الجنيه المصري', 'Currency: EGP')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-brand-ink/10">
            {rangeOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  range === opt.id ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink hover:bg-white/60'
                }`}
              >
                {t(opt.ar, opt.en)}
              </button>
            ))}
          </div>

          {range === 'custom' && (
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-brand-primary" />
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                aria-label={t('من تاريخ', 'From date')}
                className="px-2.5 py-1.5 rounded-lg bg-white/80 border border-brand-ink/20 text-xs"
              />
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                aria-label={t('إلى تاريخ', 'To date')}
                className="px-2.5 py-1.5 rounded-lg bg-white/80 border border-brand-ink/20 text-xs"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="p-2 rounded-lg glass-parchment hover:border-brand-primary/40 text-brand-primary"
            aria-label={t('تحديث البيانات', 'Refresh dashboard')}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {can('sales.create') && (
            <button
              type="button"
              onClick={() => onNavigate('pos')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand-primary text-brand-on-primary text-sm font-semibold hover:bg-brand-primary-deep transition-colors whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>{t('فتح شاشة الكاشير', 'Open POS Terminal')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Transparent Demo Data Notice */}
      {data?.hasDemoData && (
        <div className="glass-surface-subtle rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-brand-ink/85">
          <span>
            {t(
              'ملاحظة: تتضمن الأرقام الحالية معاملات وكتالوج تجريبي مُعلّم بوضوح لأغراض العرض والاختبار.',
              'Note: Metrics currently include clearly labeled sample demo catalog & demo transactions for evaluation.',
            )}
          </span>
        </div>
      )}

      {/* Cashier Shift Status Quick Card */}
      {can('cash.open') && (
        <div className="glass-parchment rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-brand-ink">
                {activeShift
                  ? t('وردية الكاشير مفتوحة حاليًا', 'Cashier Shift Currently Open')
                  : t('لا توجد وردية مفتوحة لحسابك', 'No Active Cashier Shift Open')}
              </p>
              <p className="text-xs text-brand-ink/70 tabular-nums">
                {activeShift
                  ? `${t('الرصيد الافتتاحي:', 'Opening Cash:')} ${formatEgp(activeShift.opening_cash, lang)}`
                  : t('افتح وردية خزينة قبل بدء تحصيل المبيعات النقدية', 'Open a register shift before recording cash checkout')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate(activeShift ? 'pos' : 'operations')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-accent text-brand-on-accent text-xs font-semibold hover:bg-[#9E533D] transition-colors whitespace-nowrap"
          >
            <span>{activeShift ? t('المتابعة إلى الكاشير', 'Go to POS') : t('فتح وردية جديدة', 'Open Shift')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-[#9B2C2C]/10 text-[#9B2C2C] text-sm">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="glass-parchment rounded-2xl p-5 h-28 animate-pulse" />
          ))}
        </div>
      ) : data ? (
        <>
          {/* Primary KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="glass-parchment rounded-2xl p-5">
              <p className="text-xs text-brand-ink/70">{t('صافي المبيعات', 'Net Sales')}</p>
              <p className="text-2xl font-bold text-brand-primary mt-1 font-mono-tabular">
                {formatEgp(data.kpis.netSales, lang)}
              </p>
              <p className="text-xs text-brand-ink/65 mt-2 tabular-nums">
                {t('إجمالي الفواتير:', 'Transactions:')} {data.kpis.transactionCount} · {t('الخصومات:', 'Discounts:')}{' '}
                {formatEgp(data.kpis.discounts, lang)}
              </p>
            </div>

            {data.kpis.grossProfit !== null ? (
              <div className="glass-parchment rounded-2xl p-5">
                <p className="text-xs text-brand-ink/70">{t('مجمل الربح / صافي الربح', 'Gross / Net Profit')}</p>
                <p className="text-2xl font-bold text-brand-ink mt-1 font-mono-tabular">
                  {formatEgp(data.kpis.grossProfit, lang)}
                </p>
                <p className="text-xs text-brand-ink/65 mt-2 tabular-nums">
                  {t('صافي الربح:', 'Net Profit:')} {formatEgp(data.kpis.netProfit ?? 0, lang)} ·{' '}
                  {t('المصروفات:', 'Exp:')} {formatEgp(data.kpis.operatingExpenses ?? 0, lang)}
                </p>
              </div>
            ) : (
              <div className="glass-parchment rounded-2xl p-5">
                <p className="text-xs text-brand-ink/70">{t('إجمالي المبيعات', 'Gross Sales')}</p>
                <p className="text-2xl font-bold text-brand-ink mt-1 font-mono-tabular">
                  {formatEgp(data.kpis.grossSales, lang)}
                </p>
                <p className="text-xs text-brand-ink/65 mt-2 tabular-nums">
                  {t('المرتجعات:', 'Refunds:')} {formatEgp(data.kpis.refunds, lang)}
                </p>
              </div>
            )}

            <div className="glass-parchment rounded-2xl p-5">
              <p className="text-xs text-brand-ink/70">
                {data.kpis.inventoryValue !== null
                  ? t('قيمة المخزون بالتكلفة', 'Inventory Valuation (Cost)')
                  : t('تنبيهات المخزون', 'Inventory Alerts')}
              </p>
              <p className="text-2xl font-bold text-brand-ink mt-1 font-mono-tabular">
                {data.kpis.inventoryValue !== null
                  ? formatEgp(data.kpis.inventoryValue, lang)
                  : `${data.kpis.lowStockCount + data.kpis.outOfStockCount}`}
              </p>
              <p className="text-xs text-brand-accent font-medium mt-2 tabular-nums">
                {t('منخفض:', 'Low:')} {data.kpis.lowStockCount} · {t('نافد:', 'Out:')} {data.kpis.outOfStockCount}
              </p>
            </div>

            <div className="glass-parchment rounded-2xl p-5">
              <p className="text-xs text-brand-ink/70">
                {data.kpis.customerReceivables !== null
                  ? t('أرصدة العملاء والموردين', 'Receivables & Payables')
                  : t('المرتجعات المسجلة', 'Recorded Refunds')}
              </p>
              <p className="text-2xl font-bold text-brand-ink mt-1 font-mono-tabular">
                {data.kpis.customerReceivables !== null
                  ? formatEgp(data.kpis.customerReceivables, lang)
                  : formatEgp(data.kpis.refunds, lang)}
              </p>
              <p className="text-xs text-brand-ink/65 mt-2 tabular-nums">
                {data.kpis.supplierPayables !== null
                  ? `${t('مستحق للموردين:', 'Supplier Payables:')} ${formatEgp(data.kpis.supplierPayables, lang)}`
                  : `${t('الورديات النشطة:', 'Active Shifts:')} ${data.activeShifts.length}`}
              </p>
            </div>
          </div>

          {/* Analytics & Operational Panels */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Payment Breakdown */}
            <div className="lg:col-span-5 glass-parchment rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-brand-ink flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-brand-primary" />
                  <span>{t('المبيعات حسب وسيلة الدفع', 'Sales by Payment Method')}</span>
                </h2>
              </div>

              {Object.keys(data.paymentBreakdown).length === 0 ? (
                <p className="text-sm text-brand-ink/65 py-6 text-center">
                  {t('لا توجد مدفوعات مسجلة في هذه الفترة', 'No payments recorded in this period')}
                </p>
              ) : (
                <div className="space-y-3">
                  {Object.entries(data.paymentBreakdown).map(([method, amount]) => {
                    const pct = paymentTotal > 0 ? Math.round((amount / paymentTotal) * 100) : 0;
                    const labels: Record<string, [string, string]> = {
                      cash: ['نقدي (كاش)', 'Cash'],
                      card: ['بطاقة بنكية', 'Bank Card'],
                      wallet: ['محفظة إلكترونية', 'Mobile Wallet'],
                      instapay: ['إنستاباي / تحويل', 'InstaPay'],
                      credit: ['آجل على العميل', 'Customer Credit'],
                    };
                    const lbl = labels[method] ? t(labels[method][0], labels[method][1]) : method;
                    return (
                      <div key={method} className="space-y-1">
                        <div className="flex justify-between text-xs font-medium">
                          <span>{lbl}</span>
                          <span className="font-mono-tabular">
                            {formatEgp(amount, lang)} ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-brand-ink/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-brand-primary to-brand-accent"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Top Performing Products */}
            <div className="lg:col-span-7 glass-parchment rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-brand-ink flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-brand-primary" />
                  <span>{t('الأصناف الأكثر مبيعًا', 'Top-Selling Products')}</span>
                </h2>
                {can('inventory.view') && (
                  <button
                    type="button"
                    onClick={() => onNavigate('inventory')}
                    className="text-xs font-medium text-brand-primary hover:underline flex items-center gap-1"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-brand-accent" />
                    <span>{t('مراجعة نواقص المخزون', 'Check Stock Alerts')}</span>
                  </button>
                )}
              </div>

              {data.topProducts.length === 0 ? (
                <p className="text-sm text-brand-ink/65 py-6 text-center">
                  {t('ستظهر الأصناف الأكثر مبيعًا هنا بعد تسجيل المبيعات', 'Top products appear here as sales are recorded')}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-brand-ink/10 text-xs text-brand-ink/65">
                        <th className="py-2 text-start font-medium">{t('المنتج', 'Product')}</th>
                        <th className="py-2 text-end font-medium">{t('الكمية', 'Units')}</th>
                        <th className="py-2 text-end font-medium">{t('الإيراد', 'Revenue')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#302724]/10">
                      {data.topProducts.map((item) => (
                        <tr key={item.product_id} className="hover:bg-white/40 transition-colors">
                          <td className="py-2.5 font-medium text-brand-ink">
                            {lang === 'ar' ? item.product_name_ar : item.product_name_en}
                          </td>
                          <td className="py-2.5 text-end font-mono-tabular">{item.units_sold}</td>
                          <td className="py-2.5 text-end font-mono-tabular font-semibold text-brand-primary">
                            {formatEgp(item.revenue, lang)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Recent Transactions & Active Shifts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 glass-parchment rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-brand-ink flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-brand-primary" />
                  <span>{t('أحدث الفواتير', 'Recent Transactions')}</span>
                </h2>
              </div>
              {data.recentSales.length === 0 ? (
                <p className="text-sm text-brand-ink/65 py-4 text-center">{t('لا توجد فواتير بعد', 'No sales yet')}</p>
              ) : (
                <div className="divide-y divide-[#302724]/10">
                  {data.recentSales.map((s) => (
                    <div key={s.id} className="py-2.5 flex items-center justify-between gap-4 text-sm">
                      <div>
                        <span className="font-mono-tabular font-semibold text-brand-ink">{s.invoiceNumber}</span>
                        <span className="mx-2 text-brand-ink/40">·</span>
                        <span className="text-xs text-brand-ink/70">
                          {new Date(s.createdAt).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-EG')}
                        </span>
                        {s.isDemo && (
                          <>
                            <span className="mx-2 text-brand-ink/40">·</span>
                            <span className="text-xs text-brand-accent">{t('تجريبي', 'Demo')}</span>
                          </>
                        )}
                      </div>
                      <span className="font-mono-tabular font-semibold text-brand-primary">
                        {formatEgp(s.totalAmount, lang)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 glass-parchment rounded-2xl p-5 space-y-3">
              <h2 className="font-bold text-brand-ink flex items-center gap-2">
                <Package className="w-4 h-4 text-brand-primary" />
                <span>{t('الورديات النشطة الآن', 'Active Register Sessions')}</span>
              </h2>
              {data.activeShifts.length === 0 ? (
                <p className="text-sm text-brand-ink/65 py-4 text-center">
                  {t('لا توجد ورديات مفتوحة حاليًا', 'No register shifts currently open')}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {data.activeShifts.map((sh) => (
                    <div
                      key={sh.id}
                      className="p-3 rounded-xl bg-white/55 border border-brand-ink/10 flex items-center justify-between text-xs"
                    >
                      <div>
                        <p className="font-semibold text-brand-ink">{sh.cashier_name}</p>
                        <p className="text-brand-ink/70 mt-0.5">
                          {lang === 'ar' ? sh.register_name_ar : sh.register_name_en}
                        </p>
                      </div>
                      <div className="text-end font-mono-tabular">
                        <p className="font-semibold text-brand-primary">{formatEgp(sh.opening_cash, lang)}</p>
                        <p className="text-brand-ink/60">
                          {new Date(sh.opened_at).toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'en-EG', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
