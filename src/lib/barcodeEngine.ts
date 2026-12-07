export interface ScannerConfig {
  enabled: boolean;
  suffixKey: 'Enter' | 'Tab' | 'None';
  stripPrefix: string;
  scanTimeoutMs: number;
  duplicateBehavior: 'increment' | 'new_line';
  playSoundOnScan: boolean;
}

export const DEFAULT_SCANNER_CONFIG: ScannerConfig = {
  enabled: true,
  suffixKey: 'Enter',
  stripPrefix: '',
  scanTimeoutMs: 120,
  duplicateBehavior: 'increment',
  playSoundOnScan: true,
};

export function normalizeScannedBarcode(raw: string, stripPrefix = ''): string {
  let code = raw.trim();
  if (stripPrefix && code.startsWith(stripPrefix)) {
    code = code.slice(stripPrefix.length);
  }
  // Remove invisible control characters often sent by HID scanners
  return code.replace(/[\r\n\t\x00-\x1F\x7F]/g, '').trim();
}

export function computeEan13CheckDigit(first12Digits: string): string {
  const digits = first12Digits.replace(/\D/g, '').slice(0, 12);
  if (digits.length !== 12) {
    throw new Error('EAN-13 base must contain exactly 12 digits');
  }
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const n = Number(digits[i]);
    sum += i % 2 === 0 ? n : n * 3;
  }
  const mod = sum % 10;
  return String(mod === 0 ? 0 : 10 - mod);
}

export function isValidEan13(barcode: string): boolean {
  if (!/^\d{13}$/.test(barcode)) return false;
  return computeEan13CheckDigit(barcode.slice(0, 12)) === barcode[12];
}

export function generateInternalEan13(seedNumber: number): string {
  // GS1 internal prefix "200" reserved for in-store retail numbering
  const body = String(Math.abs(Math.floor(seedNumber)) % 1_000_000_000).padStart(9, '0');
  const first12 = `200${body}`;
  return `${first12}${computeEan13CheckDigit(first12)}`;
}

// Code 128B encoding table (values 0..106)
const CODE128_PATTERNS: string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

export interface BarcodeBarSegment {
  x: number;
  width: number;
}

/**
 * Encodes ASCII printable text into Code 128B SVG bar segments for real scannable thermal labels.
 */
export function encodeCode128B(text: string): { bars: BarcodeBarSegment[]; totalWidth: number } {
  const sanitized = text.replace(/[^\x20-\x7E]/g, '') || '000000';
  const startCodeB = 104;
  const stopCode = 106;
  const codes: number[] = [startCodeB];

  let checksum = startCodeB;
  for (let i = 0; i < sanitized.length; i++) {
    const val = sanitized.charCodeAt(i) - 32;
    codes.push(val);
    checksum += val * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(stopCode);

  const bars: BarcodeBarSegment[] = [];
  let cursor = 0;
  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code] || CODE128_PATTERNS[0];
    for (let i = 0; i < pattern.length; i++) {
      const w = Number(pattern[i]);
      const isBar = i % 2 === 0;
      if (isBar) {
        bars.push({ x: cursor, width: w });
      }
      cursor += w;
    }
  }
  return { bars, totalWidth: cursor };
}
