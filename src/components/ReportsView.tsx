import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Download, FileText, Printer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { createGoogleDoc } from '../lib/googleWorkspace';
import { formatEgp } from '../lib/posCalculations';

interface ReportPayload {
  salesByEmployee: Array<{ id: string; name: string; tx_count: number; total_sales: number; total_discounts: number }>;
  salesByCategory: Array<{ category_ar: string; category_en: string; units_sold: number; revenue: number }>;
  lowAndOutStock: Array<{ id: string; sku: string; barcode: string; name_ar: string; name_en: string; stock_qty: number; min_stock: number; selling_price: number }>;
  expensesByCategory: Array<{ category: string; total_amount: number; entries: number }>;
}

export function ReportsView() {
  const {
    lang,
    t,
    account,
    meta,
    apiFetch,
    can,
    notify,
    googleAccessToken,
    googleNeedsAuth,
    connectGoogleWorkspace,
    handleWorkspaceError,
  } = useApp();
  const [range, setRange] = useState<'today' | 'week' | 'month' | 'year'>('month');
  const [report, setReport] = useState<ReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [exportingDoc, setExportingDoc] = useState(false);

  const bizName =
    lang === 'ar'
      ? account?.nameAr || meta?.settings.business.nameAr || 'Severo'
      : account?.nameEn || meta?.settings.business.nameEn || 'Severo';

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<ReportPayload>(`/api/reports/summary?range=${range}`);
      setReport(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load reports');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, notify, range]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  function exportReportCsv() {
    if (!report) return;
    const lines = [
      'Section,Name,CountOrUnits,Amount_EGP',
      ...report.salesByEmployee.map((e) => `Employee,"${e.name}",${e.tx_count},${e.total_sales}`),
      ...report.salesByCategory.map((c) => `Category,"${c.category_en}",${c.units_sold},${c.revenue}`),
      ...report.expensesByCategory.map((ex) => `Expense,"${ex.category}",${ex.entries},${ex.total_amount}`),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `severo-${(account?.code || 'pos').toLowerCase()}-report-${range}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleExportGoogleDoc() {
    if (!report) return;
    let token = googleAccessToken;
    if (!token || googleNeedsAuth) {
      token = await connectGoogleWorkspace();
      if (!token) return;
    }
    setExportingDoc(true);
    try {
      const lines = [
        `${bizName} — ${t('التقرير المالي والمبيعات (Severo)', 'Financial & Sales Report (Severo)')} (${range})`,
        `${t('تاريخ التصدير:', 'Generated:')} ${new Date().toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-EG')}`,
        '',
        t('--- المبيعات حسب الموظف ---', '--- Sales by Employee ---'),
        ...report.salesByEmployee.map((e) => `${e.name}: ${e.tx_count} tx | ${formatEgp(e.total_sales, lang)}`),
        '',
        t('--- المبيعات حسب التصنيف ---', '--- Sales by Category ---'),
        ...report.salesByCategory.map(
          (c) => `${lang === 'ar' ? c.category_ar : c.category_en}: ${c.units_sold} units | ${formatEgp(c.revenue, lang)}`,
        ),
        '',
        t('--- الأصناف منخفضة المخزون ---', '--- Low & Out-of-Stock Products ---'),
        ...report.lowAndOutStock.map(
          (p) => `${lang === 'ar' ? p.name_ar : p.name_en} (${p.sku}): ${p.stock_qty} / min ${p.min_stock}`,
        ),
      ];
      const title = `${bizName} (${range}) - ${new Date().toISOString().slice(0, 10)}`;
      const doc = await createGoogleDoc(token, title, lines.join('\n'));
      notify('success', t(`تم حفظ التقرير في Google Docs: ${doc.title}`, `Saved report to Google Docs: ${doc.title}`));
    } catch (err) {
      notify('error', handleWorkspaceError(err));
    } finally {
      setExportingDoc(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-ink">{t('التقارير والتحليلات المالية', 'Reports & Business Analytics')}</h1>
          <p className="text-sm text-brand-ink/70">
            {t('تقارير المبيعات، أداء الموظفين، المخزون الحرج، والمصروفات', 'Sales performance, employee metrics, critical stock, and expense analysis')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-brand-ink/10">
            {(
              [
                ['today', 'اليوم', 'Today'],
                ['week', 'الأسبوع', 'Week'],
                ['month', 'الشهر', 'Month'],
                ['year', 'السنة', 'Year'],
              ] as const
            ).map(([id, ar, en]) => (
              <button
                key={id}
                type="button"
                onClick={() => setRange(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                  range === id ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
                }`}
              >
                {t(ar, en)}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={exportReportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl glass-parchment text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5 text-brand-primary" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            disabled={exportingDoc || !report}
            onClick={() => void handleExportGoogleDoc()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl glass-parchment text-xs font-medium text-brand-primary disabled:opacity-50"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{exportingDoc ? t('جاري الحفظ...', 'Saving...') : t('حفظ في Google Docs', 'Save to Google Docs')}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-brand-primary text-brand-on-primary text-xs font-semibold"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{t('طباعة / PDF', 'Print / PDF')}</span>
          </button>
        </div>
      </div>

      {/* Formula & Integrity Note */}
      <div className="glass-surface-subtle rounded-xl p-4 text-xs text-brand-ink/80 leading-relaxed">
        <strong>{t('منهجية الحساب المالي:', 'Financial Calculation Methodology:')}</strong>{' '}
        {t(
          'صافي المبيعات = إجمالي الفواتير - الخصومات - المرتجعات المعتمدة. مجمل الربح يُحسب من تكلفة الشراء المسجلة لكل صنف (COGS)، وصافي الربح يخصم المصروفات التشغيلية المعتمدة.',
          'Net Sales = Gross Sales - Discounts - Approved Refunds. Gross Profit uses recorded item purchase costs (COGS), and Net Profit deducts approved operating expenses.',
        )}
      </div>

      {loading || !report ? (
        <div className="p-8 text-center text-sm">{t('جاري إعداد التقارير...', 'Generating reports...')}</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Sales by Employee */}
          <div className="glass-parchment rounded-2xl p-5 space-y-3">
            <h2 className="font-bold text-brand-ink flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-brand-primary" />
              <span>{t('المبيعات حسب الموظف', 'Sales by Employee')}</span>
            </h2>
            {report.salesByEmployee.length === 0 ? (
              <p className="text-xs text-brand-ink/65">{t('لا توجد بيانات مبيعات لهذه الفترة', 'No sales data for this period')}</p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-brand-ink/15 text-brand-ink/70">
                    <th className="py-2 text-start">{t('الموظف', 'Employee')}</th>
                    <th className="py-2 text-end">{t('الفواتير', 'Tx')}</th>
                    <th className="py-2 text-end">{t('الخصومات', 'Discounts')}</th>
                    <th className="py-2 text-end">{t('الإجمالي', 'Total')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#302724]/10">
                  {report.salesByEmployee.map((e) => (
                    <tr key={e.id}>
                      <td className="py-2.5 font-semibold text-brand-ink">{e.name}</td>
                      <td className="py-2.5 text-end font-mono-tabular">{e.tx_count}</td>
                      <td className="py-2.5 text-end font-mono-tabular">{formatEgp(e.total_discounts, lang)}</td>
                      <td className="py-2.5 text-end font-mono-tabular font-bold text-brand-primary">{formatEgp(e.total_sales, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Sales by Category */}
          <div className="glass-parchment rounded-2xl p-5 space-y-3">
            <h2 className="font-bold text-brand-ink">{t('المبيعات حسب التصنيف', 'Sales by Category')}</h2>
            {report.salesByCategory.length === 0 ? (
              <p className="text-xs text-brand-ink/65">{t('لا توجد مبيعات مصنفة لهذه الفترة', 'No category sales yet')}</p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-brand-ink/15 text-brand-ink/70">
                    <th className="py-2 text-start">{t('التصنيف', 'Category')}</th>
                    <th className="py-2 text-end">{t('الوحدات', 'Units')}</th>
                    <th className="py-2 text-end">{t('الإيراد', 'Revenue')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#302724]/10">
                  {report.salesByCategory.map((c, i) => (
                    <tr key={i}>
                      <td className="py-2.5 font-semibold text-brand-ink">{lang === 'ar' ? c.category_ar : c.category_en}</td>
                      <td className="py-2.5 text-end font-mono-tabular">{c.units_sold}</td>
                      <td className="py-2.5 text-end font-mono-tabular font-bold text-brand-primary">{formatEgp(c.revenue, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Low & Out of Stock */}
          <div className="glass-parchment rounded-2xl p-5 space-y-3">
            <h2 className="font-bold text-brand-ink">{t('تقرير الأصناف المنخفضة والنافدة', 'Low & Out-of-Stock Products')}</h2>
            {report.lowAndOutStock.length === 0 ? (
              <p className="text-xs text-brand-ink/65">{t('جميع الأصناف فوق الحد الأدنى', 'All products are above minimum stock')}</p>
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-brand-ink/15 text-brand-ink/70">
                    <th className="py-2 text-start">{t('المنتج', 'Product')}</th>
                    <th className="py-2 text-end">{t('الحالي', 'Stock')}</th>
                    <th className="py-2 text-end">{t('الحد الأدنى', 'Min')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#302724]/10">
                  {report.lowAndOutStock.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 font-medium text-brand-ink">{lang === 'ar' ? p.name_ar : p.name_en}</td>
                      <td className="py-2 text-end font-mono-tabular font-bold text-[#9B2C2C]">{p.stock_qty}</td>
                      <td className="py-2 text-end font-mono-tabular">{p.min_stock}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Expenses by Category (Restricted to Financial Permission) */}
          {can('reports.financial') && (
            <div className="glass-parchment rounded-2xl p-5 space-y-3">
              <h2 className="font-bold text-brand-ink">{t('ملخص المصروفات التشغيلية', 'Operating Expenses Summary')}</h2>
              {report.expensesByCategory.length === 0 ? (
                <p className="text-xs text-brand-ink/65">{t('لا توجد مصروفات معتمدة لهذه الفترة', 'No approved expenses in this period')}</p>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-brand-ink/15 text-brand-ink/70">
                      <th className="py-2 text-start">{t('البند', 'Category')}</th>
                      <th className="py-2 text-end">{t('العمليات', 'Entries')}</th>
                      <th className="py-2 text-end">{t('الإجمالي', 'Total')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#302724]/10">
                    {report.expensesByCategory.map((ex) => (
                      <tr key={ex.category}>
                        <td className="py-2.5 font-semibold text-brand-ink">{ex.category}</td>
                        <td className="py-2.5 text-end font-mono-tabular">{ex.entries}</td>
                        <td className="py-2.5 text-end font-mono-tabular font-bold text-brand-accent">{formatEgp(ex.total_amount, lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
