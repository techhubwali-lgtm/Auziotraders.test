import fs from 'fs';
import path from 'path';

/**
 * Server-Side Carapis Multi-Dealer Stock Service & Daily Cache
 * (All Free Japanese Dealers + All Other Free Global Carapis Dealers).
 *
 * Security & Quota Safeguards:
 * - Reads CARAPIS_API_KEY strictly from process.env (never exposed to browser).
 * - Dynamically discovers ALL live & on-demand Japan + Global dealer sources via
 *   GET https://api.carapis.com/apix/api/sources/ (1 request/day when quota allows),
 *   combined with a curated priority catalog of free JP & international Carapis dealers.
 * - Uses ROUND-ROBIN pagination across every active dealer source (Page 1 of every
 *   dealer FIRST, then Page 2, etc.) so NO dealer (like Goo-net Exchange, TCV, BE FORWARD,
 *   or international dealers) ever gets starved at 0 if a 429 occurs mid-sync.
 * - Uses PER-SOURCE INCREMENTAL MERGE: if HTTP 429 occurs mid-sync, previously cached
 *   listings from untouched sources are preserved — never wiped to 0.
 * - Respects Retry-After headers on HTTP 429, stores rateLimitResetAt, never retries
 *   in a loop, and auto-schedules ONE resume sync right after the daily quota resets.
 * - Hard safety ceiling: 90 requests/day (below 100/day free cap), max 30 pages per sync.
 * - Strictly strips original marketplace listing URLs, original marketplace photo URLs,
 *   and original dealer contact info before storing or returning data to the browser.
 */

export type CarapisSourceSlug = string;

export interface CarapisSourceMeta {
  slug: string;
  name: string;
  region: string;
  country: string;
  isJapan: boolean;
  availability: string;
  cachedCount: number;
}

export interface CarapisInspectionInfo {
  passed?: boolean | null;
  verified?: boolean | null;
  sheetUrl?: string | null;
  summary?: string | null;
  rawDetails?: Record<string, unknown> | null;
}

export interface CarapisAccidentInfo {
  hasAccident: boolean | null;
  summary?: string | null;
  details?: string | null;
}

export interface CarapisPriceHistoryEntry {
  date: string;
  priceJpy: number;
  note?: string;
}

export interface CarapisPublicListing {
  id: string;
  source: CarapisSourceSlug;
  sourceLabel: string;
  country: string;
  region: string;
  isJapan: boolean;
  make: string;
  model: string;
  trim: string;
  year: number;
  mileageKm: number | null;
  priceJpy: number;
  priceOriginal: number;
  originalCurrency: string;
  priceUsdRef: number | null;
  currency: string;
  location: string;
  fuelType: string;
  transmission: string;
  bodyType: string;
  color: string;
  photos: string[];
  inspectionSheet: CarapisInspectionInfo | null;
  accidentHistory: CarapisAccidentInfo | null;
  priceHistory: CarapisPriceHistoryEntry[] | null;
  isNewVehicle: boolean;
  lastSeenAt: string | null;
  cachedAt: string;
}

export interface CarapisCacheFile {
  version: number;
  lastSyncedAt: string | null;
  nextSyncAt: string | null;
  sourcesDiscoveredAt?: string | null;
  rateLimitResetAt?: string | null;
  dailyBudget: {
    date: string; // YYYY-MM-DD UTC
    requestsUsed: number;
    hardLimit: number;
  };
  sourceCounts: Record<string, number>;
  discoveredSources?: Array<Omit<CarapisSourceMeta, 'cachedCount'>>;
  lastSyncSummary: {
    status: 'idle' | 'ok' | 'partial_rate_limited' | 'error' | 'unconfigured';
    pagesFetched: number;
    listingsStored: number;
    rateLimited: boolean;
    message: string;
    finishedAt: string | null;
  };
  listings: CarapisPublicListing[];
}

export interface CarapisInquiryPayload {
  carId: string;
  source: string;
  make: string;
  model: string;
  year: number;
  priceGbp: number;
  priceJpy: number;
  name: string;
  company: string;
  email: string;
  whatsapp: string;
  message: string;
  trackingCode?: string;
}

const CARAPIS_VEHICLES_ENDPOINT = 'https://api.carapis.com/apix/api/vehicles/';
const CARAPIS_SOURCES_ENDPOINT = 'https://api.carapis.com/apix/api/sources/';

/**
 * Curated priority catalog of free Carapis dealer marketplaces:
 * Tier 1 = Japan domestic & export dealers (highest priority in round-robin sync).
 * Tier 2 = Major free international dealer marketplaces available under the same Carapis key.
 * Automatically expanded with any additional live sources returned by /apix/api/sources/.
 */
const DEFAULT_DEALER_SOURCES: Array<Omit<CarapisSourceMeta, 'cachedCount'>> = [
  // Japan Dealer Marketplaces (Priority Tier 1)
  { slug: 'carsensor', name: 'Carsensor', region: 'japan', country: 'Japan', isJapan: true, availability: 'live' },
  { slug: 'goonet', name: 'Goo-net', region: 'japan', country: 'Japan', isJapan: true, availability: 'on_demand' },
  { slug: 'goonet_exchange', name: 'Goo-net Exchange', region: 'japan', country: 'Japan', isJapan: true, availability: 'on_demand' },
  { slug: 'tcv', name: 'TCV (TradeCarView)', region: 'japan', country: 'Japan', isJapan: true, availability: 'on_demand' },
  { slug: 'beforward', name: 'BE FORWARD', region: 'japan', country: 'Japan', isJapan: true, availability: 'on_demand' },
  { slug: 'yahoo_auctions_jp', name: 'Yahoo! Auctions Japan', region: 'japan', country: 'Japan', isJapan: true, availability: 'on_demand' },
  { slug: 'sbt', name: 'SBT Japan', region: 'japan', country: 'Japan', isJapan: true, availability: 'on_demand' },
  { slug: 'carfromjapan', name: 'Car From Japan', region: 'japan', country: 'Japan', isJapan: true, availability: 'on_demand' },

  // Global Dealer Marketplaces (Free under the same Carapis API key)
  { slug: 'encar', name: 'Encar', region: 'korea', country: 'South Korea', isJapan: false, availability: 'live' },
  { slug: 'kbchachacha', name: 'KB Chachacha', region: 'korea', country: 'South Korea', isJapan: false, availability: 'on_demand' },
  { slug: 'kcar', name: 'K Car', region: 'korea', country: 'South Korea', isJapan: false, availability: 'on_demand' },
  { slug: 'autotrader_uk', name: 'AutoTrader UK', region: 'europe', country: 'United Kingdom', isJapan: false, availability: 'on_demand' },
  { slug: 'mobile_de', name: 'Mobile.de', region: 'europe', country: 'Germany', isJapan: false, availability: 'on_demand' },
  { slug: 'autoscout24', name: 'AutoScout24', region: 'europe', country: 'Europe', isJapan: false, availability: 'on_demand' },
  { slug: 'dubicars', name: 'DubiCars', region: 'middle_east', country: 'UAE', isJapan: false, availability: 'on_demand' },
  { slug: 'dubizzle', name: 'Dubizzle Motors', region: 'middle_east', country: 'UAE', isJapan: false, availability: 'on_demand' },
  { slug: 'cars_com', name: 'Cars.com', region: 'north_america', country: 'USA', isJapan: false, availability: 'on_demand' },
  { slug: 'carsales', name: 'Carsales', region: 'oceania', country: 'Australia', isJapan: false, availability: 'on_demand' },
  { slug: 'trademe', name: 'Trade Me Motors', region: 'oceania', country: 'New Zealand', isJapan: false, availability: 'on_demand' },
  { slug: 'che168', name: 'Che168', region: 'china', country: 'China', isJapan: false, availability: 'on_demand' },
];

const BLOCKED_EXTERNAL_IMAGE_HOSTS = [
  'carsensor.net',
  'goo-net.com',
  'goonet-exchange.com',
  'tc-v.com',
  'beforward.jp',
  'sbtjapan.com',
  'carfromjapan.com',
  'encar.com',
  'mobile.de',
  'autoscout24',
  'autotrader.co.uk',
  'dubicars.com',
  'dubizzle.com',
  'cars.com',
  'carsales.com.au',
  'trademe.co.nz',
  'che168.com',
];

const DAILY_HARD_REQUEST_LIMIT = 90; // Safety margin below 100/day free plan cap
const MAX_PAGES_PER_SYNC = 30; // Max 30 pages total per daily sync
const MAX_ROUNDS_PER_SOURCE = 5; // Up to 5 pages (250 cars) per source via round-robin
const PREFERRED_PAGE_SIZE = 50;
const FALLBACK_PAGE_SIZE = 20;
const SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours
const REQUEST_PACING_MS = 350; // Gentle pacing between requests to avoid burst limits

const DATA_DIR = path.resolve(process.cwd(), 'data');
const CACHE_FILE_PATH = path.join(DATA_DIR, 'carapis-cache.json');
const INQUIRIES_LOG_PATH = path.join(DATA_DIR, 'carapis-inquiries.json');

let memoryCache: CarapisCacheFile | null = null;
let syncInProgress = false;
let schedulerStarted = false;
let resumeTimer: ReturnType<typeof setTimeout> | null = null;

function getUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getApiKey(): string {
  return (process.env.CARAPIS_API_KEY || '').trim();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getMergedSourceRegistry(
  discovered?: Array<Omit<CarapisSourceMeta, 'cachedCount'>>
): Array<Omit<CarapisSourceMeta, 'cachedCount'>> {
  const bySlug = new Map<string, Omit<CarapisSourceMeta, 'cachedCount'>>();
  for (const s of DEFAULT_DEALER_SOURCES) {
    bySlug.set(s.slug, s);
  }
  if (Array.isArray(discovered)) {
    for (const s of discovered) {
      if (!s?.slug) continue;
      const existing = bySlug.get(s.slug);
      bySlug.set(s.slug, {
        slug: s.slug,
        name: s.name || existing?.name || s.slug,
        region: s.region || existing?.region || 'global',
        country: s.country || existing?.country || 'International',
        isJapan:
          typeof s.isJapan === 'boolean'
            ? s.isJapan
            : s.region?.toLowerCase() === 'japan' || s.country?.toLowerCase() === 'japan',
        availability: s.availability || existing?.availability || 'live',
      });
    }
  }
  // Sort Japan dealers first (preserving curated priority order), then international dealers
  const defaultOrder = new Map(DEFAULT_DEALER_SOURCES.map((s, idx) => [s.slug, idx]));
  return Array.from(bySlug.values()).sort((a, b) => {
    if (a.isJapan !== b.isJapan) return a.isJapan ? -1 : 1;
    const oa = defaultOrder.get(a.slug) ?? 999;
    const ob = defaultOrder.get(b.slug) ?? 999;
    if (oa !== ob) return oa - ob;
    return a.name.localeCompare(b.name);
  });
}

function createEmptyCache(): CarapisCacheFile {
  const counts: Record<string, number> = {};
  for (const s of DEFAULT_DEALER_SOURCES) {
    counts[s.slug] = 0;
  }
  return {
    version: 2,
    lastSyncedAt: null,
    nextSyncAt: null,
    sourcesDiscoveredAt: null,
    rateLimitResetAt: null,
    dailyBudget: {
      date: getUtcDateKey(),
      requestsUsed: 0,
      hardLimit: DAILY_HARD_REQUEST_LIMIT,
    },
    sourceCounts: counts,
    discoveredSources: DEFAULT_DEALER_SOURCES,
    lastSyncSummary: {
      status: getApiKey() ? 'idle' : 'unconfigured',
      pagesFetched: 0,
      listingsStored: 0,
      rateLimited: false,
      message: getApiKey()
        ? 'Waiting for initial daily Carapis multi-dealer cache sync.'
        : 'CARAPIS_API_KEY environment variable is not configured on the server.',
      finishedAt: null,
    },
    listings: [],
  };
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function hydrateLegacyListing(
  item: CarapisPublicListing,
  registryMap: Map<string, Omit<CarapisSourceMeta, 'cachedCount'>>
): CarapisPublicListing {
  const meta = registryMap.get(item.source);
  const isJapan =
    typeof item.isJapan === 'boolean'
      ? item.isJapan
      : meta
        ? meta.isJapan
        : item.source === 'carsensor' || item.source === 'goonet' || item.source === 'goonet_exchange';
  return {
    ...item,
    sourceLabel: item.sourceLabel || meta?.name || item.source,
    country: item.country || meta?.country || (isJapan ? 'Japan' : 'International'),
    region: item.region || meta?.region || (isJapan ? 'japan' : 'global'),
    isJapan,
    priceOriginal:
      typeof item.priceOriginal === 'number' && item.priceOriginal > 0
        ? item.priceOriginal
        : item.priceJpy,
    originalCurrency: item.originalCurrency || item.currency || 'JPY',
  };
}

function recomputeSourceCounts(
  listings: CarapisPublicListing[],
  registry: Array<Omit<CarapisSourceMeta, 'cachedCount'>>
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const s of registry) {
    counts[s.slug] = 0;
  }
  for (const car of listings) {
    counts[car.source] = (counts[car.source] || 0) + 1;
  }
  return counts;
}

function loadCacheFromDisk(): CarapisCacheFile {
  if (memoryCache) {
    rolloverBudgetIfNewDay(memoryCache);
    return memoryCache;
  }
  try {
    if (fs.existsSync(CACHE_FILE_PATH)) {
      const raw = fs.readFileSync(CACHE_FILE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as CarapisCacheFile;
      if (parsed && Array.isArray(parsed.listings)) {
        rolloverBudgetIfNewDay(parsed);
        const registry = getMergedSourceRegistry(parsed.discoveredSources);
        const regMap = new Map(registry.map((s) => [s.slug, s]));
        parsed.listings = parsed.listings.map((item) => hydrateLegacyListing(item, regMap));
        parsed.discoveredSources = registry;
        parsed.sourceCounts = recomputeSourceCounts(parsed.listings, registry);
        parsed.version = 2;
        memoryCache = parsed;
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[Carapis] Failed to read cache file; starting with empty cache:', (err as Error).message);
  }
  memoryCache = createEmptyCache();
  return memoryCache;
}

function saveCacheToDisk(cache: CarapisCacheFile): void {
  memoryCache = cache;
  try {
    ensureDataDir();
    const tmpPath = `${CACHE_FILE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(cache, null, 2), 'utf-8');
    fs.renameSync(tmpPath, CACHE_FILE_PATH);
  } catch (err) {
    console.error('[Carapis] Failed to persist cache to disk:', (err as Error).message);
  }
}

function rolloverBudgetIfNewDay(cache: CarapisCacheFile): void {
  const today = getUtcDateKey();
  if (!cache.dailyBudget || cache.dailyBudget.date !== today) {
    cache.dailyBudget = {
      date: today,
      requestsUsed: 0,
      hardLimit: DAILY_HARD_REQUEST_LIMIT,
    };
  } else {
    cache.dailyBudget.hardLimit = DAILY_HARD_REQUEST_LIMIT;
  }
  if (cache.rateLimitResetAt && Date.parse(cache.rateLimitResetAt) <= Date.now()) {
    cache.rateLimitResetAt = null;
  }
}

function isSafeHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Only keeps Carapis-hosted CDN media URLs (never original marketplace URLs)
 * so original source URLs remain strictly hidden from visitors.
 */
function extractSanitizedPhotos(raw: Record<string, unknown>): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();

  const pushSafePhoto = (candidate: unknown) => {
    if (!isSafeHttpUrl(candidate)) return;
    if (seen.has(candidate)) return;
    const lower = candidate.toLowerCase();
    if (BLOCKED_EXTERNAL_IMAGE_HOSTS.some((host) => lower.includes(host))) {
      return;
    }
    seen.add(candidate);
    urls.push(candidate);
  };

  if (Array.isArray(raw.photos)) {
    for (const entry of raw.photos) {
      if (typeof entry === 'string') {
        pushSafePhoto(entry);
      } else if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        pushSafePhoto(obj.url);
        if (!obj.url) pushSafePhoto(obj.thumb_url);
      }
    }
  }

  if (urls.length === 0 && raw.thumb && typeof raw.thumb === 'object') {
    const thumbObj = raw.thumb as Record<string, unknown>;
    pushSafePhoto(thumbObj.url);
    if (!thumbObj.url) pushSafePhoto(thumbObj.thumb_url);
  }

  return urls.slice(0, 24);
}

function formatEnumLabel(val: unknown, fallback: string): string {
  if (typeof val !== 'string' || !val.trim()) return fallback;
  const normalized = val.trim().toLowerCase();
  const map: Record<string, string> = {
    gasoline: 'Petrol',
    petrol: 'Petrol',
    hybrid: 'Hybrid',
    diesel: 'Diesel',
    electric: 'Electric',
    ev: 'Electric',
    phev: 'Plug-in Hybrid',
    lpg: 'LPG',
    cvt: 'CVT',
    auto: 'Automatic',
    automatic: 'Automatic',
    at: 'Automatic',
    manual: 'Manual',
    mt: 'Manual',
    suv: 'SUV',
    sedan: 'Sedan',
    hatchback: 'Hatchback',
    coupe: 'Coupe',
    wagon: 'Wagon',
    minivan: 'Minivan',
    van: 'Van',
    pickup: 'Pickup',
    convertible: 'Convertible',
    kei: 'Kei Car',
  };
  if (map[normalized]) return map[normalized];
  return normalized
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function parsePrices(raw: Record<string, unknown>): {
  priceJpy: number;
  priceOriginal: number;
  originalCurrency: string;
  priceUsdRef: number | null;
} {
  const origCurrency = String(raw.price_original_currency || raw.currency || 'JPY').toUpperCase();
  const origPrice = Number(raw.price_original);
  const directPrice = Number(raw.price);
  const usdRef = Number(raw.price_usd);

  const validOrig = Number.isFinite(origPrice) && origPrice > 0 ? Math.round(origPrice) : 0;
  const validDirect = Number.isFinite(directPrice) && directPrice > 0 ? Math.round(directPrice) : 0;
  const validUsd = Number.isFinite(usdRef) && usdRef > 0 ? Math.round(usdRef) : null;

  let priceJpy = 0;
  if (origCurrency === 'JPY' && validOrig > 0) {
    priceJpy = validOrig;
  } else if (validUsd && validUsd > 0) {
    // International dealer listing priced in KRW/EUR/GBP/AED/USD -> normalize to JPY via USD reference
    priceJpy = Math.round(validUsd * 154);
  } else if (origCurrency === 'JPY' && validDirect > 50000) {
    priceJpy = validDirect;
  } else if (validOrig > 50000 && origCurrency === 'JPY') {
    priceJpy = validOrig;
  }

  return {
    priceJpy,
    priceOriginal: validOrig || validDirect || priceJpy,
    originalCurrency: origCurrency || 'JPY',
    priceUsdRef: validUsd,
  };
}

function sanitizeInspectionSheet(raw: Record<string, unknown>): CarapisInspectionInfo | null {
  const rawSheet = raw.inspection_sheet;
  const isVerified = typeof raw.is_verified === 'boolean' ? raw.is_verified : null;
  const inspectionPassed =
    typeof raw.inspection_passed === 'boolean' ? raw.inspection_passed : null;

  if (!rawSheet && isVerified === null && inspectionPassed === null) {
    return null;
  }

  if (typeof rawSheet === 'string' && rawSheet.trim()) {
    const trimmedSheet: string = rawSheet.trim();
    const isUrl: boolean = isSafeHttpUrl(trimmedSheet);
    return {
      passed: inspectionPassed,
      verified: isVerified,
      sheetUrl: isUrl ? trimmedSheet : null,
      summary: isUrl ? 'Inspection sheet attached' : trimmedSheet.slice(0, 400),
      rawDetails: null,
    };
  }

  if (rawSheet && typeof rawSheet === 'object' && !Array.isArray(rawSheet)) {
    const sheetObj = rawSheet as Record<string, unknown>;
    const cleanDetails: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(sheetObj)) {
      const lower = k.toLowerCase();
      if (
        lower.includes('dealer') ||
        lower.includes('phone') ||
        lower.includes('email') ||
        lower.includes('contact') ||
        lower.includes('source_url') ||
        lower === 'url'
      ) {
        continue;
      }
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
        cleanDetails[k] = v;
      }
    }
    return {
      passed: inspectionPassed,
      verified: isVerified,
      sheetUrl: isSafeHttpUrl(sheetObj.image_url) ? sheetObj.image_url : null,
      summary:
        typeof sheetObj.summary === 'string'
          ? sheetObj.summary.slice(0, 400)
          : typeof sheetObj.grade === 'string'
            ? `Inspection Grade: ${sheetObj.grade}`
            : 'Inspection details available',
      rawDetails: Object.keys(cleanDetails).length > 0 ? cleanDetails : null,
    };
  }

  return {
    passed: inspectionPassed,
    verified: isVerified,
    sheetUrl: null,
    summary: isVerified
      ? 'Verified marketplace listing'
      : inspectionPassed === true
        ? 'Inspection passed'
        : null,
    rawDetails: null,
  };
}

function sanitizeAccidentHistory(raw: Record<string, unknown>): CarapisAccidentInfo | null {
  const hasAccident =
    typeof raw.has_accident === 'boolean' ? raw.has_accident : null;
  const rawHistory = raw.accident_history;

  if (hasAccident === null && !rawHistory) {
    return null;
  }

  if (typeof rawHistory === 'string' && rawHistory.trim()) {
    return {
      hasAccident,
      summary: rawHistory.trim().slice(0, 300),
      details: rawHistory.trim().slice(0, 600),
    };
  }

  if (rawHistory && typeof rawHistory === 'object') {
    const obj = rawHistory as Record<string, unknown>;
    return {
      hasAccident:
        typeof obj.has_accident === 'boolean' ? obj.has_accident : hasAccident,
      summary:
        typeof obj.summary === 'string'
          ? obj.summary.slice(0, 300)
          : hasAccident === false
            ? 'No accident history reported'
            : hasAccident === true
              ? 'Repair / accident history noted'
              : null,
      details: typeof obj.details === 'string' ? obj.details.slice(0, 600) : null,
    };
  }

  return {
    hasAccident,
    summary:
      hasAccident === false
        ? 'No accident history reported'
        : hasAccident === true
          ? 'Repair / accident history noted'
          : null,
  };
}

function sanitizePriceHistory(raw: Record<string, unknown>): CarapisPriceHistoryEntry[] | null {
  if (!Array.isArray(raw.price_history) || raw.price_history.length === 0) {
    return null;
  }
  const entries: CarapisPriceHistoryEntry[] = [];
  for (const item of raw.price_history) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const price = Number(obj.price_jpy ?? obj.price_original ?? obj.price);
    const date =
      typeof obj.date === 'string'
        ? obj.date
        : typeof obj.recorded_at === 'string'
          ? obj.recorded_at
          : '';
    if (Number.isFinite(price) && price > 0 && date) {
      entries.push({
        date: date.slice(0, 32),
        priceJpy: Math.round(price),
        note: typeof obj.note === 'string' ? obj.note.slice(0, 120) : undefined,
      });
    }
  }
  return entries.length > 0 ? entries.slice(0, 20) : null;
}

/**
 * Strictly maps raw Carapis vehicle payload into a sanitized public listing.
 * Explicitly strips: url, source_url, dealer, dealer_name, dealer_phone,
 * dealer_email, dealer_address, original_url, and all dealer contact details.
 */
function normalizeCarapisVehicle(
  raw: Record<string, unknown>,
  sourceMeta: Omit<CarapisSourceMeta, 'cachedCount'>,
  cachedAt: string
): CarapisPublicListing | null {
  const id = String(raw.id || '').trim();
  const make = String(raw.brand_name || raw.make || '').trim();
  const model = String(raw.model_name || raw.model || '').trim();
  const year = Number(raw.year);
  const { priceJpy, priceOriginal, originalCurrency, priceUsdRef } = parsePrices(raw);

  if (!id || !make || !model || !Number.isFinite(year) || year < 1970 || priceJpy <= 0) {
    return null;
  }

  const trim = typeof raw.trim === 'string' ? raw.trim.trim().slice(0, 120) : '';
  const mileageRaw = Number(raw.mileage);
  const mileageKm =
    raw.mileage !== null && raw.mileage !== undefined && Number.isFinite(mileageRaw) && mileageRaw >= 0
      ? Math.round(mileageRaw)
      : null;

  const sourceLoc =
    raw.source_location && typeof raw.source_location === 'object'
      ? (raw.source_location as Record<string, unknown>)
      : null;
  const locationRaw =
    (typeof raw.region === 'string' && raw.region.trim()) ||
    (sourceLoc && typeof sourceLoc.region_text === 'string' && sourceLoc.region_text.trim()) ||
    (typeof raw.location === 'string' && raw.location.trim()) ||
    sourceMeta.country;

  return {
    id,
    source: sourceMeta.slug,
    sourceLabel: sourceMeta.name,
    country: sourceMeta.country,
    region: sourceMeta.region,
    isJapan: sourceMeta.isJapan,
    make: make.slice(0, 80),
    model: model.slice(0, 100),
    trim,
    year: Math.round(year),
    mileageKm,
    priceJpy,
    priceOriginal,
    originalCurrency,
    priceUsdRef,
    currency: originalCurrency || 'JPY',
    location: locationRaw.slice(0, 120),
    fuelType: formatEnumLabel(raw.fuel_type, 'Petrol'),
    transmission: formatEnumLabel(raw.transmission, 'Automatic'),
    bodyType: formatEnumLabel(raw.body_type, 'Vehicle'),
    color: formatEnumLabel(raw.color, 'Not specified'),
    photos: extractSanitizedPhotos(raw),
    inspectionSheet: sanitizeInspectionSheet(raw),
    accidentHistory: sanitizeAccidentHistory(raw),
    priceHistory: sanitizePriceHistory(raw),
    isNewVehicle: Boolean(raw.is_new_vehicle),
    lastSeenAt: typeof raw.last_seen_at === 'string' ? raw.last_seen_at : null,
    cachedAt,
  };
}

function parseRetryAfterIso(res: Response): string | null {
  const retryHeader = res.headers.get('retry-after');
  if (!retryHeader) return null;
  const seconds = Number(retryHeader);
  if (Number.isFinite(seconds) && seconds > 0) {
    return new Date(Date.now() + seconds * 1000).toISOString();
  }
  const parsedDate = Date.parse(retryHeader);
  if (!Number.isNaN(parsedDate) && parsedDate > Date.now()) {
    return new Date(parsedDate).toISOString();
  }
  return null;
}

function scheduleResumeAfterRateLimit(resetAtIso: string | null): void {
  if (!resetAtIso) return;
  const delayMs = Date.parse(resetAtIso) - Date.now() + 60_000; // +60s buffer
  if (!Number.isFinite(delayMs) || delayMs <= 0 || delayMs > 48 * 60 * 60 * 1000) return;

  if (resumeTimer) {
    clearTimeout(resumeTimer);
  }
  resumeTimer = setTimeout(() => {
    resumeTimer = null;
    void syncCarapisDealerStock({ force: true }).then((res) => {
      console.log(`[Carapis] Auto-resumed after daily quota reset: ${res.message}`);
    });
  }, delayMs);
  resumeTimer.unref();
}

/**
 * Discovers ALL live & on-demand Japan + Global Carapis dealer sources (1 API request/day).
 */
async function discoverAllCarapisSources(
  cache: CarapisCacheFile,
  apiKey: string
): Promise<{
  sources: Array<Omit<CarapisSourceMeta, 'cachedCount'>>;
  rateLimited: boolean;
}> {
  const lastDiscoveredMs = cache.sourcesDiscoveredAt ? Date.parse(cache.sourcesDiscoveredAt) : 0;
  const discoveryFresh =
    Boolean(cache.discoveredSources?.length) &&
    !Number.isNaN(lastDiscoveredMs) &&
    Date.now() - lastDiscoveredMs < SYNC_INTERVAL_MS;

  if (discoveryFresh || cache.dailyBudget.requestsUsed >= DAILY_HARD_REQUEST_LIMIT) {
    return {
      sources: getMergedSourceRegistry(cache.discoveredSources),
      rateLimited: false,
    };
  }

  cache.dailyBudget.requestsUsed += 1;
  try {
    const res = await fetch(CARAPIS_SOURCES_ENDPOINT, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(12000),
    });

    if (res.status === 429) {
      const resetAt = parseRetryAfterIso(res);
      if (resetAt) {
        cache.rateLimitResetAt = resetAt;
        scheduleResumeAfterRateLimit(resetAt);
      }
      return {
        sources: getMergedSourceRegistry(cache.discoveredSources),
        rateLimited: true,
      };
    }

    if (res.ok) {
      const data = (await res.json()) as unknown;
      const list = Array.isArray(data)
        ? data
        : data && typeof data === 'object' && Array.isArray((data as { results?: unknown[] }).results)
          ? (data as { results: unknown[] }).results
          : [];

      const parsedSources: Array<Omit<CarapisSourceMeta, 'cachedCount'>> = [];
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;
        const slug = String(obj.code || obj.slug || '').trim();
        if (!slug) continue;
        const region = String(obj.region || 'global').trim();
        const country = String(obj.country || 'International').trim();
        const availability = String(obj.availability || 'live').trim();
        const isJapan =
          region.toLowerCase() === 'japan' || country.toLowerCase() === 'japan';
        parsedSources.push({
          slug,
          name: String(obj.name || slug).trim(),
          region,
          country,
          isJapan,
          availability,
        });
      }

      if (parsedSources.length > 0) {
        const merged = getMergedSourceRegistry(parsedSources);
        cache.discoveredSources = merged;
        cache.sourcesDiscoveredAt = new Date().toISOString();
        return { sources: merged, rateLimited: false };
      }
    }
  } catch (err) {
    console.warn('[Carapis] Source discovery failed; using default registry:', (err as Error).message);
  }

  return {
    sources: getMergedSourceRegistry(cache.discoveredSources),
    rateLimited: false,
  };
}

/**
 * Runs the daily Carapis multi-dealer cache sync job using FAIR ROUND-ROBIN pagination:
 * - Discovers all active Japan + Global Carapis dealer sources (1 request/day).
 * - Fetches Page 1 of EVERY Japan dealer FIRST (Carsensor, Goo-net, Goo-net Exchange,
 *   TCV, BE FORWARD, Yahoo! Auctions JP, etc.), then Page 1 of Global dealers (Encar,
 *   AutoTrader UK, Mobile.de, AutoScout24, DubiCars, Carsales, etc.), then Page 2, etc.
 * - Hard caps: max 30 pages/sync, max 90 requests/day safety ceiling.
 * - Per-source incremental merge: NEVER wipes previously cached cars from untouched
 *   sources if HTTP 429 occurs mid-sync!
 */
export async function syncCarapisDealerStock(options?: {
  force?: boolean;
  maxPagesTotal?: number;
}): Promise<{
  ok: boolean;
  skipped?: boolean;
  rateLimited?: boolean;
  pagesFetched: number;
  listingsStored: number;
  requestsUsedToday: number;
  dailyLimit: number;
  rateLimitResetAt: string | null;
  message: string;
}> {
  const cache = loadCacheFromDisk();
  rolloverBudgetIfNewDay(cache);

  const apiKey = getApiKey();
  if (!apiKey) {
    return {
      ok: false,
      skipped: true,
      pagesFetched: 0,
      listingsStored: cache.listings.length,
      requestsUsedToday: cache.dailyBudget.requestsUsed,
      dailyLimit: DAILY_HARD_REQUEST_LIMIT,
      rateLimitResetAt: cache.rateLimitResetAt || null,
      message:
        'CARAPIS_API_KEY is not configured on the server. Serving existing saved cache.',
    };
  }

  if (syncInProgress) {
    return {
      ok: true,
      skipped: true,
      pagesFetched: 0,
      listingsStored: cache.listings.length,
      requestsUsedToday: cache.dailyBudget.requestsUsed,
      dailyLimit: DAILY_HARD_REQUEST_LIMIT,
      rateLimitResetAt: cache.rateLimitResetAt || null,
      message: 'A Carapis multi-dealer sync job is already running.',
    };
  }

  // Respect active HTTP 429 cooldown window so we never spam upstream
  if (cache.rateLimitResetAt && Date.parse(cache.rateLimitResetAt) > Date.now()) {
    scheduleResumeAfterRateLimit(cache.rateLimitResetAt);
    return {
      ok: false,
      skipped: true,
      rateLimited: true,
      pagesFetched: 0,
      listingsStored: cache.listings.length,
      requestsUsedToday: cache.dailyBudget.requestsUsed,
      dailyLimit: DAILY_HARD_REQUEST_LIMIT,
      rateLimitResetAt: cache.rateLimitResetAt,
      message: `Carapis free daily quota (100 req/day) resets at ${new Date(cache.rateLimitResetAt).toLocaleTimeString()}. Serving ${cache.listings.length} cached vehicles.`,
    };
  }

  // Skip if cache is fresh (< 24h old), not forced, and not previously cut short by 429
  if (
    !options?.force &&
    cache.lastSyncedAt &&
    cache.listings.length > 0 &&
    !cache.lastSyncSummary?.rateLimited
  ) {
    const ageMs = Date.now() - Date.parse(cache.lastSyncedAt);
    if (!Number.isNaN(ageMs) && ageMs < SYNC_INTERVAL_MS) {
      return {
        ok: true,
        skipped: true,
        pagesFetched: 0,
        listingsStored: cache.listings.length,
        requestsUsedToday: cache.dailyBudget.requestsUsed,
        dailyLimit: DAILY_HARD_REQUEST_LIMIT,
        rateLimitResetAt: cache.rateLimitResetAt || null,
        message: 'Carapis cache is fresh (< 24h old). Serving saved cache.',
      };
    }
  }

  if (cache.dailyBudget.requestsUsed >= DAILY_HARD_REQUEST_LIMIT) {
    const msg = `Daily Carapis request safety ceiling reached (${cache.dailyBudget.requestsUsed}/${DAILY_HARD_REQUEST_LIMIT}). Preserving existing cache.`;
    console.warn(`[Carapis] ${msg}`);
    return {
      ok: false,
      skipped: true,
      rateLimited: true,
      pagesFetched: 0,
      listingsStored: cache.listings.length,
      requestsUsedToday: cache.dailyBudget.requestsUsed,
      dailyLimit: DAILY_HARD_REQUEST_LIMIT,
      rateLimitResetAt: cache.rateLimitResetAt || null,
      message: msg,
    };
  }

  syncInProgress = true;
  const cachedAt = new Date().toISOString();
  const maxPages = Math.min(
    MAX_PAGES_PER_SYNC,
    Math.max(1, options?.maxPagesTotal ?? MAX_PAGES_PER_SYNC)
  );

  let totalPagesFetched = 0;
  let rateLimited = false;
  let pageSize = PREFERRED_PAGE_SIZE;

  // Group newly fetched listings per source so we ONLY replace sources that succeeded
  const freshBySource = new Map<string, Map<string, CarapisPublicListing>>();

  try {
    const discovery = await discoverAllCarapisSources(cache, apiKey);
    const activeSources = discovery.sources;

    if (discovery.rateLimited) {
      rateLimited = true;
    } else {
      const exhaustedSources = new Set<string>();

      // ROUND-ROBIN LOOP: Page 1 of EVERY source first (Japan first, then Global),
      // then Page 2 of every active source, etc. — guarantees every dealer gets stock!
      roundRobinLoop: for (let page = 1; page <= MAX_ROUNDS_PER_SOURCE; page += 1) {
        let fetchedAnyInRound = false;

        for (const src of activeSources) {
          if (exhaustedSources.has(src.slug)) continue;
          if (totalPagesFetched >= maxPages) break roundRobinLoop;
          if (cache.dailyBudget.requestsUsed >= DAILY_HARD_REQUEST_LIMIT) {
            console.warn(
              `[Carapis] Reached daily safety limit (${DAILY_HARD_REQUEST_LIMIT}). Stopping sync cleanly.`
            );
            break roundRobinLoop;
          }

          const buildUrl = (ps: number) =>
            `${CARAPIS_VEHICLES_ENDPOINT}?source=${encodeURIComponent(src.slug)}&available_only=true&page=${page}&page_size=${ps}`;

          cache.dailyBudget.requestsUsed += 1;
          let res: Response;
          try {
            res = await fetch(buildUrl(pageSize), {
              headers: {
                Authorization: `Bearer ${apiKey}`,
                Accept: 'application/json',
              },
              signal: AbortSignal.timeout(15000),
            });
          } catch (netErr) {
            console.warn(
              `[Carapis] Network error fetching ${src.slug} page ${page}:`,
              (netErr as Error).message
            );
            exhaustedSources.add(src.slug);
            continue;
          }

          // Fallback from page_size=50 to page_size=20 if API rejects 50
          if (
            res.status === 400 &&
            pageSize === PREFERRED_PAGE_SIZE &&
            cache.dailyBudget.requestsUsed < DAILY_HARD_REQUEST_LIMIT
          ) {
            pageSize = FALLBACK_PAGE_SIZE;
            cache.dailyBudget.requestsUsed += 1;
            res = await fetch(buildUrl(pageSize), {
              headers: {
                Authorization: `Bearer ${apiKey}`,
                Accept: 'application/json',
              },
              signal: AbortSignal.timeout(15000),
            });
          }

          // Strict HTTP 429 handling: stop immediately, save Retry-After, never retry in a loop
          if (res.status === 429) {
            rateLimited = true;
            const resetAt = parseRetryAfterIso(res);
            if (resetAt) {
              cache.rateLimitResetAt = resetAt;
              scheduleResumeAfterRateLimit(resetAt);
            }
            console.warn(
              `[Carapis] HTTP 429 rate_limit_exceeded on ${src.slug} page ${page}. Stopping immediately & preserving existing cache.`
            );
            break roundRobinLoop;
          }

          if (!res.ok) {
            // Source might not be available on current plan or returned 400/404; skip just this source
            exhaustedSources.add(src.slug);
            continue;
          }

          const payload = (await res.json()) as {
            results?: unknown[];
            has_next?: boolean;
          };

          totalPagesFetched += 1;
          const rows = Array.isArray(payload.results) ? payload.results : [];
          if (rows.length === 0) {
            exhaustedSources.add(src.slug);
            continue;
          }

          fetchedAnyInRound = true;
          let srcMap = freshBySource.get(src.slug);
          if (!srcMap) {
            srcMap = new Map<string, CarapisPublicListing>();
            freshBySource.set(src.slug, srcMap);
          }

          for (const item of rows) {
            if (!item || typeof item !== 'object') continue;
            const normalized = normalizeCarapisVehicle(
              item as Record<string, unknown>,
              src,
              cachedAt
            );
            if (normalized && !srcMap.has(normalized.id)) {
              srcMap.set(normalized.id, normalized);
            }
          }

          if (payload.has_next === false) {
            exhaustedSources.add(src.slug);
          }

          await sleep(REQUEST_PACING_MS);
        }

        if (!fetchedAnyInRound) break;
      }
    }

    // PER-SOURCE INCREMENTAL MERGE:
    // Keep existing cached vehicles from sources NOT refreshed in this run (prevents wiping to 0!)
    const mergedById = new Map<string, CarapisPublicListing>();
    const refreshedSlugs = new Set<string>(
      Array.from(freshBySource.entries())
        .filter(([, map]) => map.size > 0)
        .map(([slug]) => slug)
    );

    for (const existing of cache.listings) {
      if (!refreshedSlugs.has(existing.source)) {
        mergedById.set(existing.id, existing);
      }
    }
    for (const [, srcMap] of freshBySource.entries()) {
      for (const [id, listing] of srcMap.entries()) {
        mergedById.set(id, listing);
      }
    }

    const mergedListings = Array.from(mergedById.values());
    // Sort: Japan dealers first, then vehicles with photos, then newest year
    mergedListings.sort((a, b) => {
      const aJp = a.isJapan ? 1 : 0;
      const bJp = b.isJapan ? 1 : 0;
      if (bJp !== aJp) return bJp - aJp;
      const aHasPhotos = a.photos.length > 0 ? 1 : 0;
      const bHasPhotos = b.photos.length > 0 ? 1 : 0;
      if (bHasPhotos !== aHasPhotos) return bHasPhotos - aHasPhotos;
      return b.year - a.year;
    });

    const registry = getMergedSourceRegistry(cache.discoveredSources);
    cache.discoveredSources = registry;
    cache.listings = mergedListings;
    cache.sourceCounts = recomputeSourceCounts(mergedListings, registry);

    if (refreshedSlugs.size > 0) {
      cache.lastSyncedAt = cachedAt;
      cache.nextSyncAt = new Date(Date.now() + SYNC_INTERVAL_MS).toISOString();
      if (!rateLimited) {
        cache.rateLimitResetAt = null;
      }
      const activeDealerCount = Object.values(cache.sourceCounts).filter((n) => n > 0).length;
      cache.lastSyncSummary = {
        status: rateLimited ? 'partial_rate_limited' : 'ok',
        pagesFetched: totalPagesFetched,
        listingsStored: mergedListings.length,
        rateLimited,
        message: rateLimited
          ? `Synced ${totalPagesFetched} pages across ${refreshedSlugs.size} dealer sources before HTTP 429. Preserved all ${mergedListings.length} cached vehicles across ${activeDealerCount} dealers.`
          : `Synced ${mergedListings.length} vehicles across ${activeDealerCount} Japanese & international dealer sources (${totalPagesFetched} pages).`,
        finishedAt: new Date().toISOString(),
      };
      saveCacheToDisk(cache);

      return {
        ok: true,
        rateLimited,
        pagesFetched: totalPagesFetched,
        listingsStored: mergedListings.length,
        requestsUsedToday: cache.dailyBudget.requestsUsed,
        dailyLimit: DAILY_HARD_REQUEST_LIMIT,
        rateLimitResetAt: cache.rateLimitResetAt || null,
        message: cache.lastSyncSummary.message,
      };
    }

    // No new pages fetched (e.g. already at 429): keep existing cache 100% untouched!
    cache.lastSyncSummary = {
      status: rateLimited ? 'partial_rate_limited' : 'error',
      pagesFetched: totalPagesFetched,
      listingsStored: cache.listings.length,
      rateLimited,
      message: rateLimited
        ? cache.rateLimitResetAt
          ? `Carapis daily free quota (100 req/day) reached. Existing ${cache.listings.length} cached vehicles preserved; auto-sync scheduled at ${new Date(cache.rateLimitResetAt).toLocaleTimeString()}.`
          : `Carapis returned HTTP 429 (rate_limit_exceeded). Existing ${cache.listings.length} cached vehicles preserved.`
        : `Carapis sync returned 0 new listings. Existing ${cache.listings.length} cached vehicles preserved.`,
      finishedAt: new Date().toISOString(),
    };
    saveCacheToDisk(cache);

    return {
      ok: false,
      rateLimited,
      pagesFetched: totalPagesFetched,
      listingsStored: cache.listings.length,
      requestsUsedToday: cache.dailyBudget.requestsUsed,
      dailyLimit: DAILY_HARD_REQUEST_LIMIT,
      rateLimitResetAt: cache.rateLimitResetAt || null,
      message: cache.lastSyncSummary.message,
    };
  } finally {
    syncInProgress = false;
  }
}

/**
 * Returns ONLY the cached, sanitized listings + full multi-dealer catalog from disk/memory.
 * NEVER triggers an upstream Carapis request on browser page visits.
 */
export function getCachedCarapisListings(): {
  ok: boolean;
  configured: boolean;
  listings: CarapisPublicListing[];
  totalCached: number;
  sourceCounts: Record<string, number>;
  availableSources: CarapisSourceMeta[];
  lastSyncedAt: string | null;
  nextSyncAt: string | null;
  rateLimitResetAt: string | null;
  requestsUsedToday: number;
  dailyLimit: number;
  syncStatus: CarapisCacheFile['lastSyncSummary'];
} {
  const cache = loadCacheFromDisk();
  const registry = getMergedSourceRegistry(cache.discoveredSources);
  const availableSources: CarapisSourceMeta[] = registry.map((s) => ({
    ...s,
    cachedCount: cache.sourceCounts[s.slug] || 0,
  }));

  return {
    ok: true,
    configured: Boolean(getApiKey()),
    listings: cache.listings,
    totalCached: cache.listings.length,
    sourceCounts: cache.sourceCounts,
    availableSources,
    lastSyncedAt: cache.lastSyncedAt,
    nextSyncAt: cache.nextSyncAt,
    rateLimitResetAt: cache.rateLimitResetAt || null,
    requestsUsedToday: cache.dailyBudget.requestsUsed,
    dailyLimit: cache.dailyBudget.hardLimit,
    syncStatus: cache.lastSyncSummary,
  };
}

/**
 * Starts the daily Carapis background sync scheduler (and schedules auto-resume if a 429
 * reset timestamp is stored on disk).
 */
export function startCarapisDailyScheduler(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const cache = loadCacheFromDisk();
  const apiKey = getApiKey();

  if (apiKey) {
    if (cache.rateLimitResetAt && Date.parse(cache.rateLimitResetAt) > Date.now()) {
      scheduleResumeAfterRateLimit(cache.rateLimitResetAt);
      console.log(
        `[Carapis] Serving ${cache.listings.length} cached vehicles; auto-sync scheduled after quota reset at ${cache.rateLimitResetAt}.`
      );
    } else {
      const ageMs = cache.lastSyncedAt ? Date.now() - Date.parse(cache.lastSyncedAt) : Infinity;
      const needsBackfill =
        cache.listings.length === 0 ||
        Number.isNaN(ageMs) ||
        ageMs >= SYNC_INTERVAL_MS ||
        Boolean(cache.lastSyncSummary?.rateLimited);
      if (needsBackfill) {
        setTimeout(() => {
          void syncCarapisDealerStock({ force: false }).then((res) => {
            console.log(`[Carapis] Startup multi-dealer sync: ${res.message}`);
          });
        }, 2500).unref();
      }
    }
  } else {
    console.log(
      `[Carapis] Serving ${cache.listings.length} cached Japanese & global dealer vehicles (CARAPIS_API_KEY not set in env).`
    );
  }

  const timer = setInterval(() => {
    void syncCarapisDealerStock({ force: false }).then((res) => {
      if (!res.skipped) {
        console.log(`[Carapis] Daily scheduled multi-dealer sync: ${res.message}`);
      }
    });
  }, SYNC_INTERVAL_MS);
  timer.unref();
}

/**
 * Records a Dealer Stock inquiry on the server and dispatches an email notification
 * if RESEND_API_KEY is configured in server environment variables.
 */
export async function recordAndNotifyCarapisInquiry(
  payload: CarapisInquiryPayload
): Promise<{ ok: boolean; emailDispatched: boolean; inquiryId: string }> {
  const inquiryId = `CAR-INQ-${Date.now().toString(36).toUpperCase()}`;
  const receivedAt = new Date().toISOString();

  const record = {
    inquiryId,
    receivedAt,
    carId: payload.carId,
    source: payload.source,
    make: payload.make,
    model: payload.model,
    year: payload.year,
    priceGbp: payload.priceGbp,
    priceJpy: payload.priceJpy,
    name: payload.name,
    company: payload.company,
    email: payload.email,
    whatsapp: payload.whatsapp,
    message: payload.message,
    trackingCode: payload.trackingCode || '',
  };

  try {
    ensureDataDir();
    let existing: unknown[] = [];
    if (fs.existsSync(INQUIRIES_LOG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(INQUIRIES_LOG_PATH, 'utf-8'));
      if (Array.isArray(parsed)) existing = parsed;
    }
    existing.unshift(record);
    fs.writeFileSync(INQUIRIES_LOG_PATH, JSON.stringify(existing.slice(0, 500), null, 2), 'utf-8');
  } catch (err) {
    console.error('[Carapis] Failed to write inquiry backup log:', (err as Error).message);
  }

  let emailDispatched = false;
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const salesEmail = (process.env.SALES_INQUIRY_EMAIL || 'sales@auziotraders.com').trim();
  const fromEmail = (process.env.RESEND_FROM_EMAIL || 'Auzio Traders <inquiries@auziotraders.com>').trim();

  if (resendKey) {
    try {
      const emailBody = [
        `New Dealer Stock Inquiry (${inquiryId})`,
        ``,
        `Vehicle Details:`,
        `- Car ID: ${record.carId}`,
        `- Source: ${record.source}`,
        `- Vehicle: ${record.year} ${record.make} ${record.model}`,
        `- Quoted Landed UK Price: £${record.priceGbp.toLocaleString('en-GB')} (Original: ¥${record.priceJpy.toLocaleString('en-US')})`,
        record.trackingCode ? `- Portal Reference: ${record.trackingCode}` : '',
        ``,
        `Buyer Contact:`,
        `- Name: ${record.name}`,
        `- Company: ${record.company || 'N/A'}`,
        `- Email: ${record.email}`,
        `- WhatsApp: ${record.whatsapp || 'N/A'}`,
        ``,
        `Message:`,
        record.message || '(No additional message provided)',
      ]
        .filter(Boolean)
        .join('\n');

      const emailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [salesEmail],
          reply_to: record.email,
          subject: `[Dealer Stock Inquiry] ${record.year} ${record.make} ${record.model} (${record.source})`,
          text: emailBody,
        }),
        signal: AbortSignal.timeout(10000),
      });
      emailDispatched = emailRes.ok;
      if (!emailRes.ok) {
        console.warn('[Carapis] Resend email dispatch returned HTTP', emailRes.status);
      }
    } catch (err) {
      console.warn('[Carapis] Email dispatch error:', (err as Error).message);
    }
  } else {
    console.log(
      `[Carapis Inquiry] ${inquiryId} | ${record.year} ${record.make} ${record.model} (${record.source}, ID: ${record.carId}) | £${record.priceGbp} | From: ${record.name} <${record.email}>`
    );
  }

  return { ok: true, emailDispatched, inquiryId };
}
