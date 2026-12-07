import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Barcode,
  Download,
  Edit3,
  ImagePlus,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { generateInternalEan13 } from '../lib/barcodeEngine';
import { formatEgp } from '../lib/posCalculations';
import type { Product } from '../types/pos';
import { BarcodeSvg, ProductThumb } from './BarcodeSvg';

export function ProductsView({
  initialNewBarcode,
  onClearInitialBarcode,
}: {
  initialNewBarcode?: string;
  onClearInitialBarcode?: () => void;
}) {
  const { lang, t, apiFetch, meta, account, can, notify, refreshMeta } = useApp();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [isNewModal, setIsNewModal] = useState(false);
  const [labelProduct, setLabelProduct] = useState<Product | null>(null);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);

  const brandDisplayName =
    lang === 'ar'
      ? account?.nameAr || meta?.settings.business.nameAr || 'Severo'
      : account?.nameEn || meta?.settings.business.nameEn || 'Severo';

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('q', search.trim());
      if (showArchived) qs.set('archived', '1');
      const res = await apiFetch<{ products: Product[] }>(`/api/products?${qs.toString()}`);
      setProducts(res.products);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to load products');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, notify, search, showArchived]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    if (initialNewBarcode) {
      setIsNewModal(true);
      setEditingProduct({
        name_ar: '',
        name_en: '',
        description_ar: '',
        description_en: '',
        image_url: '',
        variants: [],
        sku: `SV-${Math.floor(1000 + Math.random() * 9000)}`,
        barcode: initialNewBarcode,
        secondary_barcodes: [],
        purchase_cost: 0,
        selling_price: 0,
        wholesale_price: 0,
        stock_qty: 1,
        min_stock: 5,
        unit: 'piece',
        tax_rate: 0,
        category_id: meta?.categories[0]?.id || '',
      });
      onClearInitialBarcode?.();
    }
  }, [initialNewBarcode, meta?.categories, onClearInitialBarcode]);

  async function handleUploadImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !editingProduct) return;
    if (file.size > 3 * 1024 * 1024) {
      notify('error', t('حجم الصورة يجب أن يكون أقل من 3 ميجابايت', 'Image size must be under 3 MB'));
      e.target.value = '';
      return;
    }
    setUploadingImg(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch<{ imageUrl: string }>('/api/uploads/product-image', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      });
      setEditingProduct((prev) => (prev ? { ...prev, image_url: res.imageUrl } : prev));
      notify('success', t('تم رفع صورة المنتج بنجاح', 'Product image uploaded'));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingImg(false);
      e.target.value = '';
    }
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProduct) return;
    setSaving(true);
    try {
      const cleanedVariants = (editingProduct.variants || [])
        .map((v) => ({ attr: String(v.attr || '').trim(), value: String(v.value || '').trim() }))
        .filter((v) => v.attr || v.value);

      const body = {
        nameAr: editingProduct.name_ar,
        nameEn: editingProduct.name_en,
        descriptionAr: editingProduct.description_ar || '',
        descriptionEn: editingProduct.description_en || '',
        imageUrl: editingProduct.image_url || '',
        variants: cleanedVariants,
        sku: editingProduct.sku,
        barcode: editingProduct.barcode,
        secondaryBarcodes: editingProduct.secondary_barcodes || [],
        categoryId: editingProduct.category_id || null,
        brand: editingProduct.brand || '',
        purchaseCost: Number(editingProduct.purchase_cost || 0),
        sellingPrice: Number(editingProduct.selling_price || 0),
        wholesalePrice: Number(editingProduct.wholesale_price || editingProduct.selling_price || 0),
        stockQty: Number(editingProduct.stock_qty || 0),
        minStock: Number(editingProduct.min_stock ?? 5),
        unit: editingProduct.unit || 'piece',
        taxRate: Number(editingProduct.tax_rate || 0),
        shelfLocation: editingProduct.shelf_location || '',
      };

      if (isNewModal) {
        await apiFetch('/api/products', { method: 'POST', body: JSON.stringify(body) });
        notify('success', t('تمت إضافة المنتج والباركود بنجاح', 'Product created successfully'));
      } else {
        await apiFetch(`/api/products/${editingProduct.id}`, { method: 'PUT', body: JSON.stringify(body) });
        notify('success', t('تم تحديث بيانات المنتج والصور والمقاسات', 'Product details updated'));
      }
      setEditingProduct(null);
      await loadProducts();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function handleArchive(p: Product) {
    try {
      await apiFetch(`/api/products/${p.id}/archive`, {
        method: 'POST',
        body: JSON.stringify({ archived: p.is_archived === 0 }),
      });
      notify('info', p.is_archived === 0 ? t('تمت أرشفة المنتج', 'Product archived') : t('تمت استعادة المنتج', 'Product restored'));
      await loadProducts();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Action failed');
    }
  }

  function handleExportCsv() {
    const headers = ['SKU', 'Barcode', 'Name_AR', 'Name_EN', 'Cost_EGP', 'Price_EGP', 'Stock', 'Unit'];
    const rows = products.map((p) => [
      p.sku,
      p.barcode,
      `"${p.name_ar.replace(/"/g, '""')}"`,
      `"${p.name_en.replace(/"/g, '""')}"`,
      p.purchase_cost,
      p.selling_price,
      p.stock_qty,
      p.unit,
    ]);
    const csv = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `severo-${(account?.code || 'catalog').toLowerCase()}-products-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportCsv(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const items = lines.slice(1).map((line) => {
      const cols = line.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
      return {
        sku: cols[0],
        barcode: cols[1],
        nameAr: cols[2],
        nameEn: cols[3] || cols[2],
        purchaseCost: Number(cols[4] || 0),
        sellingPrice: Number(cols[5] || 0),
        stockQty: Number(cols[6] || 0),
        unit: cols[7] || 'piece',
      };
    });
    try {
      const res = await apiFetch<{ imported: number; skipped: number }>('/api/products/bulk-import', {
        method: 'POST',
        body: JSON.stringify({ items }),
      });
      notify(
        'success',
        t(`تم استيراد ${res.imported} صنف (تخطي ${res.skipped} مكرر/غير مكتمل)`, `Imported ${res.imported} items (skipped ${res.skipped})`),
      );
      await loadProducts();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Import failed');
    }
    e.target.value = '';
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-ink">{t('المنتجات والباركود', 'Products & Barcodes')}</h1>
          <p className="text-sm text-brand-ink/70">
            {t(
              'إدارة الكتالوج، رفع الصور، الوصف، المقاسات والمواصفات، الأعداد، وطباعة الملصقات',
              'Manage catalog, product images, descriptions, sizes/variants, stock quantities, and labels',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl glass-parchment text-xs font-medium text-brand-ink"
          >
            <Download className="w-3.5 h-3.5 text-brand-primary" />
            <span>{t('تصدير CSV', 'Export CSV')}</span>
          </button>

          {can('products.create') && (
            <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl glass-parchment text-xs font-medium text-brand-ink cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-brand-primary" />
              <span>{t('استيراد CSV', 'Import CSV')}</span>
              <input type="file" accept=".csv" onChange={handleImportCsv} className="hidden" />
            </label>
          )}

          {can('products.create') && (
            <button
              type="button"
              onClick={() => {
                setIsNewModal(true);
                setEditingProduct({
                  name_ar: '',
                  name_en: '',
                  description_ar: '',
                  description_en: '',
                  image_url: '',
                  variants: [],
                  sku: `SV-${Math.floor(1000 + Math.random() * 9000)}`,
                  barcode: generateInternalEan13(Date.now()),
                  secondary_barcodes: [],
                  purchase_cost: 0,
                  selling_price: 0,
                  wholesale_price: 0,
                  stock_qty: 0,
                  min_stock: 5,
                  unit: 'piece',
                  tax_rate: 0,
                  category_id: meta?.categories[0]?.id || '',
                });
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-primary text-brand-on-primary text-xs font-semibold hover:bg-brand-primary-deep"
            >
              <Plus className="w-4 h-4" />
              <span>{t('إضافة منتج', 'Add Product')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter & Quick Category Add */}
      <div className="glass-parchment rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-brand-ink/50 absolute top-1/2 -translate-y-1/2 start-3" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('بحث بالاسم، الوصف، المقاس، SKU، أو الباركود...', 'Search by name, size, SKU, or barcode...')}
            className="w-full ps-9 pe-3 py-2 rounded-xl bg-white/85 border border-brand-ink/15 text-sm"
          />
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-brand-ink cursor-pointer">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="accent-brand-primary" />
          <span>{t('عرض المؤرشف', 'Show Archived')}</span>
        </label>

        {can('products.create') && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newCategoryName.trim()) return;
              await apiFetch('/api/categories', {
                method: 'POST',
                body: JSON.stringify({ nameAr: newCategoryName.trim(), nameEn: newCategoryName.trim() }),
              });
              setNewCategoryName('');
              await refreshMeta();
              notify('success', t('تمت إضافة التصنيف', 'Category added'));
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder={t('تصنيف جديد...', 'New category...')}
              className="px-3 py-1.5 rounded-lg bg-white/85 border border-brand-ink/15 text-xs"
            />
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-brand-accent text-brand-on-accent text-xs font-semibold">
              {t('إضافة تصنيف', 'Add Category')}
            </button>
          </form>
        )}
      </div>

      {/* Product Table */}
      <div className="glass-parchment rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-brand-ink/70">{t('جاري التحميل...', 'Loading catalog...')}</div>
        ) : products.length === 0 ? (
          <div className="p-10 text-center text-sm text-brand-ink/70">{t('لا توجد منتجات مطابقة', 'No products found')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-brand-primary/8 border-b border-brand-ink/10 text-xs text-brand-ink/75">
                  <th className="py-3 px-4 text-start font-semibold">{t('المنتج والوصف والمقاسات', 'Product, Description & Sizes')}</th>
                  <th className="py-3 px-3 text-start font-semibold">SKU / {t('الباركود', 'Barcode')}</th>
                  <th className="py-3 px-3 text-start font-semibold">{t('التصنيف', 'Category')}</th>
                  <th className="py-3 px-3 text-end font-semibold">{t('سعر البيع', 'Price')}</th>
                  <th className="py-3 px-3 text-end font-semibold">{t('العدد المتاح', 'Stock Qty')}</th>
                  <th className="py-3 px-4 text-end font-semibold">{t('إجراءات', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-ink/10">
                {products.map((p) => {
                  const desc = lang === 'ar' ? p.description_ar || p.description_en : p.description_en || p.description_ar;
                  return (
                    <tr key={p.id} className="hover:bg-white/45 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-start gap-3">
                          <ProductThumb src={p.image_url} alt={p.name_ar} className="w-12 h-12 shrink-0" />
                          <div className="min-w-0 space-y-1">
                            <p className="font-semibold text-brand-ink">{lang === 'ar' ? p.name_ar : p.name_en}</p>
                            {desc && <p className="text-xs text-brand-ink/70 line-clamp-1">{desc}</p>}
                            {Array.isArray(p.variants) && p.variants.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {p.variants.map((v, i) => (
                                  <span
                                    key={i}
                                    className="px-1.5 py-0.5 rounded bg-brand-primary/10 text-brand-primary text-[10px] font-medium"
                                  >
                                    {v.attr ? `${v.attr}: ` : ''}
                                    {v.value}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono-tabular text-xs">
                        <p className="font-semibold text-brand-ink">{p.sku}</p>
                        <p className="text-brand-primary">{p.barcode}</p>
                      </td>
                      <td className="py-3 px-3 text-xs text-brand-ink/80">
                        {lang === 'ar' ? p.category_name_ar || '—' : p.category_name_en || '—'}
                      </td>
                      <td className="py-3 px-3 text-end font-mono-tabular font-semibold text-brand-primary">
                        {formatEgp(p.selling_price, lang)}
                      </td>
                      <td className="py-3 px-3 text-end font-mono-tabular">
                        <span className={p.stock_qty <= p.min_stock ? 'text-[#9B2C2C] font-bold' : 'text-brand-ink'}>
                          {p.stock_qty}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setLabelProduct(p)}
                            title={t('ملصق باركود', 'Barcode Label')}
                            aria-label={`Print barcode label for ${p.name_en}`}
                            className="p-1.5 rounded-lg hover:bg-brand-primary/10 text-brand-primary"
                          >
                            <Barcode className="w-4 h-4" />
                          </button>
                          {can('products.edit') && (
                            <button
                              type="button"
                              onClick={() => {
                                setIsNewModal(false);
                                setEditingProduct({ ...p, variants: Array.isArray(p.variants) ? [...p.variants] : [] });
                              }}
                              aria-label={`Edit ${p.name_en}`}
                              className="p-1.5 rounded-lg hover:bg-brand-primary/10 text-brand-ink"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          )}
                          {can('products.delete') && (
                            <button
                              type="button"
                              onClick={() => void handleArchive(p)}
                              aria-label={`Archive ${p.name_en}`}
                              className="p-1.5 rounded-lg hover:bg-[#9B2C2C]/10 text-[#9B2C2C]"
                            >
                              <Archive className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Product Modal */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 bg-brand-ink/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" role="dialog" aria-modal="true">
          <form onSubmit={handleSaveProduct} className="glass-parchment rounded-2xl max-w-3xl w-full p-6 space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-brand-ink/15 pb-3">
              <h2 className="text-lg font-bold text-brand-primary">
                {isNewModal ? t('إضافة منتج جديد', 'Create New Product') : t('تعديل المنتج والصور والمقاسات', 'Edit Product, Images & Sizes')}
              </h2>
              <button type="button" onClick={() => setEditingProduct(null)} aria-label={t('إغلاق', 'Close')}>
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Product Image Upload + URL */}
            <div className="p-3.5 rounded-xl bg-white/75 border border-brand-ink/15 flex flex-wrap items-center gap-4">
              <ProductThumb
                src={editingProduct.image_url}
                alt={editingProduct.name_ar || 'Preview'}
                className="w-20 h-20 shrink-0"
              />
              <div className="flex-1 min-w-[200px] space-y-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-primary text-brand-on-primary font-semibold cursor-pointer hover:bg-brand-primary-deep">
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>{uploadingImg ? t('جاري الرفع...', 'Uploading...') : t('رفع صورة من الجهاز', 'Upload Image')}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleUploadImage}
                      disabled={uploadingImg}
                      className="hidden"
                    />
                  </label>
                  {editingProduct.image_url && (
                    <button
                      type="button"
                      onClick={() => setEditingProduct({ ...editingProduct, image_url: '' })}
                      className="px-2.5 py-1.5 rounded-lg bg-[#9B2C2C]/10 text-[#9B2C2C] font-semibold"
                    >
                      {t('إزالة الصورة', 'Remove')}
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  dir="ltr"
                  value={editingProduct.image_url || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, image_url: e.target.value })}
                  placeholder={t('أو رابط الصورة (اختياري)...', 'Or paste image URL (optional)...')}
                  className="w-full px-3 py-1.5 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div>
                <label className="block text-xs font-medium mb-1">{t('عنوان / اسم المنتج بالعربية *', 'Product Title (AR) *')}</label>
                <input
                  type="text"
                  required
                  value={editingProduct.name_ar || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, name_ar: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('عنوان / اسم المنتج بالإنجليزية', 'Product Title (EN)')}</label>
                <input
                  type="text"
                  dir="ltr"
                  value={editingProduct.name_en || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, name_en: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('الوصف بالعربية', 'Description (AR)')}</label>
                <textarea
                  rows={2}
                  value={editingProduct.description_ar || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, description_ar: e.target.value })}
                  placeholder={t('وصف مختصر أو مواصفات المنتج...', 'Product details or specifications...')}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('الوصف بالإنجليزية', 'Description (EN)')}</label>
                <textarea
                  rows={2}
                  dir="ltr"
                  value={editingProduct.description_en || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, description_en: e.target.value })}
                  placeholder="Optional English product description..."
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">SKU *</label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={editingProduct.sku || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, sku: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('الباركود الرئيسي *', 'Primary Barcode *')}</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={editingProduct.barcode || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, barcode: e.target.value })}
                    className="flex-1 px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
                  />
                  <button
                    type="button"
                    onClick={() => setEditingProduct({ ...editingProduct, barcode: generateInternalEan13(Date.now()) })}
                    className="px-2.5 py-2 rounded-lg bg-brand-secondary/20 text-xs font-semibold text-brand-ink whitespace-nowrap"
                  >
                    {t('توليد', 'Gen EAN')}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('التصنيف', 'Category')}</label>
                <select
                  value={editingProduct.category_id || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, category_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                >
                  <option value="">{t('بدون تصنيف', 'Uncategorized')}</option>
                  {(meta?.categories || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {lang === 'ar' ? c.name_ar : c.name_en}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('الوحدة', 'Unit')}</label>
                <select
                  value={editingProduct.unit || 'piece'}
                  onChange={(e) => setEditingProduct({ ...editingProduct, unit: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                >
                  <option value="piece">{t('قطعة', 'Piece')}</option>
                  <option value="pack">{t('عبوة / باكت', 'Pack')}</option>
                  <option value="box">{t('علبة / كرتونة', 'Box')}</option>
                  <option value="set">{t('طقم', 'Set')}</option>
                  <option value="ream">{t('رزمة ورق', 'Ream')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('تكلفة الشراء (ج.م)', 'Purchase Cost (EGP)')}</label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={editingProduct.purchase_cost ?? 0}
                  onChange={(e) => setEditingProduct({ ...editingProduct, purchase_cost: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('سعر البيع (ج.م) *', 'Selling Price (EGP) *')}</label>
                <input
                  type="number"
                  required
                  min="0"
                  step="0.5"
                  value={editingProduct.selling_price ?? 0}
                  onChange={(e) => setEditingProduct({ ...editingProduct, selling_price: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('العدد / الكمية المتاحة بالمخزون', 'Available Stock Quantity')}</label>
                <input
                  type="number"
                  min="0"
                  value={editingProduct.stock_qty ?? 0}
                  onChange={(e) => setEditingProduct({ ...editingProduct, stock_qty: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">{t('الحد الأدنى للتنبيه', 'Min Stock Alert')}</label>
                <input
                  type="number"
                  min="0"
                  value={editingProduct.min_stock ?? 5}
                  onChange={(e) => setEditingProduct({ ...editingProduct, min_stock: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
                />
              </div>
            </div>

            {/* Sizes / Variants Builder */}
            <div className="p-3.5 rounded-xl bg-white/75 border border-brand-ink/15 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-brand-primary">{t('المقاسات والمواصفات (Sizes & Variants)', 'Sizes & Specifications')}</span>
                <button
                  type="button"
                  onClick={() =>
                    setEditingProduct({
                      ...editingProduct,
                      variants: [...(editingProduct.variants || []), { attr: t('المقاس', 'Size'), value: '' }],
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-primary/10 text-brand-primary font-semibold hover:bg-brand-primary hover:text-brand-on-primary transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('إضافة مقاس / مواصفة', 'Add Size / Variant')}</span>
                </button>
              </div>
              {(editingProduct.variants || []).length === 0 ? (
                <p className="text-brand-ink/60">{t('لا توجد مقاسات أو مواصفات مضافة بعد (مثل A4، Pro Max، 256GB).', 'No sizes or specs added yet (e.g., A4, Pro Max, 256GB).')}</p>
              ) : (
                <div className="space-y-2">
                  {(editingProduct.variants || []).map((variant, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={variant.attr}
                        onChange={(e) => {
                          const next = [...(editingProduct.variants || [])];
                          next[idx] = { ...next[idx], attr: e.target.value };
                          setEditingProduct({ ...editingProduct, variants: next });
                        }}
                        placeholder={t('الخاصية (المقاس / اللون)', 'Attribute (Size / Color)')}
                        className="w-1/3 px-2.5 py-1.5 rounded-lg bg-white border border-brand-ink/20"
                      />
                      <input
                        type="text"
                        value={variant.value}
                        onChange={(e) => {
                          const next = [...(editingProduct.variants || [])];
                          next[idx] = { ...next[idx], value: e.target.value };
                          setEditingProduct({ ...editingProduct, variants: next });
                        }}
                        placeholder={t('القيمة (مثل XL أو 256GB)', 'Value (e.g. XL or 256GB)')}
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-brand-ink/20"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = (editingProduct.variants || []).filter((_, i) => i !== idx);
                          setEditingProduct({ ...editingProduct, variants: next });
                        }}
                        aria-label={t('حذف المقاس', 'Remove variant')}
                        className="p-1.5 rounded-lg text-[#9B2C2C] hover:bg-[#9B2C2C]/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-brand-ink/10">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="px-4 py-2 rounded-xl bg-white/80 text-sm font-medium"
              >
                {t('إلغاء', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={saving || uploadingImg}
                className="px-5 py-2 rounded-xl bg-brand-primary text-brand-on-primary text-sm font-semibold hover:bg-brand-primary-deep disabled:opacity-50"
              >
                {saving ? t('جاري الحفظ...', 'Saving...') : t('حفظ المنتج', 'Save Product')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Barcode Label Modal */}
      {labelProduct && (
        <div className="fixed inset-0 z-50 bg-brand-ink/60 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="glass-parchment rounded-2xl max-w-sm w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-brand-primary">{t('طباعة ملصق الباركود', 'Print Barcode Label')}</h3>
              <button type="button" onClick={() => setLabelProduct(null)} aria-label={t('إغلاق', 'Close')}>
                <X className="w-4 h-4" />
              </button>
            </div>

            <div id="printable-receipt" className="bg-white p-4 rounded-xl border border-brand-ink/15 text-center space-y-2">
              <p className="font-wordmark text-base text-brand-primary">{brandDisplayName}</p>
              <p className="text-xs font-semibold text-brand-ink">
                {lang === 'ar' ? labelProduct.name_ar : labelProduct.name_en}
              </p>
              <BarcodeSvg value={labelProduct.barcode} height={46} />
              <p className="font-mono-tabular text-sm font-bold text-brand-ink">
                {formatEgp(labelProduct.selling_price, lang)}
              </p>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="w-full py-2.5 rounded-xl bg-brand-primary text-brand-on-primary text-sm font-semibold flex items-center justify-center gap-2"
            >
              <Printer className="w-4 h-4" />
              <span>{t('طباعة الملصق', 'Print Label')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
