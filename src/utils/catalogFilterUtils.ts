import { PRICE_TIERS } from '../components/SearchFilterBanner';

export function normalizeBodyTypeLabel(raw?: string | null): string {
  const s = (raw || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (!s) return 'Other';
  if (s === 'minivan' || s === 'mpv') return 'Mini Van';
  if (s === 'suv' || s === 'crossover' || s === '4x4' || s === 'offroad') return 'SUV';
  if (s === 'pickup' || s === 'pickuptruck') return 'Pickup';
  if (s === 'hatchback' || s === 'kei' || s === 'keicar' || s === 'compact') return 'Hatchback';
  if (s === 'sedan' || s === 'saloon') return 'Sedan';
  if (s === 'wagon' || s === 'stationwagon' || s === 'estate') return 'Wagon';
  if (s === 'coupe' || s === 'sportscar') return 'Coupe';
  if (s === 'convertible' || s === 'cabriolet' || s === 'roadster') return 'Convertible';
  if (s === 'van' || s === 'cargo') return 'Van';
  if (s === 'truck' || s === 'lorry') return 'Truck';
  if (s === 'bus') return 'Bus';
  if (s === 'minibus') return 'Mini Bus';
  if (s === 'minivehicle') return 'Mini Vehicle';
  return (raw || '').trim();
}

export function matchesBodyType(vehicleBody?: string | null, filterBody?: string): boolean {
  if (!filterBody || filterBody === 'ALL') return true;
  const vNorm = normalizeBodyTypeLabel(vehicleBody).toLowerCase();
  const fNorm = normalizeBodyTypeLabel(filterBody).toLowerCase();
  if (vNorm === fNorm) return true;
  // Also allow raw substring fallback
  const vRaw = (vehicleBody || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
  const fRaw = filterBody.trim().toLowerCase().replace(/[\s_-]+/g, '');
  return vRaw === fRaw;
}

export function matchesFuelType(vehicleFuel?: string | null, filterFuel?: string): boolean {
  if (!filterFuel || filterFuel === 'ALL') return true;
  const v = (vehicleFuel || '').trim().toLowerCase();
  const f = filterFuel.trim().toLowerCase();
  if (!v) return false;
  if (f === 'petrol' || f === 'gasoline') {
    return v.includes('petrol') || v.includes('gasoline') || v === 'gas';
  }
  if (f === 'hybrid') {
    return v.includes('hybrid') || v.includes('phev') || v.includes('hev');
  }
  if (f === 'diesel') {
    return v.includes('diesel');
  }
  if (f === 'electric') {
    return v.includes('electric') || v === 'ev' || v === 'bev';
  }
  return v.includes(f);
}

export function matchesTransmission(vehicleTrans?: string | null, filterTrans?: string): boolean {
  if (!filterTrans || filterTrans === 'ALL') return true;
  const v = (vehicleTrans || '').trim().toLowerCase();
  const f = filterTrans.trim().toLowerCase();
  if (!v) return false;
  if (f === 'automatic') {
    return (
      v.includes('auto') ||
      v === 'at' ||
      v === 'fat' ||
      v === 'iat' ||
      v.includes('dct') ||
      v.includes('tiptronic')
    );
  }
  if (f === 'cvt') {
    return v.includes('cvt');
  }
  if (f === 'manual') {
    return v.includes('manual') || v === 'mt' || v.includes('5mt') || v.includes('6mt');
  }
  return v.includes(f);
}

export function matchesDrivetrain(vehicleDriveOrText?: string | null, filterDrive?: string): boolean {
  if (!filterDrive || filterDrive === 'ALL') return true;
  const v = (vehicleDriveOrText || '').trim().toLowerCase();
  const f = filterDrive.trim().toLowerCase();
  if (f === '4wd') {
    return /\b(4wd|4x4|awd|4matic|quattro|xdrive)\b/i.test(v);
  }
  if (f === 'awd') {
    return /\b(awd|4wd|4x4|4matic|quattro|xdrive)\b/i.test(v);
  }
  if (f === '2wd') {
    if (/\b(4wd|4x4|awd|4matic|quattro|xdrive)\b/i.test(v)) return false;
    return true;
  }
  return v.includes(f);
}

export function matchesPriceTierUsd(priceUsd: number, priceRangeId?: string): boolean {
  if (!priceRangeId || priceRangeId === 'ALL') return true;
  const tier = PRICE_TIERS.find((t) => t.id === priceRangeId);
  if (!tier) return true;
  if (tier.min !== undefined && priceUsd < tier.min) return false;
  if (tier.max !== undefined && priceUsd > tier.max) return false;
  return true;
}

export function matchesPriceJpyRange(priceJpy: number, rangeId?: string): boolean {
  if (!rangeId || rangeId === 'ALL') return true;
  if (rangeId === 'under_1m') return priceJpy < 1000000;
  if (rangeId === '1m_2m') return priceJpy >= 1000000 && priceJpy <= 2000000;
  if (rangeId === '2m_3_5m') return priceJpy >= 2000000 && priceJpy <= 3500000;
  if (rangeId === '3_5m_5m') return priceJpy >= 3500000 && priceJpy <= 5000000;
  if (rangeId === 'over_5m') return priceJpy >= 5000000;
  return true;
}

export function matchesSearchTokens(haystack: string, query?: string): boolean {
  const q = (query || '').trim().toLowerCase();
  if (!q) return true;
  const tokens = q.split(/\s+/).filter(Boolean);
  const lowerHay = haystack.toLowerCase();
  return tokens.every((tok) => lowerHay.includes(tok));
}

export function extractWeekdayShort(dateStr?: string | null): string | null {
  if (!dateStr) return null;
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return null;
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return days[parsed.getUTCDay()] || null;
}

export function matchesAuctionDay(dateStr: string | null | undefined, filterDay?: string): boolean {
  if (!filterDay || filterDay === 'ALL') return true;
  const wd = extractWeekdayShort(dateStr);
  if (!wd) return false;
  return wd.toLowerCase() === filterDay.trim().toLowerCase();
}

export function extractEngineCcFromText(text?: string | null): number | null {
  if (!text) return null;
  const ccMatch = text.match(/\b(\d{3,4})\s?cc\b/i);
  if (ccMatch) {
    const val = Number(ccMatch[1]);
    if (val >= 500 && val <= 8000) return val;
  }
  const literMatch = text.match(/\b([0-6]\.\d)\b/);
  if (literMatch) {
    const liters = Number(literMatch[1]);
    if (liters >= 0.5 && liters <= 6.8) return Math.round(liters * 1000);
  }
  return null;
}

export function matchesEngineCcRange(
  engineCc: number | null | undefined,
  rangeId?: string
): boolean {
  if (!rangeId || rangeId === 'ALL') return true;
  if (!engineCc || engineCc <= 0) return false;
  if (rangeId === 'under_1000') return engineCc < 1000;
  if (rangeId === '1000_1500') return engineCc >= 1000 && engineCc <= 1500;
  if (rangeId === '1500_2000') return engineCc >= 1500 && engineCc <= 2000;
  if (rangeId === '2000_3000') return engineCc >= 2000 && engineCc <= 3000;
  if (rangeId === 'over_3000') return engineCc >= 3000;
  return true;
}

