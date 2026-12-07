import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, History, SlidersHorizontal, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatEgp } from '../lib/posCalculations';
import type { Product } from '../types/pos';

interface MovementRow {
  id: string;
  product_id: string;
  name_ar: string;
  name_en: string;
  sku: string;
  change_qty: number;
  previous_qty: number;
  new_qty: number;
  reason: string;
  source_type: string;
  user_name: string | null;
  notes: string;
  created_at: string;
}

export function InventoryView() {
  const { lang, t, apiFetch, can, notify } = useApp();
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [loading, setLoading] = useState(true);

  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [changeQty, setChangeQty] = useState<number>(0);
  const [reason, setReason] = useState('recount');
  const [notes, setNotes] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, mRes] = await Promise.all([
        apiFetch<{ products: Product[] }>('/api/products'),
        apiFetch<{ movements: MovementRow[] }>('/api/inventory/movements'),
      ]);
      setProducts(pRes.products);
      setMovements(mRes.movements);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load inventory');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filtered = products.filter((p) => {
    if (stockFilter === 'out') return p.stock_qty <= 0;
    if (stockFilter === 'low') return p.stock_qty > 0 && p.stock_qty <= p.min_stock;
    return true;
  });

  async function handleSubmitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!adjustProduct || changeQty === 0) return;
    try {
      await apiFetch('/api/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({
          productId: adjustProduct.id,
          changeQty,
          reason,
          notes,
        }),
      });
      notify('success', t('تم تسجيل تسوية المخزون بنجاح', 'Stock adjustment recorded'));
      setAdjustProduct(null);
      setChangeQty(0);
      setNotes('');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Adjustment failed');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-ink">{t('إدارة المخزون والحركات', 'Inventory & Stock Ledger')}</h1>
          <p className="text-sm text-brand-ink/70">
            {t('متابعة الأرصدة، التنبيهات، التسويات الجردية، وسجل كل حركة مخزنية', 'Monitor stock levels, low-stock alerts, adjustments, and full movement audit')}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-brand-ink/10">
          {(
            [
              ['all', 'الكل', 'All'],
              ['low', 'مخزون منخفض', 'Low Stock'],
              ['out', 'نافد', 'Out of Stock'],
            ] as const
          ).map(([id, ar, en]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStockFilter(id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                stockFilter === id ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
              }`}
            >
              {t(ar, en)}
            </button>
          ))}
        </div>
      </div>

      {/* Stock Levels Table */}
      <div className="glass-parchment rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-brand-ink/70">{t('جاري التحميل...', 'Loading inventory...')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-brand-primary/8 border-b border-brand-ink/10 text-xs text-brand-ink/75">
                  <th className="py-3 px-4 text-start font-semibold">{t('الصنف', 'Product')}</th>
                  <th className="py-3 px-3 text-start font-semibold">SKU / {t('الموقع', 'Shelf')}</th>
                  <th className="py-3 px-3 text-end font-semibold">{t('الرصيد الحالي', 'Current Stock')}</th>
                  <th className="py-3 px-3 text-end font-semibold">{t('الحد الأدنى', 'Min Level')}</th>
                  <th className="py-3 px-3 text-end font-semibold">{t('قيمة التجزئة', 'Retail Value')}</th>
                  <th className="py-3 px-4 text-end font-semibold">{t('تسوية', 'Adjust')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#302724]/10">
                {filtered.map((p) => {
                  const isOut = p.stock_qty <= 0;
                  const isLow = p.stock_qty > 0 && p.stock_qty <= p.min_stock;
                  return (
                    <tr key={p.id} className="hover:bg-white/45">
                      <td className="py-3 px-4 font-medium text-brand-ink">
                        {lang === 'ar' ? p.name_ar : p.name_en}
                      </td>
                      <td className="py-3 px-3 font-mono-tabular text-xs text-brand-ink/70">
                        {p.sku} {p.shelf_location ? `· ${p.shelf_location}` : ''}
                      </td>
                      <td className="py-3 px-3 text-end font-mono-tabular font-bold">
                        <span className={isOut ? 'text-[#9B2C2C]' : isLow ? 'text-brand-accent' : 'text-brand-ink'}>
                          {p.stock_qty}
                        </span>
                        {(isOut || isLow) && (
                          <span className="ms-2 text-[11px] font-normal">
                            ({isOut ? t('نافد', 'Out') : t('منخفض', 'Low')})
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-end font-mono-tabular text-xs text-brand-ink/75">{p.min_stock}</td>
                      <td className="py-3 px-3 text-end font-mono-tabular">
                        {formatEgp(Math.max(0, p.stock_qty) * p.selling_price, lang)}
                      </td>
                      <td className="py-3 px-4 text-end">
                        {can('inventory.adjust') ? (
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustProduct(p);
                              setChangeQty(0);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-brand-primary/10 text-brand-primary text-xs font-semibold hover:bg-brand-primary hover:text-brand-on-primary transition-colors"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            <span>{t('تعديل الرصيد', 'Adjust')}</span>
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

      {/* Movement Audit Ledger */}
      <div className="glass-parchment rounded-2xl p-5 space-y-3">
        <h2 className="font-bold text-brand-ink flex items-center gap-2">
          <History className="w-4 h-4 text-brand-primary" />
          <span>{t('سجل حركات المخزون الموثق', 'Immutable Stock Movement Ledger')}</span>
        </h2>

        {movements.length === 0 ? (
          <p className="text-sm text-brand-ink/65 py-4 text-center">{t('لا توجد حركات مسجلة بعد', 'No stock movements recorded yet')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-brand-ink/15 text-brand-ink/70">
                  <th className="py-2 text-start">{t('الوقت', 'Timestamp')}</th>
                  <th className="py-2 text-start">{t('المنتج', 'Product')}</th>
                  <th className="py-2 text-start">{t('السبب / المصدر', 'Reason / Source')}</th>
                  <th className="py-2 text-end">{t('التغيير', 'Delta')}</th>
                  <th className="py-2 text-end">{t('الرصيد بعد', 'New Qty')}</th>
                  <th className="py-2 text-start ps-3">{t('المسؤول', 'User')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#302724]/10">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 font-mono-tabular text-brand-ink/70">
                      {new Date(m.created_at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-EG')}
                    </td>
                    <td className="py-2 font-medium text-brand-ink">{lang === 'ar' ? m.name_ar : m.name_en}</td>
                    <td className="py-2 text-brand-ink/80">
                      {m.reason} {m.notes ? `· ${m.notes}` : ''}
                    </td>
                    <td className={`py-2 text-end font-mono-tabular font-bold ${m.change_qty >= 0 ? 'text-brand-primary' : 'text-brand-accent'}`}>
                      {m.change_qty > 0 ? `+${m.change_qty}` : m.change_qty}
                    </td>
                    <td className="py-2 text-end font-mono-tabular font-semibold">{m.new_qty}</td>
                    <td className="py-2 ps-3 text-brand-ink/75">{m.user_name || 'System'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Adjust Stock Modal */}
      {adjustProduct && (
        <div className="fixed inset-0 z-50 bg-brand-ink/60 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleSubmitAdjustment} className="glass-parchment rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-brand-ink/15 pb-3">
              <h3 className="font-bold text-brand-primary">{t('تسوية رصيد المخزون', 'Adjust Stock Level')}</h3>
              <button type="button" onClick={() => setAdjustProduct(null)} aria-label={t('إغلاق', 'Close')}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm font-medium text-brand-ink">
              {lang === 'ar' ? adjustProduct.name_ar : adjustProduct.name_en} ·{' '}
              <span className="font-mono-tabular">{t('الرصيد الحالي:', 'Current:')} {adjustProduct.stock_qty}</span>
            </p>
            <div>
              <label className="block text-xs font-medium mb-1">{t('مقدار التعديل (+ إضافة / - خصم)', 'Quantity Change (+/-)')}</label>
              <input
                type="number"
                required
                value={changeQty}
                onChange={(e) => setChangeQty(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t('سبب التسوية *', 'Adjustment Reason *')}</label>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
              >
                <option value="recount">{t('جرد وتصحيح فعلي', 'Physical Inventory Count')}</option>
                <option value="damaged">{t('تالف / غير صالح للبيع', 'Damaged Goods')}</option>
                <option value="loss">{t('فقدان / عجز', 'Loss / Shrinkage')}</option>
                <option value="opening_balance">{t('رصيد افتتاحي', 'Opening Stock')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t('ملاحظات', 'Notes')}</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
              />
            </div>
            <div className="flex items-center gap-2 text-[11px] text-brand-ink/70">
              <AlertCircle className="w-3.5 h-3.5 text-brand-accent shrink-0" />
              <span>{t('يتم توثيق كل تعديل باسم المستخدم والوقت في سجل المخزون.', 'Every adjustment is permanently logged with user & timestamp.')}</span>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAdjustProduct(null)} className="px-4 py-2 rounded-lg bg-white/80 text-xs font-medium">
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-brand-primary text-brand-on-primary text-xs font-semibold">
                {t('حفظ التسوية', 'Save Adjustment')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
