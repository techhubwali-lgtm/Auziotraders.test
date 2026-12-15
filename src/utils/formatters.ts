import type { CurrencyCode } from '../types/portal';
import { getCurrencyInfo } from '../data/currencies';

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function toDateSafe(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'object' && value !== null) {
    const maybeTs = value as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      const d = maybeTs.toDate();
      return Number.isNaN(d.getTime()) ? null : d;
    }
    if (typeof maybeTs.seconds === 'number') {
      return new Date(maybeTs.seconds * 1000);
    }
  }
  if (typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/** Format any date consistently as "02 Dec 2026" */
export function formatDate(value: unknown): string {
  const d = toDateSafe(value);
  if (!d) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[d.getMonth()];
  const year = d.getFullYear();
  return `${day} ${mon} ${year}`;
}

export function formatDateTime(value: unknown): string {
  const d = toDateSafe(value);
  if (!d) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[d.getMonth()];
  const year = d.getFullYear();
  const hrs = String(d.getHours()).padStart(2, '0');
  const mins = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${mon} ${year}, ${hrs}:${mins}`;
}

export function getDaysInStock(createdAt: unknown): number {
  const d = toDateSafe(createdAt);
  if (!d) return 0;
  const diffMs = Date.now() - d.getTime();
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

/** Format native amount in its own currency (e.g. £12,450, ¥1,250,000, $9,939) */
export function formatNativeCurrency(amount: number, currency: CurrencyCode): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const upper = (currency || 'GBP').toUpperCase();
  const meta = getCurrencyInfo(upper);
  const absFormatted = Math.abs(safe).toLocaleString('en-US');
  const prefix = safe < 0 ? '-' : '';
  if (meta.symbol === upper) {
    return `${prefix}${upper} ${absFormatted}`;
  }
  return `${prefix}${meta.symbol}${absFormatted}`;
}

/** Convert USD base amount to target currency and format */
export function formatUsdInCurrency(
  amountUsd: number,
  currency: CurrencyCode,
  rates?: Record<string, number>
): string {
  const safeUsd = Number.isFinite(amountUsd) ? amountUsd : 0;
  const upper = (currency || 'GBP').toUpperCase();
  if (upper === 'USD') {
    return formatNativeCurrency(safeUsd, 'USD');
  }
  const rate = rates?.[upper];
  if (!rate || !Number.isFinite(rate) || rate <= 0) {
    return formatNativeCurrency(safeUsd, 'USD');
  }
  return formatNativeCurrency(safeUsd * rate, upper);
}

/**
 * Return the exact fixed JPY selling price saved on a vehicle verbatim
 * (never recalculated via global exchange rates). Only falls back to USD*rate
 * for legacy vehicles created before exact fobPriceJpy existed.
 */
export function getVehicleFixedPriceJpy(
  vehicle: { fobPriceJpy?: number | null; fobPriceUsd?: number | null },
  fallbackJpyRate = 152
): number {
  if (
    typeof vehicle.fobPriceJpy === 'number' &&
    Number.isFinite(vehicle.fobPriceJpy) &&
    vehicle.fobPriceJpy > 0
  ) {
    return Math.round(vehicle.fobPriceJpy);
  }
  const safeRate = fallbackJpyRate > 0 ? fallbackJpyRate : 152;
  return Math.max(0, Math.round((vehicle.fobPriceUsd || 0) * safeRate));
}

export interface UkLandedEstimate {
  carPriceUsd: number;
  shippingUsd: number;
  ukDutyUsd: number;
  ukVatUsd: number;
  totalLandedUsd: number;
  label: string;
}

/**
 * UK Landed Price Estimate:
 * Car FOB + Ocean Shipping + 10% UK Import Duty (on CIF) + 20% UK VAT (on CIF + Duty)
 * Always presented with explicit "estimate" label.
 */
export function calculateUkLandedEstimate(params: {
  carPriceUsd: number;
  shippingUsd: number;
}): UkLandedEstimate {
  const carPriceUsd = Math.max(0, Math.round(params.carPriceUsd || 0));
  const shippingUsd = Math.max(0, Math.round(params.shippingUsd || 0));
  const cifBase = carPriceUsd + shippingUsd;
  const ukDutyUsd = Math.round(cifBase * 0.1);
  const ukVatUsd = Math.round((cifBase + ukDutyUsd) * 0.2);
  const totalLandedUsd = cifBase + ukDutyUsd + ukVatUsd;

  return {
    carPriceUsd,
    shippingUsd,
    ukDutyUsd,
    ukVatUsd,
    totalLandedUsd,
    label: 'UK Landed Estimate (incl. 10% duty + 20% VAT)',
  };
}

// =============================================================================
// Form Validation Utilities (Rule 7: Validation on Every Form)
// =============================================================================

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const INTL_PHONE_RE = /^\+[1-9][0-9\s\-()]{7,18}$/;
const CHASSIS_RE = /^[A-Z0-9][A-Z0-9\-]{4,24}$/i;

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test((email || '').trim());
}

export function isValidIntlPhone(phone: string): boolean {
  const cleaned = (phone || '').trim();
  if (!INTL_PHONE_RE.test(cleaned)) return false;
  const digits = cleaned.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15;
}

export function isValidChassisCode(chassis: string): boolean {
  return CHASSIS_RE.test((chassis || '').trim());
}

export function isValidYear(year: number): boolean {
  const maxYear = new Date().getFullYear() + 1;
  return Number.isInteger(year) && year >= 1980 && year <= maxYear;
}

export function isValidPositiveNumber(val: number, max = 500000000): boolean {
  return Number.isFinite(val) && val >= 0 && val <= max;
}

export function isValidDateString(dateStr: string): boolean {
  if (!dateStr || !dateStr.trim()) return false;
  const d = new Date(dateStr);
  return !Number.isNaN(d.getTime());
}

// =============================================================================
// CSV Export & Import Helpers
// =============================================================================

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: Array<Array<unknown>>
): void {
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseCsvText(csvText: string): Array<Record<string, string>> {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((line) => line.trim().length > 0);
  if (lines.length < 2) return [];

  const splitRow = (line: string): string[] => {
    const out: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    out.push(current.trim());
    return out;
  };

  const headers = splitRow(lines[0]).map((h) => h.trim().toLowerCase());
  const records: Array<Record<string, string>> = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = splitRow(lines[i]);
    if (cells.every((c) => !c)) continue;
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cells[idx] ?? '';
    });
    records.push(row);
  }
  return records;
}

/**
 * Builds a clean wa.me WhatsApp link pre-filled with a vehicle's Year, Make, Model,
 * and Stock / Lot reference code so buyers can request the exact price directly.
 */
export function buildVehicleWhatsAppUrl(params: {
  whatsappPhone?: string;
  whatsappNumber?: string;
  year?: number | string;
  make?: string;
  model?: string;
  stockOrLotCode?: string;
}): string {
  const rawPhone = (params.whatsappNumber || params.whatsappPhone || '').trim();
  const cleanPhone = rawPhone.replace(/[^0-9]/g, '');
  const titleParts = [
    params.year ? String(params.year).trim() : '',
    (params.make || '').trim(),
    (params.model || '').trim(),
  ].filter(Boolean);
  const carTitle = titleParts.join(' ') || 'Vehicle';
  const code = (params.stockOrLotCode || '').trim();
  const message = code
    ? `Hello Auzio Traders, please share the exact price for the ${carTitle} (Stock/Lot: ${code}).`
    : `Hello Auzio Traders, please share the exact price for the ${carTitle}.`;
  return cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
}

