import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCartTotals,
  calculateCoinsEarned,
  calculateLineItem,
  calculatePaymentsAndChange,
  calculateReturnItem,
  calculateShiftExpectedCash,
  calculateTenderBreakdown,
  coinsToEgpValue,
  egpToCoinsRequired,
  roundEgp,
} from './posCalculations';

test('roundEgp handles floating point precision accurately', () => {
  assert.equal(roundEgp(19.995), 20);
  assert.equal(roundEgp(10.1 + 20.2), 30.3);
});

test('calculateLineItem handles exclusive and inclusive tax with percent discount', () => {
  const exclusive = calculateLineItem({
    productId: 'p1',
    quantity: 2,
    unitPrice: 100,
    unitCost: 60,
    discountType: 'percent',
    discountValue: 10,
    taxRate: 14,
    taxInclusive: false,
  });
  assert.equal(exclusive.grossAmount, 200);
  assert.equal(exclusive.discountAmount, 20);
  assert.equal(exclusive.netBeforeTax, 180);
  assert.equal(exclusive.taxAmount, 25.2);
  assert.equal(exclusive.lineTotal, 205.2);
  assert.equal(exclusive.lineCost, 120);

  const inclusive = calculateLineItem({
    productId: 'p2',
    quantity: 1,
    unitPrice: 114,
    unitCost: 70,
    taxRate: 14,
    taxInclusive: true,
  });
  assert.equal(inclusive.netBeforeTax, 100);
  assert.equal(inclusive.taxAmount, 14);
  assert.equal(inclusive.lineTotal, 114);
});

test('calculateCartTotals computes cart discounts and flags incomplete cost data', () => {
  const totals = calculateCartTotals(
    [
      { productId: 'a', quantity: 2, unitPrice: 50, unitCost: 30 },
      { productId: 'b', quantity: 1, unitPrice: 100, unitCost: 0 },
    ],
    'percent',
    10,
  );
  assert.equal(totals.grossSubtotal, 200);
  assert.equal(totals.cartDiscountAmount, 20);
  assert.equal(totals.grandTotal, 180);
  assert.equal(totals.costTotal, 60);
  assert.equal(totals.estimatedGrossProfit, 120);
  assert.equal(totals.hasIncompleteCostData, true);
});

test('calculatePaymentsAndChange handles split payments and change due', () => {
  const res = calculatePaymentsAndChange(275.5, [
    { method: 'cash', amount: 200 },
    { method: 'card', amount: 100 },
  ]);
  assert.equal(res.totalPaid, 300);
  assert.equal(res.changeDue, 24.5);
  assert.equal(res.remainingDue, 0);
  assert.equal(res.isFullyPaid, true);

  const partial = calculatePaymentsAndChange(275.5, [{ method: 'cash', amount: 200 }]);
  assert.equal(partial.isFullyPaid, false);
  assert.equal(partial.remainingDue, 75.5);
});

test('calculateReturnItem enforces remaining return qty and restocking condition rules', () => {
  const resellable = calculateReturnItem({
    soldQty: 4,
    alreadyReturnedQty: 1,
    requestedReturnQty: 2,
    lineTotal: 400,
    condition: 'resellable',
  });
  assert.equal(resellable.valid, true);
  assert.equal(resellable.refundAmount, 200);
  assert.equal(resellable.shouldRestock, true);

  const damaged = calculateReturnItem({
    soldQty: 4,
    alreadyReturnedQty: 1,
    requestedReturnQty: 1,
    lineTotal: 400,
    condition: 'damaged',
  });
  assert.equal(damaged.valid, true);
  assert.equal(damaged.shouldRestock, false);

  const overReturn = calculateReturnItem({
    soldQty: 2,
    alreadyReturnedQty: 1,
    requestedReturnQty: 2,
    lineTotal: 200,
    condition: 'resellable',
  });
  assert.equal(overReturn.valid, false);
});

test('calculateShiftExpectedCash reconciles cash register balance', () => {
  const expected = calculateShiftExpectedCash({
    openingCash: 500,
    cashSales: 1450,
    cashRefunds: 120,
    cashDeposits: 200,
    cashWithdrawals: 300,
    cashExpenses: 80,
  });
  assert.equal(expected, 1650);
});

test('Kazionat Coins conversion and earning calculations handle 1000 coins = 1 EGP accurately', () => {
  assert.equal(coinsToEgpValue(1000, 1000), 1);
  assert.equal(coinsToEgpValue(15500, 1000), 15.5);
  assert.equal(coinsToEgpValue(340, 1000), 0.34);

  assert.equal(egpToCoinsRequired(1, 1000), 1000);
  assert.equal(egpToCoinsRequired(15.5, 1000), 15500);
  assert.equal(egpToCoinsRequired(0.34, 1000), 340);

  assert.equal(calculateCoinsEarned(200, 50), 10000);
  assert.equal(calculateCoinsEarned(0, 50), 0);
});

test('calculateTenderBreakdown calculates remaining due and change accurately', () => {
  const underpaid = calculateTenderBreakdown(330, 200);
  assert.equal(underpaid.remainingDue, 130);
  assert.equal(underpaid.changeDue, 0);
  assert.equal(underpaid.isSettled, false);

  const overpaid = calculateTenderBreakdown(330, 500);
  assert.equal(overpaid.remainingDue, 0);
  assert.equal(overpaid.changeDue, 170);
  assert.equal(overpaid.isSettled, true);

  const exact = calculateTenderBreakdown(330, 330);
  assert.equal(exact.remainingDue, 0);
  assert.equal(exact.changeDue, 0);
  assert.equal(exact.isSettled, true);
});

