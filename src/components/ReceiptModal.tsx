import React, { useEffect, useState } from 'react';
import { Award, CheckCircle2, Coins, Mail, Printer, UserPlus, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { sendGmailMessage } from '../lib/googleWorkspace';
import { coinsToEgpValue, DEFAULT_COINS_EARNED_PER_EGP, DEFAULT_COINS_PER_ONE_EGP, calculateCoinsEarned, formatEgp } from '../lib/posCalculations';
import type { Customer, SaleRecord } from '../types/pos';

function getMethodLabel(method: string, lang: 'ar' | 'en'): string {
  const labels: Record<string, [string, string]> = {
    cash: ['نقدي (كاش)', 'Cash'],
    card: ['بطاقة بنكية', 'Bank Card'],
    wallet: ['محفظة إلكترونية', 'Mobile Wallet'],
    instapay: ['إنستاباي / تحويل', 'InstaPay'],
    coins: ['الكازيونات (كوينز)', 'Kazionat Coins'],
    credit: ['آجل على الحساب', 'Credit'],
  };
  const pair = labels[method] || [method, method];
  return lang === 'ar' ? pair[0] : pair[1];
}

export function ReceiptModal({
  sale,
  onClose,
  onCustomerAttached,
}: {
  sale: SaleRecord;
  onClose: () => void;
  onCustomerAttached?: (updatedSale: SaleRecord, customer: Customer) => void;
}) {
  const {
    lang,
    t,
    meta,
    account,
    apiFetch,
    can,
    notify,
    googleAccessToken,
    googleNeedsAuth,
    connectGoogleWorkspace,
    handleWorkspaceError,
  } = useApp();
  const [currentSale, setCurrentSale] = useState<SaleRecord>(sale);
  const [paperSize, setPaperSize] = useState<'58mm' | '80mm' | 'a4'>(
    meta?.settings.receipt.defaultPaperSize || '80mm',
  );
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [confirmSend, setConfirmSend] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);

  // Post-payment quick customer coding state
  const [showPostRegister, setShowPostRegister] = useState(false);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custMethod, setCustMethod] = useState('cash');
  const [attachingCustomer, setAttachingCustomer] = useState(false);
  const [attachedCodeBanner, setAttachedCodeBanner] = useState<{ code: string; coinsEarned: number } | null>(null);

  useEffect(() => {
    setCurrentSale(sale);
    setAttachedCodeBanner(null);
    setShowPostRegister(false);
  }, [sale]);

  const biz = meta?.settings.business;
  const bizName =
    lang === 'ar'
      ? biz?.nameAr || account?.nameAr || 'Severo'
      : biz?.nameEn || account?.nameEn || 'Severo';
  const recCfg = meta?.settings.receipt;
  const coinsPerOneEgp = biz?.coinsPerOneEgp ?? DEFAULT_COINS_PER_ONE_EGP;
  const coinsEarnedRate = biz?.coinsEarnedPerEgp ?? DEFAULT_COINS_EARNED_PER_EGP;
  const potentialCoins = calculateCoinsEarned(currentSale.total_amount, coinsEarnedRate);

  const widthClass =
    paperSize === '58mm' ? 'max-w-[260px]' : paperSize === '80mm' ? 'max-w-[360px]' : 'max-w-[680px]';

  // Deterministic simple verification matrix pattern for receipt QR visual
  const qrSeed = currentSale.invoice_number || 'SEVERO-POS';

  async function handlePostPaymentRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!custName.trim() || !custPhone.trim() || attachingCustomer) return;
    setAttachingCustomer(true);
    try {
      const res = await apiFetch<{ sale: SaleRecord; customer: Customer; coinsEarned: number }>(
        `/api/sales/${currentSale.id}/attach-customer`,
        {
          method: 'POST',
          body: JSON.stringify({
            fullName: custName.trim(),
            phone: custPhone.trim(),
            preferredPaymentMethod: custMethod,
          }),
        },
      );
      setCurrentSale(res.sale);
      setAttachedCodeBanner({ code: res.customer.code, coinsEarned: res.coinsEarned });
      setShowPostRegister(false);
      setCustName('');
      setCustPhone('');
      notify(
        'success',
        t(
          `تم تكويد العميل بكود ثابت ${res.customer.code} وإضافة ${res.coinsEarned.toLocaleString()} كوين`,
          `Customer coded (${res.customer.code}) and earned ${res.coinsEarned.toLocaleString()} Coins`,
        ),
      );
      onCustomerAttached?.(res.sale, res.customer);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : t('تعذر تسجيل العميل بعد الدفع', 'Failed to link customer'));
    } finally {
      setAttachingCustomer(false);
    }
  }

  async function handleSendReceiptEmail() {
    if (!emailTo.trim()) return;
    let token = googleAccessToken;
    if (!token || googleNeedsAuth) {
      token = await connectGoogleWorkspace();
      if (!token) return;
    }
    setSendingEmail(true);
    try {
      const itemsText = (currentSale.items || [])
        .map(
          (it) =>
            `- ${lang === 'ar' ? it.product_name_ar : it.product_name_en} × ${it.quantity} = ${formatEgp(it.line_total, lang)}`,
        )
        .join('\n');
      const body = [
        bizName,
        `${t('رقم الفاتورة:', 'Invoice #:')} ${currentSale.invoice_number}`,
        `${t('التاريخ:', 'Date:')} ${new Date(currentSale.created_at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-EG')}`,
        currentSale.customer_code ? `${t('كود العميل:', 'Customer Code:')} ${currentSale.customer_code}` : '',
        '----------------------------------------',
        itemsText,
        '----------------------------------------',
        `${t('الإجمالي المستحق:', 'Grand Total:')} ${formatEgp(currentSale.total_amount, lang)}`,
        `${t('المدفوع:', 'Paid:')} ${formatEgp(currentSale.paid_amount, lang)}`,
        currentSale.coins_earned ? `${t('الكازيونات المكتسبة:', 'Coins Earned:')} +${currentSale.coins_earned}` : '',
        '',
        lang === 'ar' ? recCfg?.returnPolicyAr || '' : recCfg?.returnPolicyEn || '',
      ]
        .filter(Boolean)
        .join('\n');

      await sendGmailMessage(token, {
        to: emailTo.trim(),
        subject: `${t('إيصال', 'Receipt')} ${bizName} — ${currentSale.invoice_number}`,
        body,
      });
      notify('success', t(`تم إرسال الفاتورة إلى ${emailTo.trim()}`, `Receipt emailed to ${emailTo.trim()}`));
      setConfirmSend(false);
      setShowEmailForm(false);
      setEmailTo('');
    } catch (err) {
      notify('error', handleWorkspaceError(err));
    } finally {
      setSendingEmail(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-brand-ink/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={t('معاينة وطباعة الفاتورة', 'Receipt Preview & Print')}
    >
      <div className="glass-parchment rounded-2xl max-w-3xl w-full p-5 space-y-4 max-h-[92vh] flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-ink/15 pb-3 print:hidden">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-brand-primary">{t('إيصال البيع / الفاتورة', 'Sale Receipt')}</h2>
            <div className="flex items-center gap-1 p-1 rounded-lg bg-brand-ink/10">
              {(['58mm', '80mm', 'a4'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setPaperSize(sz)}
                  className={`px-2.5 py-1 rounded text-xs font-mono-tabular font-medium ${
                    paperSize === sz ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
                  }`}
                >
                  {sz.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowEmailForm(!showEmailForm);
                setConfirmSend(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/85 border border-brand-ink/20 text-xs font-semibold text-brand-primary"
            >
              <Mail className="w-4 h-4" />
              <span>{t('إرسال عبر Gmail', 'Email Receipt')}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand-primary text-brand-on-primary text-xs font-semibold hover:bg-brand-primary-deep"
            >
              <Printer className="w-4 h-4" />
              <span>{t('طباعة', 'Print')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('إغلاق', 'Close')}
              className="p-2 rounded-lg hover:bg-brand-ink/10 text-brand-ink"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Post-payment Customer Registration & Coding Bar */}
        {!currentSale.customer_id && can('sales.create') && (
          <div className="p-3.5 rounded-xl bg-brand-surface-light border border-brand-primary/25 space-y-3 text-xs print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-brand-primary" />
                <div>
                  <p className="font-bold text-brand-primary">
                    {t('تسجيل العميل في الولاء والكازيونات بعد الدفع', 'Post-Payment Loyalty & Customer Coding')}
                  </p>
                  <p className="text-[11px] text-brand-ink/75">
                    {t(
                      `امنح العميل كوداً ثابتاً الآن وأضف له +${potentialCoins.toLocaleString()} كوين (${formatEgp(coinsToEgpValue(potentialCoins, coinsPerOneEgp), lang)}) من هذه الفاتورة`,
                      `Assign a permanent customer code now and credit +${potentialCoins.toLocaleString()} Coins (${formatEgp(coinsToEgpValue(potentialCoins, coinsPerOneEgp), lang)})`,
                    )}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPostRegister(!showPostRegister)}
                className="px-3 py-1.5 rounded-lg bg-brand-primary text-brand-on-primary font-semibold"
              >
                {showPostRegister ? t('إخفاء', 'Hide') : t('+ تسجيل بيانات العميل', '+ Register Customer')}
              </button>
            </div>

            {showPostRegister && (
              <form onSubmit={handlePostPaymentRegister} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1">
                <input
                  type="text"
                  required
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  placeholder={t('اسم العميل *', 'Customer Name *')}
                  aria-label={t('اسم العميل بعد الدفع', 'Post-payment customer name')}
                  className="px-3 py-2 rounded-lg bg-white border border-[#302724]/20"
                />
                <input
                  type="tel"
                  required
                  dir="ltr"
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  placeholder={t('رقم الهاتف *', 'Phone *')}
                  aria-label={t('هاتف العميل بعد الدفع', 'Post-payment customer phone')}
                  className="px-3 py-2 rounded-lg bg-white border border-[#302724]/20 font-mono-tabular"
                />
                <select
                  value={custMethod}
                  onChange={(e) => setCustMethod(e.target.value)}
                  aria-label={t('طريقة الدفع المفضلة', 'Preferred Payment Method')}
                  className="px-3 py-2 rounded-lg bg-white border border-[#302724]/20"
                >
                  <option value="cash">{t('المفضل: نقدي (كاش)', 'Preferred: Cash')}</option>
                  <option value="card">{t('المفضل: بطاقة بنكية', 'Preferred: Card')}</option>
                  <option value="wallet">{t('المفضل: محفظة إلكترونية', 'Preferred: Wallet')}</option>
                  <option value="instapay">{t('المفضل: إنستاباي', 'Preferred: InstaPay')}</option>
                  <option value="coins">{t('المفضل: الكازيونات', 'Preferred: Coins')}</option>
                </select>
                <button
                  type="submit"
                  disabled={attachingCustomer}
                  className="px-4 py-2 rounded-lg bg-brand-accent text-brand-on-accent font-bold hover:opacity-90 disabled:opacity-50"
                >
                  {attachingCustomer ? t('جاري التكويد...', 'Coding...') : t('توليد كود وحفظ', 'Generate Code & Save')}
                </button>
              </form>
            )}
          </div>
        )}

        {attachedCodeBanner && (
          <div className="p-3 rounded-xl bg-brand-primary text-brand-on-primary flex flex-wrap items-center justify-between gap-2 text-xs print:hidden">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {t('تم تكويد العميل بنجاح! الكود الثابت للعميل:', 'Customer coded! Permanent Customer Code:')}{' '}
                <strong dir="ltr" className="font-mono-tabular text-sm bg-brand-surface text-brand-primary px-2 py-0.5 rounded mx-1">
                  {attachedCodeBanner.code}
                </strong>
              </span>
            </div>
            <span className="font-mono-tabular font-semibold">
              +{attachedCodeBanner.coinsEarned.toLocaleString()} {t('كوين كازيونات', 'Kazionat Coins')}
            </span>
          </div>
        )}

        {showEmailForm && (
          <div className="p-3.5 rounded-xl bg-white/85 border border-brand-primary/20 space-y-2.5 text-xs print:hidden">
            {!confirmSend ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (emailTo.trim()) setConfirmSend(true);
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <input
                  type="email"
                  required
                  dir="ltr"
                  value={emailTo}
                  onChange={(e) => setEmailTo(e.target.value)}
                  placeholder="customer@example.com"
                  aria-label={t('البريد الإلكتروني للعميل', 'Customer Email')}
                  className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                />
                <button type="submit" className="px-4 py-2 rounded-lg bg-brand-primary text-brand-on-primary font-semibold">
                  {t('متابعة للتأكيد', 'Review & Send')}
                </button>
              </form>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-brand-ink">
                  {t(
                    `تأكيد إرسال الفاتورة ${currentSale.invoice_number} عبر Gmail إلى ${emailTo.trim()}؟`,
                    `Confirm emailing receipt ${currentSale.invoice_number} via Gmail to ${emailTo.trim()}?`,
                  )}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={sendingEmail}
                    onClick={() => setConfirmSend(false)}
                    className="px-3 py-1.5 rounded-lg bg-brand-ink/10 font-medium"
                  >
                    {t('إلغاء', 'Cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={sendingEmail}
                    onClick={() => void handleSendReceiptEmail()}
                    className="px-4 py-1.5 rounded-lg bg-brand-primary text-brand-on-primary font-semibold"
                  >
                    {sendingEmail ? t('جاري الإرسال...', 'Sending...') : t('تأكيد الإرسال', 'Confirm Send')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="overflow-y-auto flex-1 flex justify-center py-2 bg-brand-ink/5 rounded-xl">
          <div
            id="printable-receipt"
            className={`${widthClass} w-full bg-white text-[#1E1816] p-5 rounded-lg shadow-sm border border-brand-ink/15 text-xs space-y-3`}
          >
            <div className="text-center border-b border-dashed border-brand-ink/30 pb-3 space-y-1">
              {recCfg?.showLogo !== false && (
                <p className="font-wordmark text-xl font-bold text-brand-primary">
                  {lang === 'ar' ? biz?.nameAr || account?.nameAr || 'Severo' : biz?.nameEn || account?.nameEn || 'Severo'}
                </p>
              )}
              <p className="font-bold text-xs text-brand-ink/80">
                {lang === 'ar' ? biz?.nameEn || account?.nameEn || '' : biz?.nameAr || account?.nameAr || ''}
              </p>
              <p className="text-[11px] text-brand-ink/75">{biz?.branchAddress}</p>
              <p dir="ltr" className="text-[11px] font-mono-tabular text-brand-ink/75">{biz?.phone}</p>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-accent pt-1">
                {recCfg?.isLegalTaxInvoice
                  ? t('فاتورة ضريبية', 'Tax Invoice')
                  : t('إيصال بيع تجزئة (غير ضريبي)', 'Retail Sales Receipt')}
                {biz?.taxRegistrationNumber ? ` · TRN: ${biz.taxRegistrationNumber}` : ''}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] border-b border-dashed border-brand-ink/30 pb-2">
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-brand-ink/65">{t('رقم الفاتورة:', 'Invoice #')}</span>
                <span dir="ltr" className="font-mono-tabular font-semibold whitespace-nowrap">{currentSale.invoice_number}</span>
              </div>
              <div className="text-end font-mono-tabular">
                {new Date(currentSale.created_at).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-EG')}
              </div>
              {currentSale.cashier_name && (
                <div>
                  <span className="text-brand-ink/65">{t('الكاشير:', 'Cashier:')}</span> {currentSale.cashier_name}
                </div>
              )}
              {currentSale.customer_name && (
                <div className="text-end">
                  <span className="text-brand-ink/65">{t('العميل:', 'Customer:')}</span> {currentSale.customer_name}
                  {currentSale.customer_code && (
                    <span dir="ltr" className="block font-mono-tabular text-[10px] font-bold text-brand-primary">
                      {currentSale.customer_code}
                    </span>
                  )}
                </div>
              )}
            </div>

            <table className="w-full text-[11px]">
              <thead>
                <tr className="border-b border-[#302724]/20 text-[#302724]/75">
                  <th className="py-1 pe-1.5 text-start">{t('الصنف', 'Item')}</th>
                  <th className="py-1 px-1.5 text-center whitespace-nowrap">{t('الكمية', 'Qty')}</th>
                  <th className="py-1 px-1.5 text-end whitespace-nowrap">{t('السعر', 'Price')}</th>
                  <th className="py-1 ps-1.5 text-end whitespace-nowrap">{t('الإجمالي', 'Total')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#302724]/10">
                {(currentSale.items || []).map((it) => (
                  <tr key={it.id}>
                    <td className="py-1.5 pe-1.5">
                      <p className="font-medium leading-snug">{lang === 'ar' ? it.product_name_ar : it.product_name_en}</p>
                      <p dir="ltr" className="font-mono-tabular text-[10px] text-[#302724]/60 text-start">{it.barcode}</p>
                    </td>
                    <td className="py-1.5 px-1.5 text-center font-mono-tabular whitespace-nowrap">{it.quantity}</td>
                    <td className="py-1.5 px-1.5 text-end font-mono-tabular whitespace-nowrap">{it.unit_price.toFixed(2)}</td>
                    <td className="py-1.5 ps-1.5 text-end font-mono-tabular font-semibold whitespace-nowrap">{it.line_total.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="border-t border-dashed border-[#302724]/30 pt-2 space-y-1 text-[11px]">
              <div className="flex justify-between">
                <span>{t('المجموع الفرعي', 'Subtotal')}</span>
                <span className="font-mono-tabular">{formatEgp(currentSale.subtotal, lang)}</span>
              </div>
              {currentSale.discount_amount > 0 && (
                <div className="flex justify-between text-brand-accent">
                  <span>{t('الخصم', 'Discount')}</span>
                  <span className="font-mono-tabular">-{formatEgp(currentSale.discount_amount, lang)}</span>
                </div>
              )}
              {currentSale.tax_amount > 0 && (
                <div className="flex justify-between">
                  <span>{biz?.taxInclusive === false ? t('الضريبة المضافة', 'Tax') : t('الضريبة المضمنة', 'Included Tax')}</span>
                  <span className="font-mono-tabular">{formatEgp(currentSale.tax_amount, lang)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold pt-1 border-t border-[#302724]/20">
                <span>{t('الإجمالي المستحق', 'Grand Total')}</span>
                <span className="font-mono-tabular">{formatEgp(currentSale.total_amount, lang)}</span>
              </div>
              <div className="flex justify-between">
                <span>{t('المدفوع', 'Paid')}</span>
                <span className="font-mono-tabular">{formatEgp(currentSale.paid_amount, lang)}</span>
              </div>
              {Array.isArray(currentSale.payment_methods) && currentSale.payment_methods.length > 0 && (
                <div className="flex flex-wrap gap-1.5 text-[10px] text-[#302724]/70">
                  {currentSale.payment_methods.map((pm, idx) => (
                    <span key={idx}>
                      {getMethodLabel(pm.method, lang)}: <span className="font-mono-tabular">{formatEgp(pm.amount, lang)}</span>
                      {idx < currentSale.payment_methods.length - 1 ? ' · ' : ''}
                    </span>
                  ))}
                </div>
              )}
              {currentSale.change_due > 0 && (
                <div className="flex justify-between font-semibold">
                  <span>{t('الباقي للعميل', 'Change Due')}</span>
                  <span className="font-mono-tabular">{formatEgp(currentSale.change_due, lang)}</span>
                </div>
              )}
            </div>

            {currentSale.customer_id && (
              <div className="p-2.5 rounded-lg bg-brand-surface-light border border-brand-secondary/30 space-y-1 text-[10px]">
                <div className="flex items-center justify-between font-bold text-brand-primary">
                  <span className="flex items-center gap-1">
                    <Coins className="w-3.5 h-3.5" />
                    <span>{t('كازيونات الولاء', 'Kazionat Loyalty')}</span>
                  </span>
                  {currentSale.customer_code && (
                    <span dir="ltr" className="font-mono-tabular">{currentSale.customer_code}</span>
                  )}
                </div>
                {Number(currentSale.coins_redeemed || 0) > 0 && (
                  <div className="flex justify-between text-[#9B2C2C]">
                    <span>{t('كازيونات مدفوعة / مستبدلة:', 'Coins Redeemed:')}</span>
                    <span className="font-mono-tabular">-{Number(currentSale.coins_redeemed).toLocaleString()}</span>
                  </div>
                )}
                {Number(currentSale.coins_earned || 0) > 0 && (
                  <div className="flex justify-between text-brand-primary font-semibold">
                    <span>{t('كازيونات مكتسبة:', 'Coins Earned:')}</span>
                    <span className="font-mono-tabular">+{Number(currentSale.coins_earned).toLocaleString()}</span>
                  </div>
                )}
                {currentSale.customer_loyalty_points !== undefined && (
                  <div className="flex justify-between text-brand-ink pt-0.5 border-t border-brand-ink/15">
                    <span className="flex items-center gap-1">
                      <Award className="w-3 h-3 text-brand-accent" />
                      <span>{t('رصيد الكازيونات الحالي:', 'Current Coins Balance:')}</span>
                    </span>
                    <span className="font-mono-tabular font-bold">
                      {Number(currentSale.customer_loyalty_points).toLocaleString()} (
                      {formatEgp(coinsToEgpValue(Number(currentSale.customer_loyalty_points), coinsPerOneEgp), lang)})
                    </span>
                  </div>
                )}
              </div>
            )}

            {recCfg?.showQr !== false && (
              <div className="flex flex-col items-center pt-2 border-t border-dashed border-[#302724]/30">
                <svg width="56" height="56" viewBox="0 0 7 7" aria-label={`QR ${qrSeed}`}>
                  {Array.from({ length: 49 }).map((_, idx) => {
                    const x = idx % 7;
                    const y = Math.floor(idx / 7);
                    const ch = qrSeed.charCodeAt(idx % qrSeed.length) || 65;
                    const fill = (x === 0 || y === 0 || x === 6 || y === 6 || (ch + idx) % 2 === 0) ? '#1E1816' : '#ffffff';
                    return <rect key={idx} x={x} y={y} width={1} height={1} fill={fill} />;
                  })}
                </svg>
                <span className="font-mono-tabular text-[10px] text-[#302724]/60 mt-1">{qrSeed}</span>
              </div>
            )}

            <p className="text-center text-[10px] text-[#302724]/75 pt-1 leading-relaxed">
              {lang === 'ar' ? recCfg?.returnPolicyAr : recCfg?.returnPolicyEn}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

