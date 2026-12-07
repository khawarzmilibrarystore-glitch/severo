import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  Calculator,
  CheckCircle2,
  Coins,
  CreditCard,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  UserCheck,
  UserPlus,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  calculateCartTotals,
  calculateCoinsEarned,
  calculatePaymentsAndChange,
  calculateTenderBreakdown,
  coinsToEgpValue,
  DEFAULT_COINS_EARNED_PER_EGP,
  DEFAULT_COINS_PER_ONE_EGP,
  egpToCoinsRequired,
  formatEgp,
  roundEgp,
  type DiscountType,
  type PaymentEntry,
} from '../lib/posCalculations';
import { DEFAULT_SCANNER_CONFIG, normalizeScannedBarcode } from '../lib/barcodeEngine';
import { enqueueOfflineSale, loadCatalogSnapshot, saveCatalogSnapshot } from '../lib/offlineQueue';
import { canApplyDiscountPercent } from '../lib/rbac';
import type { Customer, Product, SaleRecord } from '../types/pos';
import { ProductThumb } from './BarcodeSvg';
import { ReceiptModal } from './ReceiptModal';

interface CartItemState {
  lineId: string;
  product: Product;
  quantity: number;
  unitPrice: number;
  discountType: DiscountType;
  discountValue: number;
}

interface HeldSale {
  id: string;
  createdAt: string;
  customerId: string | null;
  customerName?: string;
  items: CartItemState[];
  cartDiscountType: DiscountType;
  cartDiscountValue: number;
  notes: string;
}

function playScanTone(success = true) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = success ? 980 : 320;
    gain.gain.value = 0.06;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (success ? 0.09 : 0.18));
  } catch {
    // Ignore audio context restriction
  }
}

export function PosTerminalView({ onQuickCreateProduct }: { onQuickCreateProduct: (barcode: string) => void }) {
  const {
    lang,
    t,
    user,
    account,
    apiFetch,
    meta,
    activeShift,
    can,
    isOffline,
    simulatedOffline,
    setSimulatedOffline,
    offlineQueue,
    refreshOfflineQueue,
    syncOfflineSales,
    notify,
  } = useApp();

  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const [barcodeInput, setBarcodeInput] = useState('');
  const [scanFlash, setScanFlash] = useState(false);
  const [lastScannedMsg, setLastScannedMsg] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [priceTier, setPriceTier] = useState<'retail' | 'wholesale'>('retail');

  const [cart, setCart] = useState<CartItemState[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [cartDiscountType, setCartDiscountType] = useState<DiscountType>('fixed');
  const [cartDiscountValue, setCartDiscountValue] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [heldSales, setHeldSales] = useState<HeldSale[]>([]);
  const [showHeldDrawer, setShowHeldDrawer] = useState(false);

  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [payments, setPayments] = useState<PaymentEntry[]>([{ method: 'cash', amount: 0 }]);
  const [fastTenderInput, setFastTenderInput] = useState('');
  const [submittingSale, setSubmittingSale] = useState(false);
  const [completedReceipt, setCompletedReceipt] = useState<SaleRecord | null>(null);

  // Fast Customer Code Search & Inline Quick Coding
  const [customerCodeQuery, setCustomerCodeQuery] = useState('');
  const [showQuickCustCart, setShowQuickCustCart] = useState(false);
  const [showQuickCustPay, setShowQuickCustPay] = useState(false);
  const [quickCustName, setQuickCustName] = useState('');
  const [quickCustPhone, setQuickCustPhone] = useState('');
  const [quickCustMethod, setQuickCustMethod] = useState('cash');
  const [quickCustCode, setQuickCustCode] = useState('');
  const [savingQuickCust, setSavingQuickCust] = useState(false);

  const scannerRef = useRef<HTMLInputElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const scannerCfg = meta?.settings.scanner ?? DEFAULT_SCANNER_CONFIG;
  const coinsPerOneEgp = meta?.settings.business.coinsPerOneEgp ?? DEFAULT_COINS_PER_ONE_EGP;
  const coinsEarnedRate = meta?.settings.business.coinsEarnedPerEgp ?? DEFAULT_COINS_EARNED_PER_EGP;
  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId],
  );

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      if (!isOffline) {
        const [pRes, cRes] = await Promise.all([
          apiFetch<{ products: Product[] }>('/api/products'),
          can('customers.view') ? apiFetch<{ customers: Customer[] }>('/api/customers') : Promise.resolve({ customers: [] }),
        ]);
        setProducts(pRes.products.filter((p) => p.status === 'active'));
        setCustomers(cRes.customers);
        await saveCatalogSnapshot('products', pRes.products);
        await saveCatalogSnapshot('customers', cRes.customers);
      } else {
        const cachedP = await loadCatalogSnapshot<Product[]>('products');
        const cachedC = await loadCatalogSnapshot<Customer[]>('customers');
        if (cachedP?.data) setProducts(cachedP.data.filter((p) => p.status === 'active'));
        if (cachedC?.data) setCustomers(cachedC.data);
      }
    } catch {
      const cachedP = await loadCatalogSnapshot<Product[]>('products');
      if (cachedP?.data) setProducts(cachedP.data);
    } finally {
      setLoadingCatalog(false);
    }
  }, [apiFetch, can, isOffline]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const focusScanner = useCallback(() => {
    if (scannerCfg.enabled && !showPaymentModal && !unknownBarcode && !completedReceipt) {
      scannerRef.current?.focus();
    }
  }, [scannerCfg.enabled, showPaymentModal, unknownBarcode, completedReceipt]);

  useEffect(() => {
    focusScanner();
  }, [focusScanner]);

  const totals = useMemo(() => {
    return calculateCartTotals(
      cart.map((c) => ({
        productId: c.product.id,
        quantity: c.quantity,
        unitPrice: c.unitPrice,
        unitCost: c.product.purchase_cost,
        discountType: c.discountType,
        discountValue: c.discountValue,
        taxRate: c.product.tax_rate,
        taxInclusive: meta?.settings.business.taxInclusive ?? true,
      })),
      cartDiscountType,
      cartDiscountValue,
    );
  }, [cart, cartDiscountType, cartDiscountValue, meta?.settings.business.taxInclusive]);

  const discountPct = totals.grossSubtotal > 0 ? (totals.totalDiscount / totals.grossSubtotal) * 100 : 0;
  const discountAuthority = canApplyDiscountPercent(user, discountPct);

  const addProductToCart = useCallback(
    (product: Product, fromBarcode = false) => {
      const unitPrice = priceTier === 'wholesale' && product.wholesale_price > 0 ? product.wholesale_price : product.selling_price;
      const allowNeg = meta?.settings.stockPolicy.allowNegativeStock ?? false;

      setCart((prev) => {
        const existingIdx = prev.findIndex((c) => c.product.id === product.id);
        const currentQtyInCart = existingIdx >= 0 ? prev[existingIdx].quantity : 0;
        if (!allowNeg && product.stock_qty <= currentQtyInCart && !isOffline) {
          notify(
            'warning',
            t(`الكمية المتاحة في المخزون (${product.stock_qty}) غير كافية`, `Insufficient stock (${product.stock_qty} available)`),
          );
          return prev;
        }

        if (existingIdx >= 0 && (!fromBarcode || scannerCfg.duplicateBehavior === 'increment')) {
          const next = [...prev];
          next[existingIdx] = { ...next[existingIdx], quantity: roundEgp(next[existingIdx].quantity + 1) };
          return next;
        }

        return [
          ...prev,
          {
            lineId: `${product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            product,
            quantity: 1,
            unitPrice,
            discountType: 'fixed',
            discountValue: 0,
          },
        ];
      });

      if (fromBarcode) {
        setScanFlash(true);
        setTimeout(() => setScanFlash(false), 340);
        if (scannerCfg.playSoundOnScan) playScanTone(true);
        setLastScannedMsg(`${lang === 'ar' ? product.name_ar : product.name_en} (${product.barcode})`);
      }
    },
    [isOffline, lang, meta?.settings.stockPolicy.allowNegativeStock, notify, priceTier, scannerCfg.duplicateBehavior, scannerCfg.playSoundOnScan, t],
  );

  const handleBarcodeSubmit = useCallback(
    (rawInput: string) => {
      const code = normalizeScannedBarcode(rawInput, scannerCfg.stripPrefix);
      setBarcodeInput('');
      if (!code) return;

      const match = products.find(
        (p) => p.barcode === code || p.sku === code || (p.secondary_barcodes || []).includes(code),
      );
      if (match) {
        addProductToCart(match, true);
      } else {
        if (scannerCfg.playSoundOnScan) playScanTone(false);
        setUnknownBarcode(code);
      }
      setTimeout(() => focusScanner(), 20);
    },
    [addProductToCart, focusScanner, products, scannerCfg.playSoundOnScan, scannerCfg.stripPrefix],
  );

  const selectCustomerProfile = useCallback(
    (cust: Customer | null) => {
      if (!cust) {
        setSelectedCustomerId('');
        return;
      }
      setSelectedCustomerId(cust.id);
      if (cust.discount_percent > 0) {
        setCartDiscountType('percent');
        setCartDiscountValue(cust.discount_percent);
      }
    },
    [],
  );

  const handleCustomerCodeLookup = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const q = customerCodeQuery.trim();
      if (!q) return;

      const qLower = q.toLowerCase();
      let found =
        customers.find((c) => c.code.toLowerCase() === qLower || c.phone === q) ||
        customers.find((c) => c.code.toLowerCase().includes(qLower) || c.full_name.toLowerCase().includes(qLower));

      if (!found && !isOffline) {
        try {
          const res = await apiFetch<{ customer: Customer }>(`/api/customers/by-code/${encodeURIComponent(q)}`);
          found = res.customer;
          setCustomers((prev) => [found!, ...prev.filter((c) => c.id !== found!.id)]);
        } catch {
          found = undefined;
        }
      }

      if (found) {
        selectCustomerProfile(found);
        setCustomerCodeQuery('');
        const coinsEgp = coinsToEgpValue(found.loyalty_points, coinsPerOneEgp);
        notify(
          'success',
          t(
            `تم استدعاء العميل ${found.full_name} (${found.code}) — ${found.loyalty_points.toLocaleString()} كوين (${formatEgp(coinsEgp, lang)})`,
            `Loaded ${found.full_name} (${found.code}) — ${found.loyalty_points.toLocaleString()} Coins (${formatEgp(coinsEgp, lang)})`,
          ),
        );
      } else {
        notify('warning', t(`لم يتم العثور على عميل بالكود "${q}"`, `No customer matched code "${q}"`));
      }
    },
    [apiFetch, coinsPerOneEgp, customerCodeQuery, customers, isOffline, lang, notify, selectCustomerProfile, t],
  );

  const handleQuickCreateCustomer = useCallback(
    async (e: React.FormEvent, applyInsidePaymentModal = false) => {
      e.preventDefault();
      if (!quickCustName.trim() || !quickCustPhone.trim() || savingQuickCust) return;

      // Check local duplicate phone first so cashier can select them in 1 click
      const dupLocal = customers.find((c) => c.phone === quickCustPhone.trim());
      if (dupLocal) {
        selectCustomerProfile(dupLocal);
        setShowQuickCustCart(false);
        setShowQuickCustPay(false);
        notify(
          'info',
          t(
            `العميل مسجل بالفعل بكود ${dupLocal.code} — تم اختياره تلقائياً`,
            `Customer already coded as ${dupLocal.code} — selected automatically`,
          ),
        );
        return;
      }

      setSavingQuickCust(true);
      try {
        const res = await apiFetch<{ customer: Customer }>('/api/customers/quick', {
          method: 'POST',
          body: JSON.stringify({
            fullName: quickCustName.trim(),
            phone: quickCustPhone.trim(),
            preferredPaymentMethod: quickCustMethod,
            code: quickCustCode.trim() || undefined,
          }),
        });
        setCustomers((prev) => [res.customer, ...prev]);
        selectCustomerProfile(res.customer);
        if (applyInsidePaymentModal) {
          const pref = res.customer.preferred_payment_method || 'cash';
          if (pref !== 'coins') {
            setPayments([{ method: pref, amount: totals.grandTotal }]);
          }
        }
        setQuickCustName('');
        setQuickCustPhone('');
        setQuickCustCode('');
        setQuickCustMethod('cash');
        setShowQuickCustCart(false);
        setShowQuickCustPay(false);
        notify(
          'success',
          t(
            `تم تكويد العميل بكود ثابت: ${res.customer.code}`,
            `Customer coded with permanent code: ${res.customer.code}`,
          ),
        );
      } catch (err) {
        // Fallback: if phone already existed on server, try loading by phone
        try {
          const existing = await apiFetch<{ customer: Customer }>(
            `/api/customers/by-code/${encodeURIComponent(quickCustPhone.trim())}`,
          );
          setCustomers((prev) => [existing.customer, ...prev.filter((c) => c.id !== existing.customer.id)]);
          selectCustomerProfile(existing.customer);
          setShowQuickCustCart(false);
          setShowQuickCustPay(false);
          notify(
            'info',
            t(`العميل مسجل بالفعل (${existing.customer.code}) وتم تحديده`, `Loaded existing customer (${existing.customer.code})`),
          );
        } catch {
          notify('error', err instanceof Error ? err.message : t('تعذر حفظ العميل', 'Failed to save customer'));
        }
      } finally {
        setSavingQuickCust(false);
      }
    },
    [
      apiFetch,
      customers,
      notify,
      quickCustCode,
      quickCustMethod,
      quickCustName,
      quickCustPhone,
      savingQuickCust,
      selectCustomerProfile,
      t,
      totals.grandTotal,
    ],
  );

  const handleOpenPayment = useCallback(() => {
    if (cart.length === 0) return;
    if (!discountAuthority.allowed) {
      notify(
        'error',
        t(
          `نسبة الخصم تتجاوز الحد المسموح لك (${user?.maxDiscountPercent ?? 0}%) وتتطلب اعتماد مشرف`,
          `Discount exceeds your allowed limit (${user?.maxDiscountPercent ?? 0}%) and requires supervisor approval`,
        ),
      );
      return;
    }

    const prefMethod = selectedCustomer?.preferred_payment_method || 'cash';
    if (prefMethod === 'coins' && selectedCustomer) {
      const custCoinsEgp = coinsToEgpValue(selectedCustomer.loyalty_points, coinsPerOneEgp);
      if (custCoinsEgp >= totals.grandTotal) {
        setPayments([{ method: 'coins', amount: totals.grandTotal }]);
      } else if (custCoinsEgp > 0) {
        setPayments([
          { method: 'coins', amount: custCoinsEgp },
          { method: 'cash', amount: roundEgp(totals.grandTotal - custCoinsEgp) },
        ]);
      } else {
        setPayments([{ method: 'cash', amount: totals.grandTotal }]);
      }
    } else {
      setPayments([{ method: prefMethod, amount: totals.grandTotal }]);
    }
    setFastTenderInput('');
    setShowQuickCustPay(false);
    setShowPaymentModal(true);
  }, [
    cart.length,
    coinsPerOneEgp,
    discountAuthority.allowed,
    notify,
    selectedCustomer,
    t,
    totals.grandTotal,
    user?.maxDiscountPercent,
  ]);

  const handleHoldSale = useCallback(() => {
    if (cart.length === 0) return;
    const cust = customers.find((c) => c.id === selectedCustomerId);
    const held: HeldSale = {
      id: `hold-${Date.now()}`,
      createdAt: new Date().toISOString(),
      customerId: selectedCustomerId || null,
      customerName: cust?.full_name,
      items: cart,
      cartDiscountType,
      cartDiscountValue,
      notes,
    };
    setHeldSales((prev) => [held, ...prev]);
    setCart([]);
    setSelectedCustomerId('');
    setCartDiscountValue(0);
    setNotes('');
    notify('info', t('تم تعليق الفاتورة بنجاح', 'Sale placed on hold'));
    focusScanner();
  }, [cart, cartDiscountType, cartDiscountValue, customers, focusScanner, notes, notify, selectedCustomerId, t]);

  // Keyboard Shortcuts: F2 Focus Scanner, F4 Search, F8 Hold, F9 Checkout
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        scannerRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'F8') {
        e.preventDefault();
        handleHoldSale();
      } else if (e.key === 'F9') {
        e.preventDefault();
        handleOpenPayment();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleHoldSale, handleOpenPayment]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'all' && p.category_id !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name_ar.toLowerCase().includes(q) ||
        p.name_en.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
      );
    });
  }, [products, searchQuery, selectedCategory]);

  const paymentSummary = useMemo(
    () => calculatePaymentsAndChange(totals.grandTotal, payments),
    [payments, totals.grandTotal],
  );

  const fastTenderBreakdown = useMemo(() => {
    const num = fastTenderInput.trim() === '' ? paymentSummary.totalPaid : Number(fastTenderInput) || 0;
    return calculateTenderBreakdown(totals.grandTotal, num);
  }, [fastTenderInput, paymentSummary.totalPaid, totals.grandTotal]);

  const coinsPaymentInfo = useMemo(() => {
    const coinsPaidEgp = roundEgp(
      payments.filter((p) => p.method === 'coins').reduce((s, p) => s + Math.max(0, Number(p.amount) || 0), 0),
    );
    const coinsRequired = egpToCoinsRequired(coinsPaidEgp, coinsPerOneEgp);
    const availableCoins = selectedCustomer?.loyalty_points ?? 0;
    const availableEgp = coinsToEgpValue(availableCoins, coinsPerOneEgp);
    const eligibleEgpForEarn = Math.max(0, roundEgp(totals.grandTotal - coinsPaidEgp));
    const estimatedEarned = selectedCustomer ? calculateCoinsEarned(eligibleEgpForEarn, coinsEarnedRate) : 0;
    return {
      coinsPaidEgp,
      coinsRequired,
      availableCoins,
      availableEgp,
      estimatedEarned,
      exceedsBalance: coinsPaidEgp > 0 && (!selectedCustomer || coinsRequired > availableCoins),
    };
  }, [coinsEarnedRate, coinsPerOneEgp, payments, selectedCustomer, totals.grandTotal]);

  async function handleCompleteSale(e: React.FormEvent) {
    e.preventDefault();
    if (submittingSale || cart.length === 0) return;

    const hasCredit = payments.some((p) => p.method === 'credit' && p.amount > 0);
    if ((hasCredit || !paymentSummary.isFullyPaid) && !selectedCustomerId) {
      notify('error', t('يجب تحديد العميل عند البيع الآجل أو الدفع الجزئي', 'Customer selection is required for credit or partial payment'));
      return;
    }
    if (coinsPaymentInfo.coinsPaidEgp > 0 && !selectedCustomerId) {
      notify('error', t('يجب اختيار أو تكويد العميل للدفع بالكازيونات', 'Select or register a customer to pay with Kazionat Coins'));
      return;
    }
    if (coinsPaymentInfo.exceedsBalance) {
      notify(
        'error',
        t(
          `رصيد الكازيونات غير كافٍ (المتاح: ${coinsPaymentInfo.availableCoins.toLocaleString()} كوين، المطلوب: ${coinsPaymentInfo.coinsRequired.toLocaleString()} كوين)`,
          `Insufficient Coins (Available: ${coinsPaymentInfo.availableCoins.toLocaleString()}, Required: ${coinsPaymentInfo.coinsRequired.toLocaleString()})`,
        ),
      );
      return;
    }

    setSubmittingSale(true);
    const clientTxId = `pos-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const payload = {
      clientTxId,
      branchId: user?.branchId || 'br-main',
      registerId: activeShift?.register_id || user?.registerId || 'reg-1',
      shiftId: activeShift?.id || null,
      customerId: selectedCustomerId || null,
      cartDiscountType,
      cartDiscountValue,
      notes,
      payments,
      items: cart.map((c) => ({
        productId: c.product.id,
        quantity: c.quantity,
        manualPrice: c.unitPrice,
        discountType: c.discountType,
        discountValue: c.discountValue,
      })),
    };

    try {
      if (isOffline) {
        await enqueueOfflineSale({
          clientTxId,
          createdAt: new Date().toISOString(),
          payload,
          status: 'pending',
          retryCount: 0,
        });
        await refreshOfflineQueue();
        notify(
          'warning',
          t('تم حفظ الفاتورة محليًا في وضع عدم الاتصال وستتم مزامنتها تلقائيًا عند عودة الشبكة', 'Sale saved offline in IndexedDB queue and will sync automatically when online'),
        );
        setCart([]);
        setSelectedCustomerId('');
        setCartDiscountValue(0);
        setNotes('');
        setShowPaymentModal(false);
        return;
      }

      const res = await apiFetch<{ sale: SaleRecord }>('/api/sales', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setCart([]);
      setSelectedCustomerId('');
      setCartDiscountValue(0);
      setNotes('');
      setShowPaymentModal(false);
      setCompletedReceipt(res.sale);
      notify('success', t(`تم إتمام البيع بنجاح — فاتورة ${res.sale.invoice_number}`, `Sale completed — Invoice ${res.sale.invoice_number}`));
      void loadCatalog();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Checkout error');
    } finally {
      setSubmittingSale(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Top POS Status & Scanner Bar */}
      <div className="glass-parchment rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex-1 min-w-[260px]">
          <label htmlFor="pos-barcode-input" className="block text-xs font-semibold text-brand-primary mb-1">
            {t('ماسح الباركود المباشر (F2)', 'Direct Barcode Scanner Input (F2)')}
          </label>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleBarcodeSubmit(barcodeInput);
            }}
            className="flex items-center gap-2"
          >
            <div className={`relative flex-1 rounded-xl ${scanFlash ? 'animate-scan-flash' : ''}`}>
              <Barcode className="w-4 h-4 text-brand-primary absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                ref={scannerRef}
                id="pos-barcode-input"
                type="text"
                dir="ltr"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (scannerCfg.suffixKey === 'Tab' && e.key === 'Tab') {
                    e.preventDefault();
                    handleBarcodeSubmit(barcodeInput);
                  }
                }}
                placeholder={t('امسح الباركود أو اكتب الرقم واضغط Enter...', 'Scan barcode or type SKU/EAN and press Enter...')}
                className="w-full ps-9 pe-3 py-2.5 rounded-xl bg-white border-2 border-brand-primary/35 focus:border-brand-primary focus:outline-none font-mono-tabular text-sm"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-brand-primary text-brand-on-primary text-sm font-semibold hover:bg-brand-primary-deep whitespace-nowrap"
            >
              {t('إضافة', 'Add')}
            </button>
          </form>
          {lastScannedMsg && (
            <p className="text-[11px] text-brand-primary mt-1 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{t('آخر مسح:', 'Last scanned:')} {lastScannedMsg}</span>
            </p>
          )}
        </div>

        {/* Connectivity & Offline Sync Controls + Shortcut Legend */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSimulatedOffline(!simulatedOffline)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
              isOffline
                ? 'bg-brand-accent text-brand-on-accent border-brand-accent'
                : 'bg-white/75 text-brand-ink border-brand-ink/15 hover:border-brand-primary/40'
            }`}
          >
            {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5 text-brand-primary" />}
            <span>{isOffline ? t('وضع عدم الاتصال', 'Offline Mode') : t('متصل', 'Online')}</span>
          </button>

          {offlineQueue.length > 0 && (
            <button
              type="button"
              disabled={isOffline}
              onClick={() => void syncOfflineSales()}
              className="px-3 py-2 rounded-lg bg-brand-primary text-brand-on-primary text-xs font-semibold disabled:opacity-50"
            >
              {t(`مزامنة (${offlineQueue.length})`, `Sync Queue (${offlineQueue.length})`)}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowHeldDrawer(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg glass-surface-subtle text-xs font-medium text-brand-ink hover:border-brand-primary/40"
          >
            <PlayCircle className="w-3.5 h-3.5 text-brand-primary" />
            <span>{t(`المعلقة (${heldSales.length})`, `Held (${heldSales.length})`)}</span>
          </button>
        </div>
      </div>

      {/* Main Split POS Layout: Catalog (7 cols) + Cart (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left/Start: Product Search, Categories & Grid */}
        <div className="lg:col-span-7 space-y-4">
          <div className="glass-parchment rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-brand-ink/50 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                <input
                  ref={searchRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('بحث باسم المنتج أو الكود (F4)...', 'Search product name, SKU, or barcode (F4)...')}
                  aria-label={t('بحث عن منتج', 'Search products')}
                  className="w-full ps-9 pe-3 py-2 rounded-xl bg-white/85 border border-brand-ink/15 text-sm focus:outline-none focus:border-brand-primary"
                />
              </div>

              <div className="flex items-center gap-1 p-1 rounded-lg bg-brand-ink/10">
                <button
                  type="button"
                  onClick={() => setPriceTier('retail')}
                  className={`px-3 py-1.5 rounded text-xs font-medium ${
                    priceTier === 'retail' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
                  }`}
                >
                  {t('قطاعي', 'Retail')}
                </button>
                <button
                  type="button"
                  onClick={() => setPriceTier('wholesale')}
                  className={`px-3 py-1.5 rounded text-xs font-medium ${
                    priceTier === 'wholesale' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
                  }`}
                >
                  {t('جملة', 'Wholesale')}
                </button>
              </div>
            </div>

            {/* Category Filter Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectedCategory === 'all'
                    ? 'bg-brand-primary text-brand-on-primary'
                    : 'bg-white/65 text-brand-ink hover:bg-white'
                }`}
              >
                {t('الكل', 'All')}
              </button>
              {(meta?.categories || []).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    selectedCategory === cat.id
                      ? 'bg-brand-primary text-brand-on-primary'
                      : 'bg-white/65 text-brand-ink hover:bg-white'
                  }`}
                >
                  {lang === 'ar' ? cat.name_ar : cat.name_en}
                </button>
              ))}
            </div>
          </div>

          {/* Product Grid */}
          {loadingCatalog ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="glass-parchment rounded-xl h-44 animate-pulse" />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="glass-parchment rounded-2xl p-10 text-center space-y-2">
              <p className="font-medium text-brand-ink">{t('لا توجد منتجات مطابقة للبحث', 'No matching products found')}</p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('all');
                }}
                className="text-xs font-semibold text-brand-primary underline"
              >
                {t('إعادة ضبط التصفية', 'Reset filters')}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {filteredProducts.map((p) => {
                const displayPrice = priceTier === 'wholesale' && p.wholesale_price > 0 ? p.wholesale_price : p.selling_price;
                const outOfStock = p.stock_qty <= 0;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addProductToCart(p, false)}
                    className="text-start glass-parchment rounded-xl p-2.5 hover:border-brand-primary/55 hover:-translate-y-0.5 transition-all flex flex-col justify-between gap-2 group"
                  >
                    <ProductThumb
                      src={p.image_url}
                      alt={lang === 'ar' ? p.name_ar : p.name_en}
                      className="w-full h-24"
                    />
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-brand-ink line-clamp-2 leading-snug">
                        {lang === 'ar' ? p.name_ar : p.name_en}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-brand-ink/60 truncate">
                        {p.sku} · {t('متاح:', 'Stock:')} {p.stock_qty}
                      </p>
                    </div>
                    <div className="flex items-center justify-between pt-1 border-t border-brand-ink/10">
                      <span className="font-mono-tabular text-sm font-bold text-brand-primary">
                        {formatEgp(displayPrice, lang)}
                      </span>
                      {outOfStock ? (
                        <span className="text-[10px] text-[#9B2C2C] font-semibold">{t('نافد', 'Out')}</span>
                      ) : (
                        <Plus className="w-4 h-4 text-brand-primary opacity-70 group-hover:opacity-100" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right/End: Active Cart & Checkout Summary */}
        <aside className="lg:col-span-5 glass-parchment rounded-2xl p-4 space-y-4 lg:sticky lg:top-4">
          <div className="flex items-center justify-between border-b border-brand-ink/10 pb-3">
            <h2 className="font-bold text-brand-ink flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-brand-primary" />
              <span>{t('سلة الفاتورة الحالية', 'Current Checkout Cart')}</span>
              <span className="font-mono-tabular text-xs text-brand-primary">({cart.reduce((s, c) => s + c.quantity, 0)})</span>
            </h2>

            {cart.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleHoldSale}
                  className="text-xs font-medium text-brand-primary hover:underline flex items-center gap-1"
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  <span>{t('تعليق (F8)', 'Hold (F8)')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowClearConfirm(true)}
                  className="text-xs font-medium text-[#9B2C2C] hover:underline"
                >
                  {t('إفراغ', 'Clear')}
                </button>
              </div>
            )}
          </div>

          {/* Fast Customer Code Search, Quick Register & Selector */}
          {(can('customers.view') || can('sales.create')) && (
            <div className="space-y-2 p-2.5 rounded-xl bg-white/60 border border-brand-ink/10">
              <form onSubmit={handleCustomerCodeLookup} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customerCodeQuery}
                  onChange={(e) => setCustomerCodeQuery(e.target.value)}
                  placeholder={t(
                    `كود العميل الثابت (${account?.id === 'acc-drphone' ? 'DRP-C-...' : 'AK-C-...'}) أو الهاتف`,
                    `Customer code (${account?.id === 'acc-drphone' ? 'DRP-C-...' : 'AK-C-...'}) or phone`,
                  )}
                  aria-label={t('بحث بكود العميل', 'Lookup customer by code')}
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-brand-ink/15 text-xs font-mono-tabular focus:outline-none focus:border-brand-primary"
                />
                <button
                  type="submit"
                  className="px-2.5 py-1.5 rounded-lg bg-brand-primary text-brand-on-primary text-xs font-semibold hover:bg-brand-primary-deep"
                >
                  {t('كود', 'Find')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowQuickCustCart(!showQuickCustCart)}
                  title={t('تكويد عميل جديد', 'Quick register customer')}
                  aria-label={t('تكويد عميل جديد', 'Quick register customer')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-accent text-brand-on-accent text-xs font-semibold hover:opacity-90"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{t('تكويد', 'Code')}</span>
                </button>
              </form>

              {showQuickCustCart && (
                <form
                  onSubmit={(e) => void handleQuickCreateCustomer(e, false)}
                  className="p-2.5 rounded-lg bg-brand-surface-light border border-brand-primary/20 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between font-bold text-brand-primary">
                    <span>{t('تسجيل وتكويد عميل جديد', 'Quick Customer Coding')}</span>
                    <button type="button" onClick={() => setShowQuickCustCart(false)} aria-label={t('إغلاق', 'Close')}>
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      required
                      value={quickCustName}
                      onChange={(e) => setQuickCustName(e.target.value)}
                      placeholder={t('اسم العميل *', 'Full Name *')}
                      className="px-2.5 py-1.5 rounded bg-white border border-brand-ink/20"
                    />
                    <input
                      type="tel"
                      required
                      dir="ltr"
                      value={quickCustPhone}
                      onChange={(e) => setQuickCustPhone(e.target.value)}
                      placeholder={t('الهاتف *', 'Phone *')}
                      className="px-2.5 py-1.5 rounded bg-white border border-brand-ink/20 font-mono-tabular"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={quickCustMethod}
                      onChange={(e) => setQuickCustMethod(e.target.value)}
                      aria-label={t('طريقة الدفع المفضلة', 'Preferred Payment Method')}
                      className="px-2 py-1.5 rounded bg-white border border-brand-ink/20"
                    >
                      <option value="cash">{t('المفضل: نقدي (كاش)', 'Pref: Cash')}</option>
                      <option value="card">{t('المفضل: بطاقة بنكية', 'Pref: Card')}</option>
                      <option value="wallet">{t('المفضل: محفظة', 'Pref: Wallet')}</option>
                      <option value="instapay">{t('المفضل: إنستاباي', 'Pref: InstaPay')}</option>
                      <option value="coins">{t('المفضل: الكازيونات', 'Pref: Coins')}</option>
                    </select>
                    <input
                      type="text"
                      dir="ltr"
                      value={quickCustCode}
                      onChange={(e) => setQuickCustCode(e.target.value)}
                      placeholder={t('كود مخصص (اختياري)', 'Custom code (opt.)')}
                      className="px-2.5 py-1.5 rounded bg-white border border-brand-ink/20 font-mono-tabular"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingQuickCust}
                    className="w-full py-1.5 rounded bg-brand-primary text-brand-on-primary font-semibold disabled:opacity-50"
                  >
                    {savingQuickCust ? t('جاري الحفظ...', 'Saving...') : t('حفظ وإصدار الكود الثابت', 'Save & Assign Fixed Code')}
                  </button>
                </form>
              )}

              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-brand-primary shrink-0" />
                <select
                  aria-label={t('اختيار العميل', 'Select Customer')}
                  value={selectedCustomerId}
                  onChange={(e) => {
                    const cid = e.target.value;
                    const cust = customers.find((c) => c.id === cid) || null;
                    selectCustomerProfile(cust);
                  }}
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-white/90 border border-brand-ink/15 text-xs focus:outline-none focus:border-brand-primary"
                >
                  <option value="">{t('عميل نقدي (بدون حساب)', 'Walk-in Customer')}</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      [{c.code}] {c.full_name} — {c.phone} ({c.loyalty_points.toLocaleString()} {t('كوين', 'coins')})
                    </option>
                  ))}
                </select>
              </div>

              {selectedCustomer && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-brand-primary/8 border border-brand-primary/20 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span dir="ltr" className="px-1.5 py-0.5 rounded bg-brand-primary text-brand-on-primary font-mono-tabular font-bold">
                      {selectedCustomer.code}
                    </span>
                    <span className="font-semibold text-brand-ink">{selectedCustomer.full_name}</span>
                    <span className="text-brand-ink/70">
                      · {t('المفضل:', 'Pref:')}{' '}
                      {selectedCustomer.preferred_payment_method === 'card'
                        ? t('بطاقة', 'Card')
                        : selectedCustomer.preferred_payment_method === 'wallet'
                          ? t('محفظة', 'Wallet')
                          : selectedCustomer.preferred_payment_method === 'instapay'
                            ? t('إنستاباي', 'InstaPay')
                            : selectedCustomer.preferred_payment_method === 'coins'
                              ? t('كازيونات', 'Coins')
                              : t('كاش', 'Cash')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono-tabular text-brand-primary font-semibold">
                    <span className="flex items-center gap-1">
                      <Coins className="w-3 h-3" />
                      {selectedCustomer.loyalty_points.toLocaleString()} ({formatEgp(coinsToEgpValue(selectedCustomer.loyalty_points, coinsPerOneEgp), lang)})
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Cart Items */}
          {cart.length === 0 ? (
            <div className="py-10 text-center text-sm text-brand-ink/60 space-y-1">
              <p>{t('السلة فارغة — امسح باركود أو اختر منتجًا', 'Cart is empty — scan a barcode or tap a product')}</p>
              <p className="text-xs">{t('اختصارات: F2 باركود · F4 بحث · F9 دفع', 'Shortcuts: F2 Scan · F4 Search · F9 Pay')}</p>
            </div>
          ) : (
            <div className="space-y-2 max-h-[300px] overflow-y-auto pe-1">
              {cart.map((item, idx) => {
                const calcLine = totals.lines[idx];
                return (
                  <div key={item.lineId} className="p-2.5 rounded-xl bg-white/75 border border-brand-ink/10 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-brand-ink leading-snug">
                          {lang === 'ar' ? item.product.name_ar : item.product.name_en}
                        </p>
                        <p className="text-[11px] font-mono-tabular text-brand-ink/65">
                          {formatEgp(item.unitPrice, lang)} × {item.quantity}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${item.product.name_en}`}
                        onClick={() => setCart((prev) => prev.filter((c) => c.lineId !== item.lineId))}
                        className="p-1 text-[#9B2C2C] hover:bg-[#9B2C2C]/10 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={t('إنقاص الكمية', 'Decrease quantity')}
                          onClick={() =>
                            setCart((prev) =>
                              prev
                                .map((c) => (c.lineId === item.lineId ? { ...c, quantity: c.quantity - 1 } : c))
                                .filter((c) => c.quantity > 0),
                            )
                          }
                          className="w-7 h-7 rounded-lg bg-brand-ink/10 font-bold text-sm hover:bg-brand-ink/20"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min="1"
                          step="1"
                          aria-label={t('الكمية', 'Quantity')}
                          value={item.quantity}
                          onChange={(e) => {
                            const val = Math.max(1, Number(e.target.value) || 1);
                            setCart((prev) =>
                              prev.map((c) => (c.lineId === item.lineId ? { ...c, quantity: val } : c)),
                            );
                          }}
                          className="w-12 text-center py-1 rounded bg-white border border-brand-ink/15 font-mono-tabular text-xs"
                        />
                        <button
                          type="button"
                          aria-label={t('زيادة الكمية', 'Increase quantity')}
                          onClick={() =>
                            setCart((prev) =>
                              prev.map((c) =>
                                c.lineId === item.lineId ? { ...c, quantity: c.quantity + 1 } : c,
                              ),
                            )
                          }
                          className="w-7 h-7 rounded-lg bg-brand-ink/10 font-bold text-sm hover:bg-brand-ink/20"
                        >
                          +
                        </button>
                      </div>

                      <span className="font-mono-tabular text-sm font-bold text-brand-primary">
                        {formatEgp(calcLine?.lineTotal ?? item.unitPrice * item.quantity, lang)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Discount & Notes */}
          {cart.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-brand-ink/10">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-brand-ink/80 whitespace-nowrap">
                  {t('خصم الفاتورة:', 'Cart Discount:')}
                </span>
                <select
                  aria-label={t('نوع الخصم', 'Discount Type')}
                  value={cartDiscountType}
                  onChange={(e) => setCartDiscountType(e.target.value as DiscountType)}
                  className="px-2 py-1.5 rounded-lg bg-white/85 border border-brand-ink/15 text-xs"
                >
                  <option value="fixed">{t('جنيه', 'EGP')}</option>
                  <option value="percent">%</option>
                </select>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  aria-label={t('قيمة الخصم', 'Discount Value')}
                  value={cartDiscountValue}
                  onChange={(e) => setCartDiscountValue(Math.max(0, Number(e.target.value) || 0))}
                  className="w-24 px-2.5 py-1.5 rounded-lg bg-white/85 border border-brand-ink/15 font-mono-tabular text-xs"
                />
              </div>
              {!discountAuthority.allowed && (
                <p className="text-[11px] text-[#9B2C2C]">
                  {t(
                    `تنبيه: الخصم المطلوب يتجاوز حد الصلاحية (${user?.maxDiscountPercent ?? 0}%).`,
                    `Alert: Discount exceeds your role limit (${user?.maxDiscountPercent ?? 0}%).`,
                  )}
                </p>
              )}

              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('ملاحظات داخلية على الفاتورة (اختياري)', 'Internal sale notes (optional)')}
                className="w-full px-3 py-1.5 rounded-lg bg-white/80 border border-brand-ink/15 text-xs"
              />
            </div>
          )}

          {/* Totals & Primary Checkout CTA */}
          <div className="pt-3 border-t border-brand-ink/15 space-y-2">
            <div className="flex justify-between text-xs text-brand-ink/75">
              <span>{t('المجموع الفرعي', 'Subtotal')}</span>
              <span className="font-mono-tabular">{formatEgp(totals.grossSubtotal, lang)}</span>
            </div>
            {totals.totalDiscount > 0 && (
              <div className="flex justify-between text-xs text-brand-accent">
                <span>{t('إجمالي الخصومات', 'Total Discount')}</span>
                <span className="font-mono-tabular">-{formatEgp(totals.totalDiscount, lang)}</span>
              </div>
            )}
            {totals.taxTotal > 0 && (
              <div className="flex justify-between text-xs text-brand-ink/75">
                <span>
                  {meta?.settings.business.taxInclusive === false
                    ? t('الضريبة', 'Tax')
                    : t('الضريبة المضمنة', 'Included Tax')}
                </span>
                <span className="font-mono-tabular">{formatEgp(totals.taxTotal, lang)}</span>
              </div>
            )}
            <div className="flex justify-between items-baseline pt-2 border-t border-brand-ink/15">
              <span className="text-base font-bold text-brand-ink">{t('الإجمالي المطلوب', 'Grand Total')}</span>
              <span className="text-2xl font-bold font-mono-tabular text-brand-primary">
                {formatEgp(totals.grandTotal, lang)}
              </span>
            </div>

            <button
              type="button"
              disabled={cart.length === 0 || !discountAuthority.allowed}
              onClick={handleOpenPayment}
              className="w-full py-3.5 px-5 rounded-xl bg-brand-primary text-brand-on-primary font-bold text-base hover:bg-brand-primary-deep transition-colors disabled:opacity-45 flex items-center justify-center gap-2"
            >
              <CreditCard className="w-5 h-5" />
              <span>{t('تحصيل وإتمام البيع (F9)', 'Pay & Complete Sale (F9)')}</span>
            </button>
          </div>
        </aside>
      </div>

      {/* Clear Cart Confirmation Modal */}
      {showClearConfirm && (
        <div className="fixed inset-0 z-50 bg-brand-ink/55 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="glass-parchment rounded-2xl max-w-sm w-full p-5 space-y-4">
            <h3 className="font-bold text-brand-ink">{t('تأكيد إفراغ السلة', 'Confirm Clear Cart')}</h3>
            <p className="text-sm text-brand-ink/80">
              {t('هل تريد حذف جميع الأصناف من الفاتورة الحالية؟', 'Remove all items from the current cart?')}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-white/80 text-brand-ink"
              >
                {t('إلغاء', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  setCartDiscountValue(0);
                  setShowClearConfirm(false);
                }}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#9B2C2C] text-white"
              >
                {t('نعم، إفراغ السلة', 'Clear Cart')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unknown Barcode Prompt Modal */}
      {unknownBarcode && (
        <div className="fixed inset-0 z-50 bg-brand-ink/55 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="glass-parchment rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-brand-primary">{t('باركود غير مسجل', 'Barcode Not Found')}</h3>
              <button type="button" onClick={() => setUnknownBarcode(null)} aria-label={t('إغلاق', 'Close')}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-brand-ink/85">
              {t('لم يتم العثور على منتج مسجل بالباركود:', 'No product matches scanned barcode:')}{' '}
              <span className="font-mono-tabular font-bold text-brand-primary">{unknownBarcode}</span>
            </p>
            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setUnknownBarcode(null);
                  searchRef.current?.focus();
                }}
                className="flex-1 py-2.5 px-4 rounded-xl bg-white/85 border border-brand-ink/20 text-sm font-medium text-brand-ink"
              >
                {t('البحث في المنتجات الحالية', 'Search Existing Products')}
              </button>
              {can('products.create') && (
                <button
                  type="button"
                  onClick={() => {
                    const code = unknownBarcode;
                    setUnknownBarcode(null);
                    onQuickCreateProduct(code);
                  }}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-brand-primary text-brand-on-primary text-sm font-semibold"
                >
                  {t('إضافة منتج جديد بهذا الباركود', 'Create New Product')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Held Sales Drawer */}
      {showHeldDrawer && (
        <div className="fixed inset-0 z-50 bg-brand-ink/55 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="glass-parchment rounded-2xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-brand-ink/15 pb-3">
              <h3 className="font-bold text-brand-primary">{t('الفواتير المعلقة', 'Held Sales')}</h3>
              <button type="button" onClick={() => setShowHeldDrawer(false)} aria-label={t('إغلاق', 'Close')}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {heldSales.length === 0 ? (
              <p className="text-sm text-center text-brand-ink/65 py-6">{t('لا توجد فواتير معلقة', 'No held sales')}</p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {heldSales.map((h) => (
                  <div key={h.id} className="p-3 rounded-xl bg-white/80 border border-brand-ink/10 flex items-center justify-between">
                    <div className="text-xs space-y-0.5">
                      <p className="font-semibold text-brand-ink">
                        {h.customerName || t('عميل نقدي', 'Walk-in')} · {h.items.length} {t('أصناف', 'items')}
                      </p>
                      <p className="text-brand-ink/65 font-mono-tabular">
                        {new Date(h.createdAt).toLocaleTimeString(lang === 'ar' ? 'ar-EG' : 'en-EG')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCart(h.items);
                        setSelectedCustomerId(h.customerId || '');
                        setCartDiscountType(h.cartDiscountType);
                        setCartDiscountValue(h.cartDiscountValue);
                        setNotes(h.notes);
                        setHeldSales((prev) => prev.filter((item) => item.id !== h.id));
                        setShowHeldDrawer(false);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-brand-primary text-brand-on-primary text-xs font-semibold"
                    >
                      {t('استرجاع', 'Resume')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Multi-Method Payment Modal with Fast Cash Calculator, Quick Customer Coding & Kazionat Coins */}
      {showPaymentModal && (
        <div
          className="fixed inset-0 z-50 bg-brand-ink/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <form onSubmit={handleCompleteSale} className="glass-parchment rounded-2xl max-w-xl w-full p-5 space-y-3.5 max-h-[94vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-brand-ink/15 pb-2.5">
              <h3 className="text-lg font-bold text-brand-primary">{t('تحصيل الدفع وإصدار الفاتورة', 'Checkout Payment')}</h3>
              <button type="button" onClick={() => setShowPaymentModal(false)} aria-label={t('إغلاق', 'Close')}>
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-brand-primary text-brand-on-primary flex items-center justify-between">
              <span className="text-sm">{t('المبلغ الإجمالي المطلوب', 'Amount Due')}</span>
              <span className="text-2xl font-bold font-mono-tabular">{formatEgp(totals.grandTotal, lang)}</span>
            </div>

            {/* Fast Cash / Tender Calculator */}
            <div className="p-3.5 rounded-xl bg-white/90 border-2 border-brand-primary/25 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="fast-tender-input" className="text-xs font-bold text-brand-primary flex items-center gap-1.5">
                  <Calculator className="w-4 h-4" />
                  <span>{t('حاسبة الدفع السريع — أدخل المبلغ المدفوع من العميل', 'Fast Cash Calculator — Enter Amount Received')}</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setFastTenderInput(String(totals.grandTotal));
                    setPayments([{ method: payments[0]?.method || 'cash', amount: totals.grandTotal }]);
                  }}
                  className="text-[11px] font-semibold text-brand-primary underline"
                >
                  {t('مطابق تماماً', 'Exact Total')}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <input
                  id="fast-tender-input"
                  type="number"
                  min="0"
                  step="0.5"
                  dir="ltr"
                  value={fastTenderInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setFastTenderInput(raw);
                    const numeric = Math.max(0, Number(raw) || 0);
                    if (payments.length === 1 && payments[0].method !== 'coins') {
                      setPayments([{ ...payments[0], amount: raw.trim() === '' ? totals.grandTotal : numeric }]);
                    }
                  }}
                  placeholder={t(`مثال: ${Math.ceil(totals.grandTotal / 50) * 50}`, `e.g. ${Math.ceil(totals.grandTotal / 50) * 50}`)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-brand-surface-light border border-brand-primary/35 font-mono-tabular text-base font-bold text-brand-ink focus:outline-none focus:border-brand-primary"
                />
                <div
                  className={`p-2.5 rounded-xl border text-center ${
                    fastTenderBreakdown.changeDue > 0
                      ? 'bg-brand-primary/10 border-brand-primary/30 text-brand-primary'
                      : fastTenderBreakdown.remainingDue > 0
                        ? 'bg-brand-accent/15 border-brand-accent/40 text-[#9B2C2C]'
                        : 'bg-brand-surface-light border-brand-secondary/30 text-brand-ink'
                  }`}
                >
                  <p className="text-[11px] font-medium">
                    {fastTenderBreakdown.changeDue > 0
                      ? t('الباقي للعميل (فكة)', 'Change to Return')
                      : fastTenderBreakdown.remainingDue > 0
                        ? t('القيمة المتبقية المطلوبة', 'Remaining Balance Due')
                        : t('المبلغ مكتمل بدون باقي', 'Exact Amount Settled')}
                  </p>
                  <p className="text-lg font-bold font-mono-tabular">
                    {fastTenderBreakdown.changeDue > 0
                      ? formatEgp(fastTenderBreakdown.changeDue, lang)
                      : fastTenderBreakdown.remainingDue > 0
                        ? formatEgp(fastTenderBreakdown.remainingDue, lang)
                        : formatEgp(0, lang)}
                  </p>
                </div>
              </div>
            </div>

            {/* Customer Card / Quick Coding At Payment + Kazionat Coins */}
            {selectedCustomer ? (
              <div className="p-3 rounded-xl bg-brand-surface-light border border-brand-secondary/35 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span dir="ltr" className="px-2 py-0.5 rounded bg-brand-primary text-brand-on-primary font-mono-tabular font-bold">
                      {selectedCustomer.code}
                    </span>
                    <span className="font-bold text-brand-ink">{selectedCustomer.full_name}</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono-tabular font-bold text-brand-primary">
                    <Coins className="w-4 h-4 text-brand-secondary" />
                    <span>
                      {coinsPaymentInfo.availableCoins.toLocaleString()} {t('كوين', 'Coins')} (= {formatEgp(coinsPaymentInfo.availableEgp, lang)})
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-brand-ink/80">
                  <span>
                    {t(
                      `كل ${coinsPerOneEgp.toLocaleString()} كوين = 1.00 ج.م · ستُضاف +${coinsPaymentInfo.estimatedEarned.toLocaleString()} كوين من هذه الفاتورة`,
                      `${coinsPerOneEgp.toLocaleString()} Coins = 1.00 EGP · Earns +${coinsPaymentInfo.estimatedEarned.toLocaleString()} Coins`,
                    )}
                  </span>
                </div>

                {coinsPaymentInfo.availableEgp > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {coinsPaymentInfo.availableEgp >= totals.grandTotal ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPayments([{ method: 'coins', amount: totals.grandTotal }]);
                          setFastTenderInput(String(totals.grandTotal));
                        }}
                        className="px-3 py-1.5 rounded-lg bg-brand-primary text-brand-on-primary font-semibold flex items-center gap-1.5"
                      >
                        <Coins className="w-3.5 h-3.5" />
                        <span>
                          {t(
                            `دفع الفاتورة بالكازيونات فقط (${egpToCoinsRequired(totals.grandTotal, coinsPerOneEgp).toLocaleString()} كوين — بدون كاش)`,
                            `Pay Full Bill with Coins Only (${egpToCoinsRequired(totals.grandTotal, coinsPerOneEgp).toLocaleString()} Coins)`,
                          )}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          const coinsEgp = Math.min(coinsPaymentInfo.availableEgp, totals.grandTotal);
                          const rem = roundEgp(totals.grandTotal - coinsEgp);
                          const fallbackMethod =
                            selectedCustomer.preferred_payment_method && selectedCustomer.preferred_payment_method !== 'coins'
                              ? selectedCustomer.preferred_payment_method
                              : 'cash';
                          setPayments(
                            rem > 0
                              ? [
                                  { method: 'coins', amount: coinsEgp },
                                  { method: fallbackMethod, amount: rem },
                                ]
                              : [{ method: 'coins', amount: coinsEgp }],
                          );
                          setFastTenderInput('');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-brand-accent text-brand-on-accent font-semibold flex items-center gap-1.5"
                      >
                        <Coins className="w-3.5 h-3.5" />
                        <span>
                          {t(
                            `خصم / دفع برصيد الكازيونات (${formatEgp(coinsPaymentInfo.availableEgp, lang)})`,
                            `Use Kazionat Coins (${formatEgp(coinsPaymentInfo.availableEgp, lang)})`,
                          )}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {coinsPaymentInfo.exceedsBalance && (
                  <p className="text-[11px] font-semibold text-[#9B2C2C]">
                    {t(
                      `تنبيه: المطلوب ${coinsPaymentInfo.coinsRequired.toLocaleString()} كوين يتجاوز رصيد العميل (${coinsPaymentInfo.availableCoins.toLocaleString()} كوين).`,
                      `Alert: Required ${coinsPaymentInfo.coinsRequired.toLocaleString()} Coins exceeds balance (${coinsPaymentInfo.availableCoins.toLocaleString()}).`,
                    )}
                  </p>
                )}
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-brand-surface-light/80 border border-brand-ink/15 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-brand-ink/80">
                    {t(
                      `عميل غير مسجل — سيكسب +${calculateCoinsEarned(totals.grandTotal, coinsEarnedRate).toLocaleString()} كوين إذا سُجل الآن أو بعد الدفع`,
                      `Walk-in customer — earns +${calculateCoinsEarned(totals.grandTotal, coinsEarnedRate).toLocaleString()} Coins if registered now or after payment`,
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowQuickCustPay(!showQuickCustPay)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-primary text-brand-on-primary font-semibold"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{showQuickCustPay ? t('إخفاء', 'Hide') : t('+ تكويد العميل الآن', '+ Code Customer Now')}</span>
                  </button>
                </div>

                {showQuickCustPay && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                    <input
                      type="text"
                      value={quickCustName}
                      onChange={(e) => setQuickCustName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleQuickCreateCustomer(e, true);
                        }
                      }}
                      placeholder={t('اسم العميل *', 'Name *')}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-brand-ink/20"
                    />
                    <input
                      type="tel"
                      dir="ltr"
                      value={quickCustPhone}
                      onChange={(e) => setQuickCustPhone(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleQuickCreateCustomer(e, true);
                        }
                      }}
                      placeholder={t('رقم الهاتف *', 'Phone *')}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular"
                    />
                    <div className="flex gap-1.5">
                      <select
                        value={quickCustMethod}
                        onChange={(e) => setQuickCustMethod(e.target.value)}
                        aria-label={t('طريقة الدفع المفضلة', 'Preferred Method')}
                        className="flex-1 px-2 py-1.5 rounded-lg bg-white border border-brand-ink/20"
                      >
                        <option value="cash">{t('نقدي', 'Cash')}</option>
                        <option value="card">{t('بطاقة', 'Card')}</option>
                        <option value="wallet">{t('محفظة', 'Wallet')}</option>
                        <option value="instapay">{t('إنستاباي', 'InstaPay')}</option>
                      </select>
                      <button
                        type="button"
                        disabled={savingQuickCust}
                        onClick={(e) => void handleQuickCreateCustomer(e, true)}
                        className="px-3 py-1.5 rounded-lg bg-brand-accent text-brand-on-accent font-bold"
                      >
                        {t('حفظ', 'Save')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Payment Lines */}
            <div className="space-y-2 max-h-44 overflow-y-auto">
              {payments.map((pm, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    aria-label={t('طريقة الدفع', 'Payment Method')}
                    value={pm.method}
                    onChange={(e) => {
                      const next = [...payments];
                      next[idx] = { ...next[idx], method: e.target.value };
                      setPayments(next);
                    }}
                    className="flex-1 px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-sm"
                  >
                    {(meta?.settings.paymentMethods || [
                      { id: 'cash', nameAr: 'نقدي (كاش)', nameEn: 'Cash', enabled: true },
                      { id: 'card', nameAr: 'بطاقة بنكية', nameEn: 'Bank Card', enabled: true },
                      { id: 'wallet', nameAr: 'محفظة إلكترونية', nameEn: 'Mobile Wallet', enabled: true },
                      { id: 'instapay', nameAr: 'إنستاباي', nameEn: 'InstaPay', enabled: true },
                      { id: 'coins', nameAr: 'الكازيونات (كوينز)', nameEn: 'Kazionat Coins', enabled: true },
                      { id: 'credit', nameAr: 'آجل على العميل', nameEn: 'Customer Credit', enabled: true },
                    ])
                      .filter((m) => m.enabled)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {lang === 'ar' ? m.nameAr : m.nameEn}
                        </option>
                      ))}
                  </select>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    aria-label={t('المبلغ المدفوع', 'Payment Amount')}
                    value={pm.amount}
                    onChange={(e) => {
                      const next = [...payments];
                      const val = Math.max(0, Number(e.target.value) || 0);
                      next[idx] = { ...next[idx], amount: val };
                      setPayments(next);
                      if (idx === 0 && payments.length === 1) {
                        setFastTenderInput(String(val));
                      }
                    }}
                    className="w-32 px-3 py-2 rounded-lg bg-white border border-brand-ink/20 font-mono-tabular text-sm"
                  />
                  {payments.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPayments((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-2 text-[#9B2C2C]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Quick EGP Banknote Buttons for Cash */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-brand-ink/70">{t('فئات سريعة:', 'Quick Cash:')}</span>
              {[50, 100, 200, 500, 1000].map((note) => (
                <button
                  key={note}
                  type="button"
                  onClick={() => {
                    const next = [...payments];
                    next[0] = { ...next[0], method: 'cash', amount: note };
                    setPayments(next);
                    if (next.length === 1) {
                      setFastTenderInput(String(note));
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white/80 border border-brand-ink/15 font-mono-tabular text-xs font-semibold hover:border-brand-primary"
                >
                  {note}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPayments((prev) => [...prev, { method: 'card', amount: paymentSummary.remainingDue }])}
                className="ms-auto text-xs font-semibold text-brand-primary hover:underline"
              >
                + {t('تقسيم الدفع', 'Split Payment')}
              </button>
            </div>

            <div className="p-3 rounded-xl bg-white/75 border border-brand-ink/15 grid grid-cols-2 gap-2 text-sm">
              <div>
                <p className="text-xs text-brand-ink/65">{t('إجمالي المدفوع', 'Total Paid')}</p>
                <p className="font-mono-tabular font-bold">{formatEgp(paymentSummary.totalPaid, lang)}</p>
              </div>
              <div className="text-end">
                <p className="text-xs text-brand-ink/65">
                  {paymentSummary.changeDue > 0 ? t('الباقي للعميل', 'Change Due') : t('المتبقي', 'Remaining')}
                </p>
                <p className="font-mono-tabular font-bold text-brand-accent">
                  {formatEgp(paymentSummary.changeDue > 0 ? paymentSummary.changeDue : paymentSummary.remainingDue, lang)}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="px-4 py-2.5 rounded-xl bg-white/80 text-sm font-medium"
              >
                {t('إلغاء', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={submittingSale || coinsPaymentInfo.exceedsBalance}
                className="px-6 py-2.5 rounded-xl bg-brand-primary text-brand-on-primary text-sm font-bold hover:bg-brand-primary-deep disabled:opacity-50"
              >
                {submittingSale ? t('جاري الحفظ...', 'Processing...') : t('تأكيد وإصدار الإيصال', 'Confirm & Issue Receipt')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Receipt Modal */}
      {completedReceipt && (
        <ReceiptModal
          sale={completedReceipt}
          onClose={() => {
            setCompletedReceipt(null);
            focusScanner();
          }}
          onCustomerAttached={(_updatedSale, customer) => {
            setCustomers((prev) => [customer, ...prev.filter((c) => c.id !== customer.id)]);
          }}
        />
      )}
    </div>
  );
}
