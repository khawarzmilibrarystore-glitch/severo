import React, { useCallback, useEffect, useState } from 'react';
import { PackageCheck, Plus, Truck, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatEgp } from '../lib/posCalculations';
import type { Product, Supplier } from '../types/pos';

interface PurchaseOrder {
  id: string;
  po_number: string;
  supplier_id: string;
  supplier_name: string;
  status: string;
  total_amount: number;
  paid_amount: number;
  notes: string;
  created_at: string;
  items: Array<{
    id: string;
    product_id: string;
    name_ar: string;
    name_en: string;
    sku: string;
    ordered_qty: number;
    received_qty: number;
    unit_cost: number;
    line_total: number;
  }>;
}

export function SuppliersView() {
  const { lang, t, apiFetch, can, notify } = useApp();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const [showAddSupplier, setShowAddSupplier] = useState(false);
  const [supForm, setSupForm] = useState({ name: '', contactPerson: '', phone: '', email: '', paymentTerms: 'آجل 30 يوم' });

  const [showNewPo, setShowNewPo] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poLines, setPoLines] = useState<Array<{ productId: string; orderedQty: number; unitCost: number }>>([]);
  const [poNotes, setPoNotes] = useState('');

  const [receivingPo, setReceivingPo] = useState<PurchaseOrder | null>(null);
  const [receiveQtyMap, setReceiveQtyMap] = useState<Record<string, number>>({});
  const [receivePaidNow, setReceivePaidNow] = useState(0);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, poRes, pRes] = await Promise.all([
        apiFetch<{ suppliers: Supplier[] }>('/api/suppliers'),
        apiFetch<{ purchaseOrders: PurchaseOrder[] }>('/api/purchase-orders'),
        apiFetch<{ products: Product[] }>('/api/products'),
      ]);
      setSuppliers(sRes.suppliers);
      setPos(poRes.purchaseOrders);
      setProducts(pRes.products);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load purchasing data');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCreateSupplier(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/suppliers', { method: 'POST', body: JSON.stringify(supForm) });
      setShowAddSupplier(false);
      setSupForm({ name: '', contactPerson: '', phone: '', email: '', paymentTerms: 'آجل 30 يوم' });
      notify('success', t('تمت إضافة المورد بنجاح', 'Supplier created'));
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed');
    }
  }

  async function handleCreatePo(e: React.FormEvent) {
    e.preventDefault();
    if (!poSupplierId || poLines.length === 0) return;
    try {
      await apiFetch('/api/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: poSupplierId,
          items: poLines,
          notes: poNotes,
          submitForApproval: true,
        }),
      });
      setShowNewPo(false);
      setPoLines([]);
      setPoNotes('');
      notify('success', t('تم إنشاء أمر الشراء بنجاح', 'Purchase Order created'));
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create PO');
    }
  }

  async function handleReceivePo(e: React.FormEvent) {
    e.preventDefault();
    if (!receivingPo) return;
    try {
      const items = receivingPo.items.map((it) => ({
        poItemId: it.id,
        receiveQty: receiveQtyMap[it.id] ?? Math.max(0, it.ordered_qty - it.received_qty),
      }));
      await apiFetch(`/api/purchase-orders/${receivingPo.id}/receive`, {
        method: 'POST',
        body: JSON.stringify({ items, paidAmount: receivePaidNow }),
      });
      setReceivingPo(null);
      notify('success', t('تم استلام البضاعة وتحديث المخزون والتكلفة', 'Purchase received & inventory updated'));
      await loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Receiving failed');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-ink">{t('الموردون وأوامر الشراء', 'Suppliers & Purchasing')}</h1>
          <p className="text-sm text-brand-ink/70">
            {t('إدارة الموردين، فواتير التوريد، الاستلام الجزئي أو الكلي، وأرصدة الموردين', 'Manage suppliers, purchase orders, partial receiving, and payables')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {can('purchases.create') && (
            <>
              <button
                type="button"
                onClick={() => setShowAddSupplier(true)}
                className="px-3.5 py-2 rounded-xl glass-parchment text-xs font-semibold text-brand-primary"
              >
                + {t('مورد جديد', 'New Supplier')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPoSupplierId(suppliers[0]?.id || '');
                  setPoLines(products[0] ? [{ productId: products[0].id, orderedQty: 10, unitCost: products[0].purchase_cost }] : []);
                  setShowNewPo(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-primary text-brand-on-primary text-xs font-semibold"
              >
                <Plus className="w-4 h-4" />
                <span>{t('أمر شراء جديد', 'New Purchase Order')}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Suppliers Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {suppliers.map((s) => (
          <div key={s.id} className="glass-parchment rounded-2xl p-5 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-brand-primary" />
                <h3 className="font-bold text-brand-ink">{s.name}</h3>
              </div>
              <p className="text-xs text-brand-ink/75">
                {s.contact_person} · <span className="font-mono-tabular">{s.phone}</span>
              </p>
              <p className="text-xs text-brand-ink/60">{s.payment_terms}</p>
            </div>
            <div className="text-end">
              <p className="text-xs text-brand-ink/65">{t('الرصيد المستحق', 'Payable Balance')}</p>
              <p className="font-mono-tabular text-lg font-bold text-brand-primary">{formatEgp(s.balance, lang)}</p>
              {s.balance > 0 && can('purchases.approve') && (
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/suppliers/${s.id}/pay`, {
                      method: 'POST',
                      body: JSON.stringify({ amount: s.balance }),
                    });
                    notify('success', t('تم سداد رصيد المورد', 'Supplier balance settled'));
                    await loadAll();
                  }}
                  className="mt-1 text-xs font-semibold text-brand-accent hover:underline"
                >
                  {t('تسجيل سداد كامل', 'Settle Balance')}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Purchase Orders Table */}
      <div className="glass-parchment rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-brand-ink/10 font-bold text-brand-ink">
          {t('أوامر الشراء والتوريد', 'Purchase Orders')}
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm">{t('جاري التحميل...', 'Loading...')}</div>
        ) : pos.length === 0 ? (
          <div className="p-8 text-center text-sm text-brand-ink/65">{t('لا توجد أوامر شراء بعد', 'No purchase orders yet')}</div>
        ) : (
          <div className="divide-y divide-[#302724]/10">
            {pos.map((po) => (
              <div key={po.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="font-mono-tabular font-bold text-brand-primary">
                    {po.po_number} · <span className="font-sans text-brand-ink">{po.supplier_name}</span>
                  </p>
                  <p className="text-xs text-brand-ink/70">
                    {t('الحالة:', 'Status:')} <span className="font-semibold">{po.status}</span> ·{' '}
                    {po.items.length} {t('أصناف', 'items')} · {new Date(po.created_at).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-EG')}
                  </p>
                </div>

                <div className="flex items-center gap-4">
                  <div className="text-end">
                    <p className="font-mono-tabular font-bold text-brand-ink">{formatEgp(po.total_amount, lang)}</p>
                    <p className="text-xs text-brand-ink/65 font-mono-tabular">
                      {t('المدفوع:', 'Paid:')} {formatEgp(po.paid_amount, lang)}
                    </p>
                  </div>
                  {can('purchases.approve') && po.status !== 'received' && po.status !== 'cancelled' && (
                    <button
                      type="button"
                      onClick={() => {
                        setReceivingPo(po);
                        const map: Record<string, number> = {};
                        po.items.forEach((it) => {
                          map[it.id] = Math.max(0, it.ordered_qty - it.received_qty);
                        });
                        setReceiveQtyMap(map);
                        setReceivePaidNow(0);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-primary text-brand-on-primary text-xs font-semibold"
                    >
                      <PackageCheck className="w-4 h-4" />
                      <span>{t('استلام بالمخزن', 'Receive Stock')}</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add Supplier Modal */}
      {showAddSupplier && (
        <div className="fixed inset-0 z-50 bg-brand-ink/60 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreateSupplier} className="glass-parchment rounded-2xl max-w-md w-full p-6 space-y-3.5">
            <div className="flex items-center justify-between border-b border-brand-ink/15 pb-2">
              <h3 className="font-bold text-brand-primary">{t('إضافة مورد جديد', 'Add Supplier')}</h3>
              <button type="button" onClick={() => setShowAddSupplier(false)} aria-label={t('إغلاق', 'Close')}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              placeholder={t('اسم الشركة / المورد *', 'Supplier Name *')}
              value={supForm.name}
              onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
            />
            <input
              type="text"
              placeholder={t('الشخص المسؤول', 'Contact Person')}
              value={supForm.contactPerson}
              onChange={(e) => setSupForm({ ...supForm, contactPerson: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
            />
            <input
              type="tel"
              placeholder={t('رقم الهاتف', 'Phone')}
              value={supForm.phone}
              onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
            />
            <input
              type="text"
              placeholder={t('شروط السداد', 'Payment Terms')}
              value={supForm.paymentTerms}
              onChange={(e) => setSupForm({ ...supForm, paymentTerms: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddSupplier(false)} className="px-4 py-2 rounded-lg bg-white/80 text-xs">
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-brand-primary text-brand-on-primary text-xs font-semibold">
                {t('حفظ المورد', 'Save Supplier')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New PO Modal */}
      {showNewPo && (
        <div className="fixed inset-0 z-50 bg-brand-ink/60 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreatePo} className="glass-parchment rounded-2xl max-w-xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-brand-ink/15 pb-2">
              <h3 className="font-bold text-brand-primary">{t('إنشاء أمر شراء جديد', 'Create Purchase Order')}</h3>
              <button type="button" onClick={() => setShowNewPo(false)} aria-label={t('إغلاق', 'Close')}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">{t('المورد', 'Supplier')}</label>
              <select
                value={poSupplierId}
                onChange={(e) => setPoSupplierId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2 max-h-56 overflow-y-auto">
              {poLines.map((line, i) => (
                <div key={i} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={line.productId}
                    onChange={(e) => {
                      const prod = products.find((p) => p.id === e.target.value);
                      const next = [...poLines];
                      next[i] = { ...next[i], productId: e.target.value, unitCost: prod?.purchase_cost ?? 0 };
                      setPoLines(next);
                    }}
                    className="col-span-6 px-2.5 py-2 rounded-lg bg-white border border-brand-ink/20 text-xs"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {lang === 'ar' ? p.name_ar : p.name_en}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="1"
                    value={line.orderedQty}
                    onChange={(e) => {
                      const next = [...poLines];
                      next[i].orderedQty = Math.max(1, Number(e.target.value));
                      setPoLines(next);
                    }}
                    aria-label={t('الكمية', 'Qty')}
                    className="col-span-3 px-2 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular text-xs"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={line.unitCost}
                    onChange={(e) => {
                      const next = [...poLines];
                      next[i].unitCost = Math.max(0, Number(e.target.value));
                      setPoLines(next);
                    }}
                    aria-label={t('التكلفة', 'Cost')}
                    className="col-span-3 px-2 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular text-xs"
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  products[0] && setPoLines([...poLines, { productId: products[0].id, orderedQty: 5, unitCost: products[0].purchase_cost }])
                }
                className="text-xs font-semibold text-brand-primary hover:underline"
              >
                + {t('إضافة صنف آخر', 'Add Another Line')}
              </button>
            </div>

            <input
              type="text"
              placeholder={t('ملاحظات أمر الشراء', 'PO Notes')}
              value={poNotes}
              onChange={(e) => setPoNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewPo(false)} className="px-4 py-2 rounded-lg bg-white/80 text-xs">
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-brand-primary text-brand-on-primary text-xs font-semibold">
                {t('اعتماد أمر الشراء', 'Submit PO')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Receive PO Modal */}
      {receivingPo && (
        <div className="fixed inset-0 z-50 bg-brand-ink/60 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleReceivePo} className="glass-parchment rounded-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-brand-ink/15 pb-2">
              <h3 className="font-bold text-brand-primary">
                {t('استلام بضاعة أمر الشراء', 'Receive PO')}: {receivingPo.po_number}
              </h3>
              <button type="button" onClick={() => setReceivingPo(null)} aria-label={t('إغلاق', 'Close')}>
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 max-h-60 overflow-y-auto">
              {receivingPo.items.map((it) => {
                const rem = Math.max(0, it.ordered_qty - it.received_qty);
                return (
                  <div key={it.id} className="p-2.5 rounded-xl bg-white/80 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-semibold text-brand-ink">{lang === 'ar' ? it.name_ar : it.name_en}</p>
                      <p className="text-brand-ink/65 font-mono-tabular">
                        {t('المطلوب:', 'Ordered:')} {it.ordered_qty} · {t('المستلم سابقًا:', 'Received:')} {it.received_qty}
                      </p>
                    </div>
                    <input
                      type="number"
                      min="0"
                      max={rem}
                      value={receiveQtyMap[it.id] ?? rem}
                      onChange={(e) => setReceiveQtyMap({ ...receiveQtyMap, [it.id]: Math.min(rem, Math.max(0, Number(e.target.value))) })}
                      className="w-20 px-2 py-1.5 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular text-center"
                    />
                  </div>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">{t('المبلغ المدفوع للمورد عند الاستلام (ج.م)', 'Amount Paid Now (EGP)')}</label>
              <input
                type="number"
                min="0"
                step="0.5"
                value={receivePaidNow}
                onChange={(e) => setReceivePaidNow(Math.max(0, Number(e.target.value)))}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular text-sm"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReceivingPo(null)} className="px-4 py-2 rounded-lg bg-white/80 text-xs">
                {t('إلغاء', 'Cancel')}
              </button>
              <button type="submit" className="px-5 py-2 rounded-lg bg-brand-primary text-brand-on-primary text-xs font-semibold">
                {t('تأكيد الاستلام وإضافة للمخزون', 'Confirm Receiving')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
