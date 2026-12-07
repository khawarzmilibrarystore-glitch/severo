export type DiscountType = 'percent' | 'fixed';

export interface CartLineInput {
  productId: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  discountType?: DiscountType;
  discountValue?: number;
  taxRate?: number; // percentage e.g. 14 for 14%
  taxInclusive?: boolean;
}

export interface CalculatedCartLine {
  productId: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  grossAmount: number;
  discountAmount: number;
  netBeforeTax: number;
  taxAmount: number;
  lineTotal: number;
  lineCost: number;
}

export interface CartTotals {
  lines: CalculatedCartLine[];
  grossSubtotal: number;
  itemDiscountsTotal: number;
  cartDiscountAmount: number;
  totalDiscount: number;
  netSubtotal: number;
  taxTotal: number;
  grandTotal: number;
  costTotal: number;
  estimatedGrossProfit: number;
  hasIncompleteCostData: boolean;
}

export interface PaymentEntry {
  method: string;
  amount: number;
  reference?: string;
}

export function roundEgp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatEgp(value: number, lang: 'ar' | 'en' = 'ar'): string {
  const rounded = roundEgp(value);
  const formatted = rounded.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-EG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return lang === 'ar' ? `${formatted} ج.م` : `EGP ${formatted}`;
}

export function calculateLineItem(input: CartLineInput): CalculatedCartLine {
  const qty = Math.max(0, Number(input.quantity) || 0);
  const unitPrice = Math.max(0, Number(input.unitPrice) || 0);
  const unitCost = Math.max(0, Number(input.unitCost) || 0);
  const grossAmount = roundEgp(qty * unitPrice);

  let discountAmount = 0;
  const dVal = Math.max(0, Number(input.discountValue) || 0);
  if (input.discountType === 'percent') {
    const clampedPct = Math.min(100, dVal);
    discountAmount = roundEgp(grossAmount * (clampedPct / 100));
  } else if (input.discountType === 'fixed') {
    discountAmount = roundEgp(Math.min(grossAmount, dVal));
  }

  const afterDiscount = roundEgp(Math.max(0, grossAmount - discountAmount));
  const taxRate = Math.max(0, Number(input.taxRate) || 0);

  let netBeforeTax = afterDiscount;
  let taxAmount = 0;
  let lineTotal = afterDiscount;

  if (taxRate > 0) {
    if (input.taxInclusive) {
      netBeforeTax = roundEgp(afterDiscount / (1 + taxRate / 100));
      taxAmount = roundEgp(afterDiscount - netBeforeTax);
      lineTotal = afterDiscount;
    } else {
      netBeforeTax = afterDiscount;
      taxAmount = roundEgp(afterDiscount * (taxRate / 100));
      lineTotal = roundEgp(netBeforeTax + taxAmount);
    }
  }

  return {
    productId: input.productId,
    quantity: qty,
    unitPrice,
    unitCost,
    grossAmount,
    discountAmount,
    netBeforeTax,
    taxAmount,
    lineTotal,
    lineCost: roundEgp(qty * unitCost),
  };
}

export function calculateCartTotals(
  items: CartLineInput[],
  cartDiscountType: DiscountType = 'fixed',
  cartDiscountValue = 0,
): CartTotals {
  const lines = items.map(calculateLineItem);
  const grossSubtotal = roundEgp(lines.reduce((s, l) => s + l.grossAmount, 0));
  const itemDiscountsTotal = roundEgp(lines.reduce((s, l) => s + l.discountAmount, 0));
  const preCartNet = roundEgp(lines.reduce((s, l) => s + l.netBeforeTax, 0));
  const preCartTax = roundEgp(lines.reduce((s, l) => s + l.taxAmount, 0));
  const preCartTotal = roundEgp(lines.reduce((s, l) => s + l.lineTotal, 0));

  let cartDiscountAmount = 0;
  const dVal = Math.max(0, Number(cartDiscountValue) || 0);
  if (cartDiscountType === 'percent') {
    const pct = Math.min(100, dVal);
    cartDiscountAmount = roundEgp(preCartTotal * (pct / 100));
  } else {
    cartDiscountAmount = roundEgp(Math.min(preCartTotal, dVal));
  }

  // Proportionally reduce net and tax when cart-level discount applies
  const ratio = preCartTotal > 0 ? Math.max(0, (preCartTotal - cartDiscountAmount) / preCartTotal) : 1;
  const netSubtotal = roundEgp(preCartNet * ratio);
  const taxTotal = roundEgp(preCartTax * ratio);
  const grandTotal = roundEgp(Math.max(0, preCartTotal - cartDiscountAmount));
  const costTotal = roundEgp(lines.reduce((s, l) => s + l.lineCost, 0));
  const hasIncompleteCostData = lines.some((l) => l.quantity > 0 && l.unitCost <= 0);
  const estimatedGrossProfit = roundEgp(netSubtotal - costTotal);

  return {
    lines,
    grossSubtotal,
    itemDiscountsTotal,
    cartDiscountAmount,
    totalDiscount: roundEgp(itemDiscountsTotal + cartDiscountAmount),
    netSubtotal,
    taxTotal,
    grandTotal,
    costTotal,
    estimatedGrossProfit,
    hasIncompleteCostData,
  };
}

export function calculatePaymentsAndChange(
  grandTotal: number,
  payments: PaymentEntry[],
): {
  totalPaid: number;
  remainingDue: number;
  changeDue: number;
  isFullyPaid: boolean;
} {
  const total = roundEgp(Math.max(0, grandTotal));
  const totalPaid = roundEgp(payments.reduce((s, p) => s + Math.max(0, Number(p.amount) || 0), 0));
  const diff = roundEgp(totalPaid - total);
  return {
    totalPaid,
    remainingDue: diff < 0 ? roundEgp(Math.abs(diff)) : 0,
    changeDue: diff > 0 ? diff : 0,
    isFullyPaid: totalPaid + 0.001 >= total,
  };
}

export function calculateReturnItem(params: {
  soldQty: number;
  alreadyReturnedQty: number;
  requestedReturnQty: number;
  lineTotal: number;
  condition: 'resellable' | 'damaged';
}): {
  valid: boolean;
  error?: string;
  refundAmount: number;
  shouldRestock: boolean;
} {
  const availableToReturn = roundEgp(params.soldQty - params.alreadyReturnedQty);
  if (params.requestedReturnQty <= 0) {
    return { valid: false, error: 'Return quantity must be positive', refundAmount: 0, shouldRestock: false };
  }
  if (params.requestedReturnQty > availableToReturn) {
    return {
      valid: false,
      error: `Cannot return ${params.requestedReturnQty}; only ${availableToReturn} remaining`,
      refundAmount: 0,
      shouldRestock: false,
    };
  }
  const unitEffectivePrice = params.soldQty > 0 ? params.lineTotal / params.soldQty : 0;
  const refundAmount = roundEgp(unitEffectivePrice * params.requestedReturnQty);
  return {
    valid: true,
    refundAmount,
    shouldRestock: params.condition === 'resellable',
  };
}

export function calculateShiftExpectedCash(params: {
  openingCash: number;
  cashSales: number;
  cashRefunds: number;
  cashDeposits: number;
  cashWithdrawals: number;
  cashExpenses: number;
}): number {
  return roundEgp(
    params.openingCash +
      params.cashSales +
      params.cashDeposits -
      params.cashRefunds -
      params.cashWithdrawals -
      params.cashExpenses,
  );
}

export const DEFAULT_COINS_PER_ONE_EGP = 1000;
export const DEFAULT_COINS_EARNED_PER_EGP = 50;

export function coinsToEgpValue(coins: number, coinsPerOneEgp = DEFAULT_COINS_PER_ONE_EGP): number {
  const safeCoins = Math.max(0, Number(coins) || 0);
  const safeRate = Math.max(1, Number(coinsPerOneEgp) || DEFAULT_COINS_PER_ONE_EGP);
  return roundEgp(safeCoins / safeRate);
}

export function egpToCoinsRequired(egpAmount: number, coinsPerOneEgp = DEFAULT_COINS_PER_ONE_EGP): number {
  const safeEgp = roundEgp(Math.max(0, Number(egpAmount) || 0));
  const safeRate = Math.max(1, Number(coinsPerOneEgp) || DEFAULT_COINS_PER_ONE_EGP);
  return Math.max(0, Math.round(safeEgp * safeRate));
}

export function calculateCoinsEarned(
  eligibleEgpAmount: number,
  coinsEarnedPerEgp = DEFAULT_COINS_EARNED_PER_EGP,
): number {
  const safeAmount = Math.max(0, Number(eligibleEgpAmount) || 0);
  const safeRate = Math.max(0, Number(coinsEarnedPerEgp) || 0);
  return Math.max(0, Math.floor(safeAmount * safeRate));
}

export function calculateTenderBreakdown(
  grandTotal: number,
  tenderedAmount: number,
): {
  tendered: number;
  remainingDue: number;
  changeDue: number;
  isSettled: boolean;
} {
  const total = roundEgp(Math.max(0, Number(grandTotal) || 0));
  const tendered = roundEgp(Math.max(0, Number(tenderedAmount) || 0));
  const diff = roundEgp(tendered - total);
  return {
    tendered,
    remainingDue: diff < 0 ? roundEgp(Math.abs(diff)) : 0,
    changeDue: diff > 0 ? diff : 0,
    isSettled: tendered + 0.001 >= total,
  };
}

