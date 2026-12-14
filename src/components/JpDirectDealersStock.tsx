import {
  AlertTriangle,
  Building2,
  Calendar,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Fuel,
  Gauge,
  Globe2,
  ImageOff,
  Loader2,
  Lock,
  LogIn,
  MapPin,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  calculateDealerLandedPrice,
  formatJpyAmount,
} from '../config/dealerPricingConfig';
import { getPortById } from '../data/ports';
import { auth } from '../lib/firebase';
import { submitBuyerInquiry } from '../services/firestoreService';
import {
  fetchJpDirectCachedListings,
  searchJpDirectFullStock,
  submitJpDirectInquiry,
  triggerJpDirectManualSync,
} from '../services/jpDirectDealersClient';
import { useModalEscapeAndLock } from './ui/DesignSystem';
import {
  calculateUkLandedEstimate,
  formatDateTime,
  formatUsdInCurrency,
  isValidEmail,
  isValidIntlPhone,
} from '../utils/formatters';
import type {
  CompanySettings,
  CurrencyCode,
  JpDirectListing,
  JpDirectListingsResponse,
  JpDirectSearchResponse,
  JpDirectSourceId,
  UserProfile,
} from '../types/portal';
import type { DealerStockCatalogSummary } from './CarapisDealerStock';
import {
  type CatalogFilterState,
  type CatalogSortKey,
  extractEngineCcFromText,
  matchesAuctionGrade,
  matchesBodyType,
  matchesCustomPriceRange,
  matchesDrivetrain,
  matchesEngineCcRange,
  matchesExteriorColor,
  matchesFuelType,
  matchesPriceJpyRange,
  matchesPriceTierUsd,
  matchesTransmission,
  normalizeBodyTypeLabel,
} from '../utils/catalogFilterUtils';

export interface JpDirectMetaInfo {
  totalAvailableCount: number;
  totalCached: number;
  lastSyncedAt: string | null;
  sourceAvailableCounts?: {
    apple_auto?: number;
    flex_japan?: number;
  };
}

interface JpDirectDealersStockProps {
  currency: CurrencyCode;
  settings: CompanySettings;
  liveFxRates?: Record<string, number>;
  jpyFxRates?: Record<string, number>;
  selectedPortId: string;
  canViewDealerPrices: boolean;
  canManualSync?: boolean;
  userProfile?: UserProfile | null;
  externalFilters?: CatalogFilterState;
  externalSortBy?: CatalogSortKey;
  fullSearchNonce?: number;
  hideExternalChrome?: boolean;
  resetNonce?: number;
  onResetAllFilters?: () => void;
  onOpenLogin: (mode?: 'login' | 'signup') => void;
  onInquirySubmitted?: (trackingCode: string) => void;
  onCountLoaded?: (totalAvailable: number, totalCached: number) => void;
  onMetaLoaded?: (meta: JpDirectMetaInfo) => void;
  onLiveSearchingChange?: (searching: boolean) => void;
  onCatalogSummary?: (summary: DealerStockCatalogSummary) => void;
}

const PAGE_SIZE = 18;

const POPULAR_MAKES = [
  'Toyota',
  'Honda',
  'Nissan',
  'Suzuki',
  'Daihatsu',
  'Mazda',
  'Subaru',
  'Mitsubishi',
  'Lexus',
  'Jeep',
  'Mercedes-Benz',
  'BMW',
];

const BODY_TYPES = [
  'SUV',
  'Van',
  'Minivan',
  'Hatchback',
  'Kei Car',
  'Sedan',
  'Pickup / Truck',
  'Wagon',
  'Coupe / Sports',
];

const FUEL_TYPES = ['Petrol', 'Hybrid', 'Diesel', 'Plug-in Hybrid', 'Electric'];
const TRANSMISSIONS = ['Automatic', 'CVT', 'Manual'];

function formatSyncTimestamp(iso: string | null): string {
  if (!iso) return 'Syncing...';
  return formatDateTime(iso);
}

export function JpDirectDealersStock({
  currency,
  settings,
  liveFxRates,
  jpyFxRates,
  selectedPortId,
  canViewDealerPrices,
  canManualSync = false,
  userProfile,
  externalFilters,
  externalSortBy,
  fullSearchNonce = 0,
  hideExternalChrome = false,
  resetNonce = 0,
  onResetAllFilters,
  onOpenLogin,
  onInquirySubmitted,
  onCountLoaded,
  onMetaLoaded,
  onLiveSearchingChange,
  onCatalogSummary,
}: JpDirectDealersStockProps) {
  const [cachedData, setCachedData] = useState<JpDirectListingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Local filter controls (instant on cache + sent to live Japan search)
  const [sourceFilter, setSourceFilter] = useState<'all' | JpDirectSourceId>('all');
  const [queryText, setQueryText] = useState('');
  const [makeFilter, setMakeFilter] = useState('ALL');
  const [modelFilter, setModelFilter] = useState('');
  const [bodyFilter, setBodyFilter] = useState('ALL');
  const [fuelFilter, setFuelFilter] = useState('ALL');
  const [transFilter, setTransFilter] = useState('ALL');
  const [yearMin, setYearMin] = useState('');
  const [yearMax, setYearMax] = useState('');
  const [maxMileage, setMaxMileage] = useState('');
  const [maxPriceLocal, setMaxPriceLocal] = useState('');
  const [sortBy, setSortBy] = useState<'default' | 'price_asc' | 'price_desc' | 'year_desc' | 'mileage_asc'>('default');
  const [cachePage, setCachePage] = useState(1);

  // Live Japan Search state
  const [liveMode, setLiveMode] = useState(false);
  const [liveSearching, setLiveSearching] = useState(false);
  const [liveResult, setLiveResult] = useState<JpDirectSearchResponse | null>(null);
  const [livePage, setLivePage] = useState(1);
  const [liveError, setLiveError] = useState('');

  // Admin manual sync state
  const [syncingNow, setSyncingNow] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');

  // Photo gallery / detail modal
  const [detailCar, setDetailCar] = useState<JpDirectListing | null>(null);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);

  // Inquiry / Quote modal
  const [inquiryCar, setInquiryCar] = useState<JpDirectListing | null>(null);
  const [inqName, setInqName] = useState(userProfile?.displayName || '');
  const [inqCompany, setInqCompany] = useState(userProfile?.companyName || '');
  const [inqEmail, setInqEmail] = useState(userProfile?.email || '');
  const [inqWhatsapp, setInqWhatsapp] = useState(userProfile?.phone || '');
  const [inqMessage, setInqMessage] = useState('');
  const [inqSubmitting, setInqSubmitting] = useState(false);
  const [inqError, setInqError] = useState('');
  const [inqSuccess, setInqSuccess] = useState<{
    trackingCode: string;
    carTitle: string;
    refId: string;
  } | null>(null);

  useModalEscapeAndLock(Boolean(detailCar), () => setDetailCar(null));
  useModalEscapeAndLock(Boolean(inquiryCar), () => {
    if (!inqSubmitting) setInquiryCar(null);
  });

  const effectiveUsdRates = liveFxRates || settings.exchangeRates;
  const displayCurrency = currency || 'GBP';
  const activePort = useMemo(() => getPortById(selectedPortId), [selectedPortId]);
  const showThirdPartyBadges = Boolean(settings.showThirdPartyBadges);
  const isUkDestination =
    activePort.country === 'United Kingdom' ||
    selectedPortId === 'southampton-uk' ||
    selectedPortId === 'liverpool-uk';

  const onCountLoadedRef = useRef(onCountLoaded);
  const onMetaLoadedRef = useRef(onMetaLoaded);
  const onLiveSearchingChangeRef = useRef(onLiveSearchingChange);
  const onCatalogSummaryRef = useRef(onCatalogSummary);
  onCountLoadedRef.current = onCountLoaded;
  onMetaLoadedRef.current = onMetaLoaded;
  onLiveSearchingChangeRef.current = onLiveSearchingChange;
  onCatalogSummaryRef.current = onCatalogSummary;

  const loadCached = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetchJpDirectCachedListings(signal);
      if (signal?.aborted) return;
      setCachedData(res);
      onCountLoadedRef.current?.(res.totalAvailableCount, res.totalCached);
      onMetaLoadedRef.current?.({
        totalAvailableCount: res.totalAvailableCount,
        totalCached: res.totalCached,
        lastSyncedAt: res.lastSyncedAt || null,
        sourceAvailableCounts: res.sourceAvailableCounts,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError('Unable to load JP Direct Dealers stock right now. Please try again.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadCached(controller.signal);
    return () => controller.abort();
  }, [loadCached]);

  // If startup sync is still populating an empty cache, auto-poll once after 7s
  useEffect(() => {
    if (!cachedData || cachedData.totalCached > 0) return;
    const timer = setTimeout(() => {
      void loadCached();
    }, 7000);
    return () => clearTimeout(timer);
  }, [cachedData, loadCached]);

  // Sync top-level catalog sidebar & advanced search bar filters cleanly (both setting and clearing)
  useEffect(() => {
    if (!externalFilters) return;
    setMakeFilter(externalFilters.make || 'ALL');
    setModelFilter(
      externalFilters.model && externalFilters.model !== 'ALL' ? externalFilters.model : ''
    );
    setQueryText(externalFilters.searchQuery || '');
    setBodyFilter(externalFilters.bodyType || 'ALL');
    setFuelFilter(externalFilters.fuel || 'ALL');
    setTransFilter(externalFilters.transmission || 'ALL');
    setYearMin(externalFilters.yearMin || '');
    setYearMax(externalFilters.yearMax || '');
    setMaxMileage(externalFilters.maxMileageKm || '');
    setMaxPriceLocal(externalFilters.priceMax || '');
    setCachePage(1);
  }, [externalFilters]);

  // Sync top-level Sort selector
  useEffect(() => {
    if (!externalSortBy) return;
    if (externalSortBy === 'fob_asc') setSortBy('price_asc');
    else if (externalSortBy === 'fob_desc') setSortBy('price_desc');
    else if (externalSortBy === 'year_desc') setSortBy('year_desc');
    else if (externalSortBy === 'mileage_asc') setSortBy('mileage_asc');
    else setSortBy('default');
  }, [externalSortBy]);

  // Emit real Make, Body Type & Model counts up to CatalogView for the right sidebar & model dropdown
  useEffect(() => {
    if (!cachedData || !onCatalogSummaryRef.current) return;
    const scoped = (cachedData.listings || []).filter(
      (car) => sourceFilter === 'all' || car.source === sourceFilter
    );
    const makeCounts: Record<string, number> = {};
    const bodyCounts: Record<string, number> = {};
    const modelMap = new Map<string, Map<string, number>>();
    for (const item of scoped) {
      if (item.make) {
        makeCounts[item.make] = (makeCounts[item.make] || 0) + 1;
      }
      const normBody = normalizeBodyTypeLabel(item.bodyType);
      bodyCounts[normBody] = (bodyCounts[normBody] || 0) + 1;
      if (item.make && item.model) {
        let mMap = modelMap.get(item.make);
        if (!mMap) {
          mMap = new Map<string, number>();
          modelMap.set(item.make, mMap);
        }
        mMap.set(item.model, (mMap.get(item.model) || 0) + 1);
      }
    }
    const modelsByMake: Record<string, { name: string; count: number }[]> = {};
    for (const [mk, mMap] of modelMap.entries()) {
      modelsByMake[mk] = Array.from(mMap.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([name, count]) => ({ name, count }));
    }
    onCatalogSummaryRef.current({
      total: scoped.length,
      makeCounts,
      bodyCounts,
      modelsByMake,
    });
  }, [cachedData, sourceFilter]);

  useEffect(() => {
    if (resetNonce > 0) {
      setSourceFilter('all');
      setQueryText('');
      setMakeFilter('ALL');
      setModelFilter('');
      setBodyFilter('ALL');
      setFuelFilter('ALL');
      setTransFilter('ALL');
      setYearMin('');
      setYearMax('');
      setMaxMileage('');
      setMaxPriceLocal('');
      setLiveMode(false);
      setLiveResult(null);
      setCachePage(1);
    }
  }, [resetNonce]);

  useEffect(() => {
    if (userProfile) {
      setInqName((prev) => prev || userProfile.displayName || '');
      setInqCompany((prev) => prev || userProfile.companyName || '');
      setInqEmail((prev) => prev || userProfile.email || '');
      setInqWhatsapp((prev) => prev || userProfile.phone || '');
    }
  }, [userProfile]);

  const computePrice = useCallback(
    (priceJpy: number) =>
      calculateDealerLandedPrice(priceJpy, displayCurrency, effectiveUsdRates, jpyFxRates),
    [displayCurrency, effectiveUsdRates, jpyFxRates]
  );

  // Convert maxPriceLocal (in user's displayCurrency) back to approximate base JPY for live backend search
  const computeMaxBaseJpy = useCallback(
    (priceStr?: string): number | undefined => {
      const val = Number(priceStr !== undefined ? priceStr : maxPriceLocal);
      if (!Number.isFinite(val) || val <= 0) return undefined;
      const sample = computePrice(1000000);
      if (!sample.rateAvailable || sample.jpyToTargetRate <= 0) return undefined;
      const maxFinalJpy = val / sample.jpyToTargetRate;
      const baseJpy =
        maxFinalJpy / (1 + sample.marginPercent / 100) - sample.exportFeeJpy - sample.shippingJpy;
      return baseJpy > 0 ? Math.round(baseJpy) : undefined;
    },
    [maxPriceLocal, computePrice]
  );

  const runLiveJapanSearch = useCallback(
    async (targetPage = 1, overrideFilters?: CatalogFilterState) => {
      const activeExt = overrideFilters || externalFilters;
      const q = activeExt ? activeExt.searchQuery || '' : queryText;
      const mk = activeExt ? activeExt.make || 'ALL' : makeFilter;
      const md = activeExt
        ? activeExt.model && activeExt.model !== 'ALL'
          ? activeExt.model
          : ''
        : modelFilter;
      const bd = activeExt ? activeExt.bodyType || 'ALL' : bodyFilter;
      const fl = activeExt ? activeExt.fuel || 'ALL' : fuelFilter;
      const tr = activeExt ? activeExt.transmission || 'ALL' : transFilter;
      const yMin = activeExt ? activeExt.yearMin || '' : yearMin;
      const yMax = activeExt ? activeExt.yearMax || '' : yearMax;
      const maxKm = activeExt ? activeExt.maxMileageKm || '' : maxMileage;
      const maxPriceStr = activeExt ? activeExt.priceMax || '' : maxPriceLocal;

      setLiveMode(true);
      setLiveSearching(true);
      onLiveSearchingChangeRef.current?.(true);
      setLiveError('');
      setLivePage(targetPage);
      try {
        const res = await searchJpDirectFullStock({
          query: q,
          make: mk,
          model: md,
          bodyType: bd,
          fuel: fl,
          transmission: tr,
          yearMin: yMin,
          yearMax: yMax,
          maxMileage: maxKm,
          maxPriceJpy: computeMaxBaseJpy(maxPriceStr),
          source: sourceFilter,
          page: targetPage,
        });
        setLiveResult(res);
      } catch (err) {
        setLiveError((err as Error).message || 'Live Japan search failed.');
      } finally {
        setLiveSearching(false);
        onLiveSearchingChangeRef.current?.(false);
      }
    },
    [
      externalFilters,
      queryText,
      makeFilter,
      modelFilter,
      bodyFilter,
      fuelFilter,
      transFilter,
      yearMin,
      yearMax,
      maxMileage,
      maxPriceLocal,
      computeMaxBaseJpy,
      sourceFilter,
    ]
  );

  // Trigger full live Japan stock search whenever CatalogView increments fullSearchNonce
  const lastHandledSearchNonceRef = useRef(0);
  useEffect(() => {
    if (fullSearchNonce > 0 && fullSearchNonce !== lastHandledSearchNonceRef.current) {
      lastHandledSearchNonceRef.current = fullSearchNonce;
      void runLiveJapanSearch(1, externalFilters);
    }
  }, [fullSearchNonce, externalFilters, runLiveJapanSearch]);

  const handleManualAdminSync = async () => {
    if (!canManualSync || syncingNow) return;
    setSyncingNow(true);
    setSyncNotice('');
    try {
      const token = await auth?.currentUser?.getIdToken();
      if (!token) {
        setSyncNotice('Please sign in with an admin account to refresh.');
        return;
      }
      const res = await triggerJpDirectManualSync(token, { force: true });
      setSyncNotice(res.message);
      await loadCached();
    } catch (err) {
      setSyncNotice((err as Error).message || 'Manual sync failed.');
    } finally {
      setSyncingNow(false);
    }
  };

  // Dynamic make dropdown combining popular makes + cached makes
  const availableMakes = useMemo(() => {
    const set = new Set<string>(POPULAR_MAKES);
    for (const item of cachedData?.listings || []) {
      if (item.make) set.add(item.make);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [cachedData]);

  // Instant filtering on cached stock using full unified filter state
  const filteredCached = useMemo(() => {
    const list = cachedData?.listings || [];
    const qTokens = queryText.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const mLower = modelFilter.trim().toLowerCase();
    const minY = Number(yearMin) || 0;
    const maxY = Number(yearMax) || 0;
    const maxKm = Number(maxMileage) || 0;
    const minP = externalFilters?.priceMin || '';
    const maxP = maxPriceLocal || externalFilters?.priceMax || '';
    const jpyPerUsd = effectiveUsdRates?.JPY || 154;

    const matched = list.filter((car) => {
      if (sourceFilter !== 'all' && car.source !== sourceFilter) return false;
      if (makeFilter !== 'ALL' && car.make.toLowerCase() !== makeFilter.toLowerCase()) return false;
      if (mLower && !`${car.model} ${car.trim}`.toLowerCase().includes(mLower)) return false;
      if (bodyFilter !== 'ALL' && !matchesBodyType(car.bodyType, bodyFilter)) return false;
      if (fuelFilter !== 'ALL' && !matchesFuelType(car.fuelType, fuelFilter)) return false;
      if (transFilter !== 'ALL' && !matchesTransmission(car.transmission, transFilter)) return false;
      if (minY > 0 && car.year > 0 && car.year < minY) return false;
      if (maxY > 0 && car.year > 0 && car.year > maxY) return false;
      if (maxKm > 0 && car.mileageKm !== null && car.mileageKm > maxKm) return false;

      if (externalFilters?.priceRange && externalFilters.priceRange !== 'ALL') {
        const refUsd = Math.round(car.priceJpy / jpyPerUsd);
        if (!matchesPriceTierUsd(refUsd, externalFilters.priceRange)) return false;
      }
      if (externalFilters?.priceJpyRange && externalFilters.priceJpyRange !== 'ALL') {
        if (!matchesPriceJpyRange(car.priceJpy, externalFilters.priceJpyRange)) return false;
      }
      if (minP || maxP) {
        const landed = computePrice(car.priceJpy);
        const amount = landed.rateAvailable
          ? landed.finalAmount
          : Math.round((car.priceJpy / jpyPerUsd) * (effectiveUsdRates[displayCurrency] || 1));
        if (!matchesCustomPriceRange(amount, minP, maxP)) return false;
      }
      if (externalFilters?.drivetrain && externalFilters.drivetrain !== 'ALL') {
        if (!matchesDrivetrain(`${car.trim || ''} ${car.model || ''}`, externalFilters.drivetrain)) {
          return false;
        }
      }
      if (externalFilters?.engineCcRange && externalFilters.engineCcRange !== 'ALL') {
        const parsedCc =
          car.engineCc || extractEngineCcFromText(`${car.trim || ''} ${car.model || ''}`);
        if (!matchesEngineCcRange(parsedCc, externalFilters.engineCcRange)) return false;
      }
      if (externalFilters?.steering && externalFilters.steering !== 'ALL') {
        // JP Direct Dealers inventory consists of domestic Japanese RHD vehicles
        if (externalFilters.steering === 'LHD') return false;
      }
      if (externalFilters?.color && externalFilters.color !== 'ALL') {
        if (!matchesExteriorColor(car.color, externalFilters.color)) return false;
      }
      const effectiveGrade =
        externalFilters?.minGrade && externalFilters.minGrade !== 'ALL'
          ? externalFilters.minGrade
          : externalFilters?.highGradeOnly
            ? '4.5'
            : 'ALL';
      if (effectiveGrade !== 'ALL') {
        if (!matchesAuctionGrade(undefined, effectiveGrade, { mileageKm: car.mileageKm })) {
          return false;
        }
      }
      if (externalFilters?.uhdPhotosOnly && car.photos.length < 2) return false;

      if (qTokens.length > 0) {
        const hay = `${car.refId} ${car.make} ${car.model} ${car.trim} ${car.year} ${car.bodyType} ${car.fuelType} ${car.color} ${car.prefecture} ${car.chassisCode}`.toLowerCase();
        if (!qTokens.every((t) => hay.includes(t))) return false;
      }
      return true;
    });

    if (sortBy === 'price_asc') return [...matched].sort((a, b) => a.priceJpy - b.priceJpy);
    if (sortBy === 'price_desc') return [...matched].sort((a, b) => b.priceJpy - a.priceJpy);
    if (sortBy === 'year_desc') return [...matched].sort((a, b) => b.year - a.year);
    if (sortBy === 'mileage_asc') {
      return [...matched].sort(
        (a, b) => (a.mileageKm ?? 9_999_999) - (b.mileageKm ?? 9_999_999)
      );
    }
    return matched;
  }, [
    cachedData,
    sourceFilter,
    makeFilter,
    modelFilter,
    bodyFilter,
    fuelFilter,
    transFilter,
    yearMin,
    yearMax,
    maxMileage,
    maxPriceLocal,
    queryText,
    sortBy,
    computePrice,
    externalFilters,
    effectiveUsdRates,
    displayCurrency,
  ]);

  const activeListings = useMemo(() => {
    if (liveMode) {
      const list = liveResult?.listings || [];
      if (sortBy === 'price_asc') return [...list].sort((a, b) => a.priceJpy - b.priceJpy);
      if (sortBy === 'price_desc') return [...list].sort((a, b) => b.priceJpy - a.priceJpy);
      if (sortBy === 'year_desc') return [...list].sort((a, b) => b.year - a.year);
      if (sortBy === 'mileage_asc') {
        return [...list].sort((a, b) => (a.mileageKm ?? 9_999_999) - (b.mileageKm ?? 9_999_999));
      }
      return list;
    }
    const start = (cachePage - 1) * PAGE_SIZE;
    return filteredCached.slice(start, start + PAGE_SIZE);
  }, [liveMode, liveResult, filteredCached, cachePage, sortBy]);

  const totalCachePages = Math.max(1, Math.ceil(filteredCached.length / PAGE_SIZE));

  const openDetailModal = (car: JpDirectListing) => {
    setDetailCar(car);
    setActivePhotoIdx(0);
  };

  const openInquiryModal = (car: JpDirectListing) => {
    setInquiryCar(car);
    setInqError('');
    setInqSuccess(null);
    const landed = computePrice(car.priceJpy);
    setInqMessage(
      `Hello Auzio Traders team, I would like to confirm availability and request a landed CIF quote to ${activePort.name}, ${activePort.country} for ${car.year} ${car.make} ${car.model}${car.trim ? ` ${car.trim}` : ''} (Ref: ${car.refId}${canViewDealerPrices ? `, Quoted: ${landed.formattedFinal}` : ''}).`
    );
  };

  const handleInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inquiryCar) return;
    if (!inqName.trim()) {
      setInqError('Please enter your full name.');
      return;
    }
    if (!isValidEmail(inqEmail)) {
      setInqError('Please enter a valid email address.');
      return;
    }
    if (inqWhatsapp.trim() && !isValidIntlPhone(inqWhatsapp)) {
      setInqError('Phone / WhatsApp must include country code (e.g. +44 7700 900000).');
      return;
    }

    setInqSubmitting(true);
    setInqError('');
    const landed = computePrice(inquiryCar.priceJpy);
    const usdPerJpy =
      effectiveUsdRates?.JPY && effectiveUsdRates.JPY > 0
        ? 1 / effectiveUsdRates.JPY
        : 1 / 155;
    const estFobUsd = Math.round(inquiryCar.priceJpy * usdPerJpy);
    const estTotalUsd = Math.round(landed.finalJpy * usdPerJpy);

    try {
      // 1. Save inquiry in Firestore so it shows immediately in the Admin Panel
      let trackingCode = '';
      try {
        const fsRes = await submitBuyerInquiry({
          type: 'inquiry',
          isVehiclePersisted: false,
          vehicleId: inquiryCar.refId,
          vehicleStockCode: inquiryCar.refId,
          vehicleTitle: `${inquiryCar.year} ${inquiryCar.make} ${inquiryCar.model}${inquiryCar.trim ? ` ${inquiryCar.trim}` : ''}`,
          buyerName: inqName.trim(),
          buyerEmail: inqEmail.trim(),
          buyerPhone: inqWhatsapp.trim(),
          buyerCountry: activePort.country,
          destinationPortId: activePort.id,
          destinationPortName: `${activePort.name}, ${activePort.country}`,
          shippingMethod: 'roro',
          includeInsurance: true,
          fobPriceUsd: estFobUsd,
          freightUsd: Math.round(landed.shippingJpy * usdPerJpy),
          inspectionUsd: Math.round(landed.exportFeeJpy * usdPerJpy),
          insuranceUsd: 0,
          quotedCifUsd: estTotalUsd,
          currency: displayCurrency,
          message: `[JP Direct Dealers · ${inquiryCar.sourceLabel} · Ref ${inquiryCar.refId}${inqCompany.trim() ? ` · Co: ${inqCompany.trim()}` : ''}] ${inqMessage.trim()}`,
        });
        trackingCode = fsRes.trackingCode;
      } catch {
        // Non-blocking fallback if Firestore rules/network temporarily reject guest write
      }

      // 2. Post to backend /api/dealer-stock/inquiry to save server-side & dispatch email
      const apiRes = await submitJpDirectInquiry({
        refId: inquiryCar.refId,
        source: inquiryCar.source,
        make: inquiryCar.make,
        model: inquiryCar.model,
        trim: inquiryCar.trim,
        year: inquiryCar.year,
        quotedPriceFormatted: landed.formattedFinal,
        priceJpy: inquiryCar.priceJpy,
        currency: displayCurrency,
        name: inqName.trim(),
        company: inqCompany.trim(),
        email: inqEmail.trim(),
        whatsapp: inqWhatsapp.trim(),
        message: inqMessage.trim(),
        trackingCode: trackingCode || undefined,
      });

      const finalCode = trackingCode || apiRes.trackingCode;
      setInqSuccess({
        trackingCode: finalCode,
        carTitle: `${inquiryCar.year} ${inquiryCar.make} ${inquiryCar.model}`,
        refId: inquiryCar.refId,
      });
      onInquirySubmitted?.(finalCode);
    } catch (err) {
      setInqError((err as Error).message || 'Unable to submit your inquiry right now.');
    } finally {
      setInqSubmitting(false);
    }
  };

  const resetAllLocalFilters = () => {
    setSourceFilter('all');
    setQueryText('');
    setMakeFilter('ALL');
    setModelFilter('');
    setBodyFilter('ALL');
    setFuelFilter('ALL');
    setTransFilter('ALL');
    setYearMin('');
    setYearMax('');
    setMaxMileage('');
    setMaxPriceLocal('');
    setLiveMode(false);
    setLiveResult(null);
    setLiveError('');
    setCachePage(1);
    onResetAllFilters?.();
  };

  return (
    <div className="space-y-4">
      {/* Header Banner: Cars We Can Source From Japan (hidden when CatalogView renders the unified network banner) */}
      {!hideExternalChrome && (
        <div className="bg-[#0B1B33] text-white rounded-xl p-5 border border-[#0B1B33] space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-red-300">
                <Globe2 className="w-3.5 h-3.5" />
                <span>Japan Direct Stock Network</span>
              </div>
              <h2 className="text-[18px] font-bold tracking-tight text-white">
                Cars We Can Source From Japan
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed">
                Browse cached vehicles or search{' '}
                <strong className="text-white tabular-nums">
                  {(cachedData?.totalAvailableCount || 0).toLocaleString()}
                </strong>{' '}
                live Japanese dealer listings
                {showThirdPartyBadges ? ' from Apple Auto Network & FLEX Japan' : ''}. Every listing
                is normalized in English with estimated landed pricing in{' '}
                <strong className="text-white">{displayCurrency}</strong>.
              </p>
            </div>

            <div className="flex flex-col items-start sm:items-end gap-2">
              {showThirdPartyBadges && (
                <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                  <span className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/15 text-white">
                    Apple Auto: {(cachedData?.sourceAvailableCounts?.apple_auto || 0).toLocaleString()}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/15 text-white">
                    FLEX Japan: {(cachedData?.sourceAvailableCounts?.flex_japan || 0).toLocaleString()}
                  </span>
                </div>
              )}
              <div className="flex items-center gap-2 text-xs text-slate-300 tabular-nums">
                <span>Updated: {formatSyncTimestamp(cachedData?.lastSyncedAt || null)}</span>
                {canManualSync && (
                  <button
                    type="button"
                    onClick={handleManualAdminSync}
                    disabled={syncingNow}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white font-semibold text-xs transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingNow ? 'animate-spin' : ''}`} />
                    {syncingNow ? 'Syncing...' : 'Refresh Cache'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {syncNotice && (
            <div className="text-xs bg-white/10 border border-white/20 rounded-lg px-3 py-2 text-amber-200">
              {syncNotice}
            </div>
          )}
        </div>
      )}

      {/* Filter Bar + "Search Full Japan Stock" Live Search Trigger */}
      {hideExternalChrome ? (
        <div className="bg-white border border-[#E5E7EB] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {showThirdPartyBadges && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    {
                      id: 'all',
                      label: 'All JP Direct Dealers',
                      count: cachedData?.totalCached || 0,
                    },
                    {
                      id: 'apple_auto',
                      label: 'Apple Auto Network',
                      count: cachedData?.sourceCachedCounts?.apple_auto || 0,
                    },
                    {
                      id: 'flex_japan',
                      label: 'FLEX Japan',
                      count: cachedData?.sourceCachedCounts?.flex_japan || 0,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setSourceFilter(tab.id);
                      setCachePage(1);
                      if (liveMode) setLiveMode(false);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      sourceFilter === tab.id
                        ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                        : 'bg-[#F8FAFC] text-[#0F172A] border-[#E2E8F0] hover:border-[#0B1B33]'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <span className="tabular-nums opacity-80">({tab.count})</span>
                    )}
                  </button>
                ))}
              </div>
            )}

            <div className="text-xs text-[#475569] tabular-nums">
              {liveMode ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#C8102E]">
                  <Sparkles className="w-3.5 h-3.5 text-[#C8102E]" />
                  Live Japan Search Mode ·{' '}
                  {liveSearching
                    ? 'Querying Japan dealer inventory...'
                    : `${(liveResult?.totalMatches || 0).toLocaleString()} live matches (Page ${livePage}${liveResult?.cached ? ' · 10m cache' : ''})`}
                </span>
              ) : (
                <span>
                  Showing <strong className="text-[#0F172A]">{filteredCached.length.toLocaleString()}</strong>{' '}
                  instant cached vehicles (out of{' '}
                  <strong className="text-[#0F172A]">
                    {(cachedData?.totalAvailableCount || 0).toLocaleString()}
                  </strong>{' '}
                  live Japan listings)
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {liveMode && (
              <button
                type="button"
                onClick={() => {
                  setLiveMode(false);
                  setLiveError('');
                }}
                className="px-3 py-1.5 text-xs font-semibold text-[#334155] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-lg cursor-pointer whitespace-nowrap"
              >
                Back to Instant Cache
              </button>
            )}
            {canManualSync && (
              <button
                type="button"
                onClick={handleManualAdminSync}
                disabled={syncingNow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1B33] hover:bg-[#13284A] text-white font-semibold text-xs cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingNow ? 'animate-spin' : ''}`} />
                <span>{syncingNow ? 'Syncing...' : 'Refresh Cache'}</span>
              </button>
            )}
          </div>

          {syncNotice && (
            <div className="w-full text-xs bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-amber-800">
              {syncNotice}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-[#E5E7EB] rounded-xl p-4 space-y-3">
        {/* Source Filter Tabs (third-party source names hidden unless enabled in Settings) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E5E7EB]">
          {showThirdPartyBadges ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: 'all',
                    label: 'All JP Direct Dealers',
                    count: cachedData?.totalCached || 0,
                  },
                  {
                    id: 'apple_auto',
                    label: 'Apple Auto Network',
                    count: cachedData?.sourceCachedCounts?.apple_auto || 0,
                  },
                  {
                    id: 'flex_japan',
                    label: 'FLEX Japan',
                    count: cachedData?.sourceCachedCounts?.flex_japan || 0,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSourceFilter(tab.id);
                    setCachePage(1);
                    if (liveMode) setLiveMode(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                    sourceFilter === tab.id
                      ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                      : 'bg-[#F7F8FA] text-[#111827] border-[#E5E7EB] hover:border-[#0B1B33]'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  {tab.count > 0 && (
                    <span
                      className={`text-xs tabular-nums px-1.5 py-0.5 rounded-full ${
                        sourceFilter === tab.id
                          ? 'bg-[#C8102E] text-white'
                          : 'bg-slate-200 text-[#111827]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <div className="text-xs font-semibold text-[#111827] tabular-nums">
              Japan Direct Network · {(cachedData?.totalCached || 0).toLocaleString()} cached
            </div>
          )}

          <div className="flex items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg"
            >
              <option value="default">Sort: Featured</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="year_desc">Year: Newest First</option>
              <option value="mileage_asc">Mileage: Lowest First</option>
            </select>
            <button
              type="button"
              onClick={resetAllLocalFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </div>

        {/* Multi-Field Filter Grid */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runLiveJapanSearch(1);
          }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5"
        >
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => {
                setQueryText(e.target.value);
                setCachePage(1);
              }}
              placeholder="Keyword (e.g. Prado, HiAce, Prius, Jimny)..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C8102E]"
            />
          </div>

          <select
            value={makeFilter}
            onChange={(e) => {
              setMakeFilter(e.target.value);
              setCachePage(1);
            }}
            className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C8102E]"
          >
            <option value="ALL">All Makes (English / JP)</option>
            {availableMakes.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <input
            type="text"
            value={modelFilter}
            onChange={(e) => {
              setModelFilter(e.target.value);
              setCachePage(1);
            }}
            placeholder="Model (e.g. Land Cruiser, Civic, Fit)"
            className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C8102E]"
          />

          <select
            value={bodyFilter}
            onChange={(e) => {
              setBodyFilter(e.target.value);
              setCachePage(1);
            }}
            className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C8102E]"
          >
            <option value="ALL">All Body Types</option>
            {BODY_TYPES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            value={fuelFilter}
            onChange={(e) => {
              setFuelFilter(e.target.value);
              setCachePage(1);
            }}
            className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C8102E]"
          >
            <option value="ALL">All Fuel Types</option>
            {FUEL_TYPES.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <select
            value={transFilter}
            onChange={(e) => {
              setTransFilter(e.target.value);
              setCachePage(1);
            }}
            className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C8102E]"
          >
            <option value="ALL">All Transmissions</option>
            {TRANSMISSIONS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="number"
              min={1985}
              max={2027}
              value={yearMin}
              onChange={(e) => {
                setYearMin(e.target.value);
                setCachePage(1);
              }}
              placeholder="Min Year"
              className="px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C8102E]"
            />
            <input
              type="number"
              min={1985}
              max={2027}
              value={yearMax}
              onChange={(e) => {
                setYearMax(e.target.value);
                setCachePage(1);
              }}
              placeholder="Max Year"
              className="px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C8102E]"
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="number"
              min={0}
              step="any"
              value={maxMileage}
              onChange={(e) => {
                setMaxMileage(e.target.value);
                setCachePage(1);
              }}
              placeholder="Max km"
              className="px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C8102E]"
            />
            <input
              type="number"
              min={0}
              step="any"
              value={maxPriceLocal}
              onChange={(e) => {
                setMaxPriceLocal(e.target.value);
                setCachePage(1);
              }}
              placeholder={`Max ${displayCurrency}`}
              className="px-2.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#C8102E]"
            />
          </div>

          {/* Search Full Japan Stock CTA Row */}
          <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-xs text-slate-600">
              {liveMode ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#C8102E]">
                  <Sparkles className="w-3.5 h-3.5 text-[#c8102e]" />
                  Live Japan Search Mode ·{' '}
                  {liveSearching
                    ? 'Querying Japan dealer inventory...'
                    : `${(liveResult?.totalMatches || 0).toLocaleString()} live matches (Page ${livePage}${liveResult?.cached ? ' · 10m cache' : ''})`}
                </span>
              ) : (
                <span>
                  Showing <strong className="text-slate-900">{filteredCached.length}</strong> instant
                  cached vehicles (out of{' '}
                  <strong className="text-slate-900">
                    {(cachedData?.totalAvailableCount || 0).toLocaleString()}
                  </strong>{' '}
                  live Japan listings)
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {liveMode && (
                <button
                  type="button"
                  onClick={() => {
                    setLiveMode(false);
                    setLiveError('');
                  }}
                  className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                >
                  Back to Instant Cache
                </button>
              )}
              <button
                type="submit"
                disabled={liveSearching}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-[#c8102e] to-[#a30d25] hover:from-[#a30d25] hover:to-[#850a1e] rounded-xl shadow-xs cursor-pointer disabled:opacity-60"
              >
                {liveSearching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                <span>Search Full Japan Stock</span>
              </button>
            </div>
          </div>
        </form>
      </div>
      )}

      {/* Error Banner */}
      {(error || liveError) && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{liveError || error}</span>
          </div>
          <button
            type="button"
            onClick={() => (liveMode ? void runLiveJapanSearch(livePage) : void loadCached())}
            className="px-3 py-1 bg-white border border-red-300 rounded-lg font-bold text-red-800 hover:bg-red-100 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {(loading || liveSearching) && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden animate-pulse"
            >
              <div className="aspect-[16/10] bg-slate-100" />
              <div className="p-4 space-y-2.5">
                <div className="h-4 bg-slate-100 rounded w-3/4" />
                <div className="h-3 bg-slate-100 rounded w-1/2" />
                <div className="h-8 bg-slate-100 rounded w-1/3" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && !liveSearching && activeListings.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-10 text-center space-y-3">
          <Car className="w-10 h-10 text-slate-300 mx-auto" />
          <div className="text-base font-bold text-[#0F172A]">
            {cachedData && cachedData.totalCached === 0
              ? 'Initial Japan Dealer Sync Running...'
              : 'No matching vehicles in current view'}
          </div>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            {cachedData && cachedData.totalCached === 0
              ? 'Our server is syncing live Japan dealer listings. This takes a few seconds.'
              : 'Try clicking "Search Full Japan Stock" above to query additional live listings directly from Japan, or broaden your filters.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {!liveMode && (
              <button
                type="button"
                onClick={() => void runLiveJapanSearch(1)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg transition-colors cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                Search Full Japan Stock
              </button>
            )}
            <button
              type="button"
              onClick={resetAllLocalFilters}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
            >
              Clear Filters
            </button>
          </div>
        </div>
      )}

      {/* Responsive Vehicle Grid */}
      {!loading && !liveSearching && activeListings.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {activeListings.map((car) => {
            const landed = computePrice(car.priceJpy);
            const cover = car.photos[0] || '';
            const usdPerJpy =
              effectiveUsdRates?.JPY && effectiveUsdRates.JPY > 0
                ? 1 / effectiveUsdRates.JPY
                : 1 / 155;
            const ukEstimate = isUkDestination
              ? calculateUkLandedEstimate({
                  carPriceUsd: Math.round(car.priceJpy * usdPerJpy),
                  shippingUsd: Math.round((landed.shippingJpy + landed.exportFeeJpy) * usdPerJpy),
                })
              : null;

            return (
              <article
                key={car.refId}
                className="group bg-white border border-slate-200 hover:border-slate-300 rounded-xl overflow-hidden shadow-xs hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 flex flex-col"
              >
                {/* Photo */}
                <button
                  type="button"
                  onClick={() => openDetailModal(car)}
                  className="relative aspect-[16/10] bg-slate-100 overflow-hidden w-full text-left cursor-pointer"
                >
                  {cover ? (
                    <img
                      src={cover}
                      alt={`${car.year} ${car.make} ${car.model}`}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 text-xs gap-1">
                      <ImageOff className="w-6 h-6" />
                      <span>Photo available on request</span>
                    </div>
                  )}

                  {/* Top Badges (Staff-only dealer network label when enabled) */}
                  {showThirdPartyBadges && (
                    <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
                      <span className="px-2 py-0.5 rounded-md bg-[#0F172A]/90 text-white text-xs font-semibold">
                        {car.source === 'flex_japan' ? 'FLEX Japan' : 'Apple Network'}
                      </span>
                    </div>
                  )}

                  {/* Repair History Badge */}
                  <div className="absolute bottom-2.5 left-2.5">
                    {car.repairHistory === 'No Repair History' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-xs font-semibold">
                        <ShieldCheck className="w-3 h-3" />
                        No Repair History
                      </span>
                    ) : car.repairHistory === 'Repair History Noted' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-600 text-white text-xs font-semibold">
                        <AlertTriangle className="w-3 h-3" />
                        Repair History Noted
                      </span>
                    ) : null}
                  </div>
                </button>

                {/* Body */}
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <div>
                      <button
                        type="button"
                        onClick={() => openDetailModal(car)}
                        className="text-left text-[16px] font-semibold text-[#0F172A] hover:text-[#DC2626] transition-colors line-clamp-1 cursor-pointer"
                      >
                        {car.year > 0 ? `${car.year} ` : ''}
                        {car.make} {car.model}
                      </button>
                      {car.trim && (
                        <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">
                          {car.trim}
                        </p>
                      )}
                    </div>

                    {/* Core Specs Grid */}
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs text-slate-500 pt-1">
                      <div className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="font-semibold text-[#0F172A] tabular-nums">
                          {car.yearLabel}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Gauge className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="tabular-nums">
                          {car.mileageKm !== null ? `${car.mileageKm.toLocaleString()} km` : 'Verify km'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Fuel className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{car.fuelType}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Settings2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">
                          {car.transmission} · {car.drivetrain}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Car className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{car.bodyType}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{car.location}</span>
                      </div>
                    </div>
                  </div>

                  {/* Landed Pricing + CTA */}
                  <div className="pt-3 border-t border-slate-200 space-y-2.5">
                    {canViewDealerPrices ? (
                      <div>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-500">
                            Est. CIF ({displayCurrency})
                          </span>
                          <span className="text-[18px] font-bold text-[#0F172A] tabular-nums">
                            {landed.formattedFinal}
                          </span>
                        </div>
                        {ukEstimate && (
                          <div className="flex items-center justify-between text-xs text-[#0F172A] bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 mt-1.5">
                            <span>UK Landed (est. +10% duty, 20% VAT)</span>
                            <span className="font-bold tabular-nums">
                              {formatUsdInCurrency(ukEstimate.totalLandedUsd, displayCurrency, effectiveUsdRates)}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center justify-between text-xs text-slate-500 mt-1 tabular-nums">
                          <span>Japan Base: {formatJpyAmount(car.priceJpy)}</span>
                          {car.color && car.color !== 'Not Specified' && (
                            <span className="truncate max-w-[110px]">{car.color}</span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
                          <Lock className="w-3.5 h-3.5 text-[#DC2626]" />
                          <span>Dealer Pricing</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenLogin('login')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <LogIn className="w-3 h-3" />
                          Log in
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => openDetailModal(car)}
                        className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer transition-colors"
                      >
                        Specs &amp; Photos
                      </button>
                      <button
                        type="button"
                        onClick={() => openInquiryModal(car)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer transition-colors"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Inquire / Quote
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination Bar (Both Cache & Live Japan Search) */}
      {!loading && !liveSearching && activeListings.length > 0 && (
        <div className="flex items-center justify-between bg-white border border-slate-200 rounded-xl px-4 py-3 text-xs">
          <div className="text-slate-600 font-medium">
            {liveMode
              ? `Live Japan Search · Page ${livePage}`
              : `Page ${cachePage} of ${totalCachePages} (${filteredCached.length} cached vehicles)`}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={liveMode ? livePage <= 1 : cachePage <= 1}
              onClick={() => {
                if (liveMode) {
                  void runLiveJapanSearch(Math.max(1, livePage - 1));
                } else {
                  setCachePage((p) => Math.max(1, p - 1));
                }
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              Previous
            </button>
            <button
              type="button"
              disabled={liveMode ? !liveResult?.hasNextPage : cachePage >= totalCachePages}
              onClick={() => {
                if (liveMode) {
                  void runLiveJapanSearch(livePage + 1);
                } else {
                  setCachePage((p) => Math.min(totalCachePages, p + 1));
                }
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              Next
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Photo Gallery & Full Specifications Modal */}
      {detailCar && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDetailCar(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="auzio-modal-in relative bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200"
          >
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-5 py-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#C8102E] tabular-nums">
                  REF: {detailCar.refId}
                  {showThirdPartyBadges ? ` · ${detailCar.sourceLabel}` : ''}
                </div>
                <h3 className="text-[18px] font-bold text-[#111827]">
                  {detailCar.year > 0 ? `${detailCar.year} ` : ''}
                  {detailCar.make} {detailCar.model} {detailCar.trim}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailCar(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Photo Gallery */}
              <div className="lg:col-span-7 space-y-3">
                <div className="relative aspect-[16/10] bg-slate-100 rounded-xl overflow-hidden border border-slate-200">
                  {detailCar.photos.length > 0 ? (
                    <img
                      src={detailCar.photos[activePhotoIdx] || detailCar.photos[0]}
                      alt={detailCar.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 text-xs gap-1">
                      <ImageOff className="w-8 h-8" />
                      <span>Additional photos supplied upon inquiry</span>
                    </div>
                  )}
                  {detailCar.photos.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setActivePhotoIdx(
                            (i) => (i - 1 + detailCar.photos.length) % detailCar.photos.length
                          )
                        }
                        className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-slate-950/70 text-white cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setActivePhotoIdx((i) => (i + 1) % detailCar.photos.length)
                        }
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full bg-slate-950/70 text-white cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>

                {detailCar.equipment.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-slate-700">Key Equipment</div>
                    <div className="flex flex-wrap gap-1.5">
                      {detailCar.equipment.map((eq) => (
                        <span
                          key={eq}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-medium"
                        >
                          {eq}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Specs & Pricing */}
              <div className="lg:col-span-5 space-y-4">
                {(() => {
                  const landed = computePrice(detailCar.priceJpy);
                  return canViewDealerPrices ? (
                    <div className="bg-[#0B1B33] text-white rounded-xl p-4 space-y-1.5">
                      <div className="text-xs uppercase tracking-wider text-slate-300">
                        Estimated Landed Price ({displayCurrency})
                      </div>
                      <div className="text-[24px] font-bold tabular-nums">
                        {landed.formattedFinal}
                      </div>
                      <div className="text-xs text-slate-300 tabular-nums">
                        Japan Base: {formatJpyAmount(detailCar.priceJpy)} · Incl. export fee &amp;
                        ocean freight
                      </div>
                      <p className="text-xs text-slate-400 pt-1">
                        Estimate only. Final price and availability confirmed by our export desk.
                      </p>
                    </div>
                  ) : (
                    <div className="bg-slate-900 text-white rounded-xl p-4 space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                        <Lock className="w-4 h-4" />
                        <span>Log in to view dealer landed pricing</span>
                      </div>
                      <p className="text-xs text-slate-300">
                        Sign in to see full landed prices converted to {displayCurrency} plus base
                        JPY breakdown.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setDetailCar(null);
                          onOpenLogin('login');
                        }}
                        className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                      >
                        Log In / Register Free
                      </button>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-2 gap-2 text-xs">
                  {[
                    { icon: Calendar, label: 'Model Year', val: detailCar.yearLabel },
                    {
                      icon: Gauge,
                      label: 'Mileage',
                      val:
                        detailCar.mileageKm !== null
                          ? `${detailCar.mileageKm.toLocaleString()} km`
                          : 'To be confirmed',
                    },
                    { icon: Fuel, label: 'Fuel Type', val: detailCar.fuelType },
                    { icon: Settings2, label: 'Transmission', val: detailCar.transmission },
                    { icon: Compass, label: 'Drivetrain', val: detailCar.drivetrain },
                    { icon: Car, label: 'Body Type', val: detailCar.bodyType },
                    { icon: Palette, label: 'Exterior Color', val: detailCar.color },
                    { icon: MapPin, label: 'Prefecture', val: detailCar.location },
                  ].map((spec) => (
                    <div
                      key={spec.label}
                      className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80"
                    >
                      <div className="text-[10px] text-slate-500 flex items-center gap-1">
                        <spec.icon className="w-3 h-3" />
                        {spec.label}
                      </div>
                      <div className="font-bold text-slate-900 mt-0.5 truncate">{spec.val}</div>
                    </div>
                  ))}
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Repair History (修復歴)</span>
                    <span
                      className={`font-bold ${
                        detailCar.repairHistory === 'No Repair History'
                          ? 'text-emerald-700'
                          : detailCar.repairHistory === 'Repair History Noted'
                            ? 'text-amber-700'
                            : 'text-slate-700'
                      }`}
                    >
                      {detailCar.repairHistory}
                    </span>
                  </div>
                  {detailCar.engineCc && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Engine Displacement</span>
                      <span className="tabular-nums font-bold text-slate-900">
                        {detailCar.engineCc.toLocaleString()} cc
                      </span>
                    </div>
                  )}
                  {detailCar.chassisCode && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Model / Chassis Code</span>
                      <span className="tabular-nums font-bold text-slate-900">
                        {detailCar.chassisCode}
                      </span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const target = detailCar;
                    setDetailCar(null);
                    openInquiryModal(target);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-[#c8102e] hover:bg-[#a30d25] text-white font-bold text-sm shadow-sm cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  Inquire / Request Quote
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Inquire / Request Quote Modal */}
      {inquiryCar && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !inqSubmitting) setInquiryCar(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="auzio-modal-in relative bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-slate-200"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <div className="text-[11px] tabular-nums font-bold text-[#C8102E]">
                  INTERNAL REF: {inquiryCar.refId}
                </div>
                <h3 className="text-base font-extrabold text-slate-950">
                  Inquire / Request Quote
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInquiryCar(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {inqSuccess ? (
              <div className="p-6 text-center space-y-4">
                <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
                <div className="space-y-1">
                  <h4 className="text-lg font-extrabold text-slate-950">
                    Inquiry Sent Successfully
                  </h4>
                  <p className="text-xs text-slate-600">
                    Our Yokohama Export Desk has logged your request for{' '}
                    <strong>{inqSuccess.carTitle}</strong> ({inqSuccess.refId}).
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 tabular-nums text-xs">
                  Tracking Reference: <strong className="text-[#C8102E]">{inqSuccess.trackingCode}</strong>
                </div>
                <button
                  type="button"
                  onClick={() => setInquiryCar(null)}
                  className="px-5 py-2.5 bg-[#090b10] text-white text-xs font-bold rounded-xl cursor-pointer"
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleInquirySubmit} className="p-5 space-y-3.5">
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-950 truncate">
                      {inquiryCar.year} {inquiryCar.make} {inquiryCar.model}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      Ref: {inquiryCar.refId} · {inquiryCar.location}
                    </div>
                  </div>
                  {canViewDealerPrices && (
                    <div className="text-right shrink-0">
                      <div className="tabular-nums font-extrabold text-slate-950">
                        {computePrice(inquiryCar.priceJpy).formattedFinal}
                      </div>
                      <div className="text-[10px] text-slate-500">Est. Landed</div>
                    </div>
                  )}
                </div>

                {inqError && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    {inqError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={inqName}
                      onChange={(e) => setInqName(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#C8102E]"
                      placeholder="Your name"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Company (Optional)
                    </label>
                    <input
                      type="text"
                      value={inqCompany}
                      onChange={(e) => setInqCompany(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#C8102E]"
                      placeholder="Dealership or company"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Email Address *
                    </label>
                    <input
                      type="email"
                      required
                      value={inqEmail}
                      onChange={(e) => setInqEmail(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#C8102E]"
                      placeholder="you@company.com"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      WhatsApp / Phone
                    </label>
                    <input
                      type="tel"
                      value={inqWhatsapp}
                      onChange={(e) => setInqWhatsapp(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-[#E5E7EB] rounded-lg focus:outline-none focus:border-[#0B1B33]"
                      placeholder="+44 7700 900000"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Message &amp; Destination Port
                  </label>
                  <textarea
                    rows={4}
                    value={inqMessage}
                    onChange={(e) => setInqMessage(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#C8102E]"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setInquiryCar(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={inqSubmitting}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-[#c8102e] hover:bg-[#a30d25] rounded-xl cursor-pointer disabled:opacity-60"
                  >
                    {inqSubmitting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    {inqSubmitting ? 'Sending...' : 'Send Quote Request'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
