import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEan13CheckDigit,
  encodeCode128B,
  generateInternalEan13,
  isValidEan13,
  normalizeScannedBarcode,
} from './barcodeEngine';

test('normalizeScannedBarcode strips configured prefix and HID control chars', () => {
  assert.equal(normalizeScannedBarcode(']C16221007000123\r\n', ']C1'), '6221007000123');
  assert.equal(normalizeScannedBarcode('  9789770934512\t '), '9789770934512');
});

test('EAN-13 check digit generation and validation work accurately', () => {
  assert.equal(computeEan13CheckDigit('622100700012'), '9');
  const ean = generateInternalEan13(42);
  assert.equal(ean.startsWith('200'), true);
  assert.equal(ean.length, 13);
  assert.equal(isValidEan13(ean), true);
  assert.equal(isValidEan13('2000000000429'), false);
});

test('encodeCode128B produces non-empty valid bar geometry', () => {
  const encoded = encodeCode128B('AK-1001');
  assert.ok(encoded.bars.length > 10);
  assert.ok(encoded.totalWidth > 50);
  assert.equal(encoded.bars[0].x, 0);
});
