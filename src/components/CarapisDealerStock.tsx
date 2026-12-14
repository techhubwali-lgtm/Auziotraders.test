import {
  AlertTriangle,
  Calendar,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileCheck2,
  Fuel,
  Gauge,
  Globe2,
  Heart,
  ImageOff,
  Info,
  LayoutGrid,
  List,
  Lock,
  LogIn,
  MapPin,
  RotateCcw,
  Send,
  Settings2,
  ShieldCheck,
  TrendingDown,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  calculateDealerGbpPrice,
  formatGbpAmount,
  formatJpyAmount,
} from '../config/dealerPricingConfig';
import { getPortById } from '../data/ports';
import {
  dispatchDealerStockInquiryEmail,
  fetchCachedDealerStock,
} from '../services/carapisClient';
import { submitBuyerInquiry } from '../services/firestoreService';
import { useModalEscapeAndLock } from './ui/DesignSystem';
import type {
  CarapisListingsResponse,
  CarapisPublicListing,
  CarapisSourceMeta,
  CompanySettings,
  CurrencyCode,
  UserProfile,
} from '../types/portal';

import {
  PRICE_TIERS,
  type CatalogFilterState,
  type CatalogSortKey,
  extractEngineCcFromText,
  matchesAuctionDay,
  matchesAuctionGrade,
  matchesBodyType,
  matchesCustomPriceRange,
  matchesDrivetrain,
  matchesEngineCcRange,
  matchesExteriorColor,
  matchesFuelType,
  matchesPriceJpyRange,
  matchesPriceTierUsd,
  matchesSearchTokens,
  matchesTransmission,
  normalizeBodyTypeLabel,
} from '../utils/catalogFilterUtils';

export interface DealerStockCatalogSummary {
  total: number;
  makeCounts: Record<string, number>;
  bodyCounts: Record<string, number>;
  modelsByMake: Record<string, { name: string; count: number }[]>;
}

interface CarapisDealerStockProps {
  currency?: CurrencyCode;
  settings: CompanySettings;
  liveFxRates?: Record<string, number>;
  jpyFxRates?: Record<string, number>;
  selectedPortId: string;
  canViewDealerPrices: boolean;
  userProfile?: UserProfile | null;
  externalFilters?: CatalogFilterState;
  externalSortBy?: CatalogSortKey;
  resetNonce?: number;
  onExternalFilterChange?: (patch: Partial<CatalogFilterState>) => void;
  onResetAllFilters?: () => void;
  onOpenLogin: (mode?: 'login' | 'signup') => void;
  onInquirySubmitted?: (trackingCode: string) => void;
  onCountLoaded?: (count: number) => void;
  onMetaLoaded?: (meta: { totalCached: number; lastSyncedAt: string | null }) => void;
  onFilteredCountChange?: (count: number) => void;
  onCatalogSummary?: (summary: DealerStockCatalogSummary) => void;
}

type RegionTab = 'ALL' | 'JAPAN' | 'INTERNATIONAL';

interface LocalDealerFilterState {
  regionTab: RegionTab;
  source: string;
  maxPriceGbp: string;
}

const INITIAL_LOCAL_FILTERS: LocalDealerFilterState = {
  regionTab: 'ALL',
  source: 'ALL',
  maxPriceGbp: '',
};

const PAGE_SIZE = 18;

function formatOriginalVehiclePrice(car: CarapisPublicListing): string {
  const origCurrency = (car.originalCurrency || car.currency || 'JPY').toUpperCase();
  const origAmount =
    typeof car.priceOriginal === 'number' && car.priceOriginal > 0
      ? car.priceOriginal
      : car.priceJpy;
  if (origCurrency === 'JPY') {
    return formatJpyAmount(car.priceJpy);
  }
  return `${origCurrency} ${Math.round(origAmount).toLocaleString('en-US')}`;
}

export function CarapisDealerStock({
  currency = 'GBP',
  settings,
  liveFxRates,
  jpyFxRates,
  selectedPortId,
  canViewDealerPrices,
  userProfile,
  externalFilters,
  externalSortBy,
  resetNonce = 0,
  onExternalFilterChange,
  onResetAllFilters,
  onOpenLogin,
  onInquirySubmitted,
  onCountLoaded,
  onMetaLoaded,
  onFilteredCountChange,
  onCatalogSummary,
}: CarapisDealerStockProps) {
  const [data, setData] = useState<CarapisListingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [localFilters, setLocalFilters] = useState<LocalDealerFilterState>(INITIAL_LOCAL_FILTERS);
  const [showAllDealers, setShowAllDealers] = useState(false);
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<'newest' | 'price_asc' | 'price_desc' | 'year_desc' | 'mileage_asc'>('newest');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [savedIds, setSavedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('auzio_saved_dealer_cars_v1');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const toggleSaved = (id: string) => {
    setSavedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem('auzio_saved_dealer_cars_v1', JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const [detailCar, setDetailCar] = useState<CarapisPublicListing | null>(null);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);

  const [inquiryCar, setInquiryCar] = useState<CarapisPublicListing | null>(null);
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
    emailDispatched: boolean;
  } | null>(null);

  useModalEscapeAndLock(Boolean(detailCar), () => setDetailCar(null));
  useModalEscapeAndLock(Boolean(inquiryCar), () => {
    if (!inqSubmitting) setInquiryCar(null);
  });

  const effectiveUsdRates = liveFxRates || settings.exchangeRates;
  const activePort = useMemo(() => getPortById(selectedPortId), [selectedPortId]);

  useEffect(() => {
    setPage(1);
  }, [externalFilters]);

  useEffect(() => {
    if (resetNonce > 0) {
      setLocalFilters(INITIAL_LOCAL_FILTERS);
      setPage(1);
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

  useEffect(() => {
    if (!externalSortBy) return;
    if (externalSortBy === 'fob_asc') setSortBy('price_asc');
    else if (externalSortBy === 'fob_desc') setSortBy('price_desc');
    else if (externalSortBy === 'year_desc') setSortBy('year_desc');
    else if (externalSortBy === 'mileage_asc') setSortBy('mileage_asc');
    else setSortBy('newest');
  }, [externalSortBy]);

  const onCountLoadedRef = useRef(onCountLoaded);
  const onMetaLoadedRef = useRef(onMetaLoaded);
  const onFilteredCountChangeRef = useRef(onFilteredCountChange);
  const onCatalogSummaryRef = useRef(onCatalogSummary);
  onCountLoadedRef.current = onCountLoaded;
  onMetaLoadedRef.current = onMetaLoaded;
  onFilteredCountChangeRef.current = onFilteredCountChange;
  onCatalogSummaryRef.current = onCatalogSummary;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    void fetchCachedDealerStock(controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setData(res);
        onCountLoadedRef.current?.(res.totalCached);
        onMetaLoadedRef.current?.({
          totalCached: res.totalCached,
          lastSyncedAt: res.lastSyncedAt || null,
        });
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError('Unable to load cached dealer stock from server.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, []);

  const listings = useMemo(() => data?.listings || [], [data]);
  const availableSources = useMemo<CarapisSourceMeta[]>(
    () => data?.availableSources || [],
    [data]
  );

  const japanSources = useMemo(
    () => availableSources.filter((s) => s.isJapan),
    [availableSources]
  );
  const internationalSources = useMemo(
    () => availableSources.filter((s) => !s.isJapan),
    [availableSources]
  );

  const japanCachedTotal = useMemo(
    () => listings.filter((c) => c.isJapan !== false).length,
    [listings]
  );
  const internationalCachedTotal = useMemo(
    () => listings.filter((c) => c.isJapan === false).length,
    [listings]
  );

  const visibleSourcesForRegion = useMemo(() => {
    const base =
      localFilters.regionTab === 'JAPAN'
        ? japanSources
        : localFilters.regionTab === 'INTERNATIONAL'
          ? internationalSources
          : availableSources;
    return [...base].sort((a, b) => {
      if (b.cachedCount !== a.cachedCount) return b.cachedCount - a.cachedCount;
      if (a.isJapan !== b.isJapan) return a.isJapan ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [availableSources, japanSources, internationalSources, localFilters.regionTab]);

  // Pre-compute final GBP price for every cached listing using single editable config + live FX
  const pricedListings = useMemo(() => {
    return listings.map((car) => ({
      car,
      pricing: calculateDealerGbpPrice(car.priceJpy, effectiveUsdRates, jpyFxRates),
    }));
  }, [listings, effectiveUsdRates, jpyFxRates]);

  // Scope Make / Model / Body Type / Total counts strictly to the selected Region & Dealer Source
  const sourceScopedListings = useMemo(() => {
    return listings.filter((car) => {
      if (localFilters.regionTab === 'JAPAN' && car.isJapan === false) return false;
      if (localFilters.regionTab === 'INTERNATIONAL' && car.isJapan !== false) return false;
      if (localFilters.source !== 'ALL' && car.source !== localFilters.source) return false;
      return true;
    });
  }, [listings, localFilters.regionTab, localFilters.source]);

  useEffect(() => {
    if (!data || !onCatalogSummaryRef.current) return;
    const makeCounts: Record<string, number> = {};
    const bodyCounts: Record<string, number> = {};
    const modelMap = new Map<string, Map<string, number>>();
    for (const item of sourceScopedListings) {
      makeCounts[item.make] = (makeCounts[item.make] || 0) + 1;
      const normBody = normalizeBodyTypeLabel(item.bodyType);
      bodyCounts[normBody] = (bodyCounts[normBody] || 0) + 1;
      let mMap = modelMap.get(item.make);
      if (!mMap) {
        mMap = new Map<string, number>();
        modelMap.set(item.make, mMap);
      }
      mMap.set(item.model, (mMap.get(item.model) || 0) + 1);
    }
    const modelsByMake: Record<string, { name: string; count: number }[]> = {};
    for (const [mk, mMap] of modelMap.entries()) {
      modelsByMake[mk] = Array.from(mMap.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([name, count]) => ({ name, count }));
    }
    onCatalogSummaryRef.current({
      total: sourceScopedListings.length,
      makeCounts,
      bodyCounts,
      modelsByMake,
    });
  }, [data, sourceScopedListings]);

  // Filter strictly in-memory against cached listings (zero API requests) using unified filter state
  const filteredListings = useMemo(() => {
    const ext = externalFilters;
    const extMake = ext?.make && ext.make !== 'ALL' ? ext.make.toLowerCase() : null;
    const extModel = ext?.model && ext.model !== 'ALL' ? ext.model.toLowerCase() : null;
    const yMin = ext?.yearMin ? Number(ext.yearMin) : null;
    const yMax = ext?.yearMax ? Number(ext.yearMax) : null;
    const maxKm = ext?.maxMileageKm ? Number(ext.maxMileageKm) : null;
    const maxGbp = localFilters.maxPriceGbp ? Number(localFilters.maxPriceGbp) : null;
    const jpyPerUsd = effectiveUsdRates.JPY || 154;

    return pricedListings.filter(({ car, pricing }) => {
      if (localFilters.regionTab === 'JAPAN' && car.isJapan === false) return false;
      if (localFilters.regionTab === 'INTERNATIONAL' && car.isJapan !== false) return false;
      if (localFilters.source !== 'ALL' && car.source !== localFilters.source) return false;

      if (extMake && car.make.toLowerCase() !== extMake) return false;
      if (extModel && car.model.toLowerCase() !== extModel) return false;
      if (yMin && Number.isFinite(yMin) && car.year < yMin) return false;
      if (yMax && Number.isFinite(yMax) && car.year > yMax) return false;
      if (maxKm && Number.isFinite(maxKm) && car.mileageKm !== null && car.mileageKm > maxKm) {
        return false;
      }
      if (maxGbp && Number.isFinite(maxGbp) && pricing.rateAvailable && pricing.finalGbp > maxGbp) {
        return false;
      }

      if (ext?.priceRange && ext.priceRange !== 'ALL') {
        const refUsd = car.priceUsdRef || Math.round(car.priceJpy / jpyPerUsd);
        if (!matchesPriceTierUsd(refUsd, ext.priceRange)) return false;
      }
      if (ext?.priceMin || ext?.priceMax) {
        const refUsd = car.priceUsdRef || car.priceJpy / jpyPerUsd;
        const fxRate = effectiveUsdRates[currency] || 1;
        const amountInCurrency =
          currency === 'GBP' && pricing.rateAvailable
            ? pricing.finalGbp
            : Math.round(refUsd * fxRate);
        if (!matchesCustomPriceRange(amountInCurrency, ext.priceMin, ext.priceMax)) return false;
      }
      if (ext?.priceJpyRange && ext.priceJpyRange !== 'ALL') {
        if (!matchesPriceJpyRange(car.priceJpy, ext.priceJpyRange)) return false;
      }
      if (ext?.bodyType && ext.bodyType !== 'ALL') {
        if (!matchesBodyType(car.bodyType, ext.bodyType)) return false;
      }
      if (ext?.fuel && ext.fuel !== 'ALL') {
        if (!matchesFuelType(car.fuelType, ext.fuel)) return false;
      }
      if (ext?.transmission && ext.transmission !== 'ALL') {
        if (!matchesTransmission(car.transmission, ext.transmission)) return false;
      }
      if (ext?.drivetrain && ext.drivetrain !== 'ALL') {
        const driveHay = `${car.trim || ''} ${car.model || ''}`;
        if (!matchesDrivetrain(driveHay, ext.drivetrain)) return false;
      }
      if (ext?.engineCcRange && ext.engineCcRange !== 'ALL') {
        const parsedCc = extractEngineCcFromText(`${car.trim || ''} ${car.model || ''}`);
        if (!matchesEngineCcRange(parsedCc, ext.engineCcRange)) return false;
      }
      if (ext?.color && ext.color !== 'ALL') {
        if (!matchesExteriorColor(car.color, ext.color)) return false;
      }
      if (ext?.steering && ext.steering !== 'ALL') {
        const isRhd = car.isJapan !== false;
        if (ext.steering === 'RHD' && !isRhd) return false;
        if (ext.steering === 'LHD' && isRhd) return false;
      }
      const effectiveGrade =
        ext?.minGrade && ext.minGrade !== 'ALL'
          ? ext.minGrade
          : ext?.highGradeOnly
            ? '4.5'
            : 'ALL';
      if (effectiveGrade !== 'ALL') {
        if (
          !matchesAuctionGrade(undefined, effectiveGrade, {
            mileageKm: car.mileageKm,
            isNewVehicle: car.isNewVehicle,
            hasAccident: car.accidentHistory?.hasAccident === true,
          })
        ) {
          return false;
        }
      }
      if (ext?.uhdPhotosOnly && car.photos.length < 2) return false;
      if (ext?.auctionDay && ext.auctionDay !== 'ALL') {
        if (!matchesAuctionDay(car.lastSeenAt || car.cachedAt, ext.auctionDay)) return false;
      }
      if (ext?.searchQuery?.trim()) {
        const hay = `${car.id} ${car.make} ${car.model} ${car.trim || ''} ${car.year} ${car.location || ''} ${car.sourceLabel} ${car.bodyType || ''} ${car.fuelType || ''} ${car.color || ''}`;
        if (!matchesSearchTokens(hay, ext.searchQuery)) return false;
      }
      return true;
    });
  }, [pricedListings, localFilters, externalFilters, effectiveUsdRates, currency]);

  useEffect(() => {
    onFilteredCountChangeRef.current?.(filteredListings.length);
  }, [filteredListings.length]);

  const sortedListings = useMemo(() => {
    if (sortBy === 'newest') return filteredListings;
    const copy = [...filteredListings];
    if (sortBy === 'price_asc') {
      copy.sort((a, b) => a.pricing.finalJpy - b.pricing.finalJpy);
    } else if (sortBy === 'price_desc') {
      copy.sort((a, b) => b.pricing.finalJpy - a.pricing.finalJpy);
    } else if (sortBy === 'year_desc') {
      copy.sort((a, b) => b.car.year - a.car.year);
    } else if (sortBy === 'mileage_asc') {
      copy.sort((a, b) => (a.car.mileageKm ?? 9999999) - (b.car.mileageKm ?? 9999999));
    }
    return copy;
  }, [filteredListings, sortBy]);

  const totalPages = Math.max(1, Math.ceil(sortedListings.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return sortedListings.slice(start, start + PAGE_SIZE);
  }, [sortedListings, safePage]);

  const updateLocalFilter = (patch: Partial<LocalDealerFilterState>) => {
    setLocalFilters((prev) => {
      const next = { ...prev, ...patch };
      if (patch.regionTab && patch.regionTab !== prev.regionTab) {
        next.source = 'ALL';
      }
      return next;
    });
    setPage(1);
  };

  const resetAllFilters = () => {
    setLocalFilters(INITIAL_LOCAL_FILTERS);
    setPage(1);
    onResetAllFilters?.();
  };

  const activeDealerChips = useMemo(() => {
    const chips: { label: string; clear: () => void }[] = [];
    if (localFilters.regionTab !== 'ALL') {
      chips.push({
        label: localFilters.regionTab === 'JAPAN' ? 'Region: Japan' : 'Region: Global',
        clear: () => updateLocalFilter({ regionTab: 'ALL', source: 'ALL' }),
      });
    }
    if (localFilters.source !== 'ALL') {
      const srcMeta = availableSources.find((s) => s.slug === localFilters.source);
      chips.push({
        label: `Source: ${srcMeta?.name || localFilters.source}`,
        clear: () => updateLocalFilter({ source: 'ALL' }),
      });
    }
    if (localFilters.maxPriceGbp) {
      chips.push({
        label: `Max £${Number(localFilters.maxPriceGbp).toLocaleString()}`,
        clear: () => updateLocalFilter({ maxPriceGbp: '' }),
      });
    }
    const ext = externalFilters;
    if (ext && onExternalFilterChange) {
      if (ext.make !== 'ALL') {
        chips.push({
          label: `Make: ${ext.make}`,
          clear: () => onExternalFilterChange({ make: 'ALL', model: 'ALL' }),
        });
      }
      if (ext.model !== 'ALL') {
        chips.push({
          label: `Model: ${ext.model}`,
          clear: () => onExternalFilterChange({ model: 'ALL' }),
        });
      }
      if (ext.bodyType !== 'ALL') {
        chips.push({
          label: `Type: ${ext.bodyType}`,
          clear: () => onExternalFilterChange({ bodyType: 'ALL' }),
        });
      }
      if (ext.priceRange !== 'ALL') {
        const tier = PRICE_TIERS.find((t) => t.id === ext.priceRange);
        chips.push({
          label: `Price: ${tier?.label || ext.priceRange}`,
          clear: () => onExternalFilterChange({ priceRange: 'ALL' }),
        });
      }
      if (ext.priceMin || ext.priceMax) {
        chips.push({
          label: `Price (${currency}): ${ext.priceMin ? Number(ext.priceMin).toLocaleString() : '0'} – ${ext.priceMax ? Number(ext.priceMax).toLocaleString() : 'Any'}`,
          clear: () => onExternalFilterChange({ priceMin: '', priceMax: '' }),
        });
      }
      if (ext.color && ext.color !== 'ALL') {
        chips.push({
          label: `Color: ${ext.color}`,
          clear: () => onExternalFilterChange({ color: 'ALL' }),
        });
      }
      if (ext.priceJpyRange && ext.priceJpyRange !== 'ALL') {
        chips.push({
          label: `JPY: ${ext.priceJpyRange.replace(/_/g, ' ')}`,
          clear: () => onExternalFilterChange({ priceJpyRange: 'ALL' }),
        });
      }
      if (ext.yearMin || ext.yearMax) {
        chips.push({
          label: `Year: ${ext.yearMin || 'Any'} – ${ext.yearMax || 'Any'}`,
          clear: () => onExternalFilterChange({ yearMin: '', yearMax: '' }),
        });
      }
      if (ext.maxMileageKm) {
        chips.push({
          label: `Max ${Number(ext.maxMileageKm).toLocaleString()} km`,
          clear: () => onExternalFilterChange({ maxMileageKm: '' }),
        });
      }
      if (ext.fuel !== 'ALL') {
        chips.push({
          label: `Fuel: ${ext.fuel}`,
          clear: () => onExternalFilterChange({ fuel: 'ALL' }),
        });
      }
      if (ext.transmission !== 'ALL') {
        chips.push({
          label: `Trans: ${ext.transmission}`,
          clear: () => onExternalFilterChange({ transmission: 'ALL' }),
        });
      }
      if (ext.drivetrain && ext.drivetrain !== 'ALL') {
        chips.push({
          label: `Drive: ${ext.drivetrain}`,
          clear: () => onExternalFilterChange({ drivetrain: 'ALL' }),
        });
      }
      if (ext.engineCcRange && ext.engineCcRange !== 'ALL') {
        chips.push({
          label: `Engine: ${ext.engineCcRange.replace(/_/g, ' ')} cc`,
          clear: () => onExternalFilterChange({ engineCcRange: 'ALL' }),
        });
      }
      const activeGradeChip =
        ext.minGrade && ext.minGrade !== 'ALL'
          ? ext.minGrade
          : ext.highGradeOnly
            ? '4.5'
            : 'ALL';
      if (activeGradeChip !== 'ALL') {
        chips.push({
          label: activeGradeChip === '5' ? 'Grade 5 / S Clean' : `Grade ${activeGradeChip}+ Clean`,
          clear: () => onExternalFilterChange({ highGradeOnly: false, minGrade: 'ALL' }),
        });
      }
      if (ext.uhdPhotosOnly) {
        chips.push({
          label: 'Multi-Photo UHD',
          clear: () => onExternalFilterChange({ uhdPhotosOnly: false }),
        });
      }
      if (ext.steering !== 'ALL') {
        chips.push({
          label: `Steering: ${ext.steering}`,
          clear: () => onExternalFilterChange({ steering: 'ALL' }),
        });
      }
      if (ext.auctionDay && ext.auctionDay !== 'ALL') {
        chips.push({
          label: `Day: ${ext.auctionDay}`,
          clear: () => onExternalFilterChange({ auctionDay: 'ALL' }),
        });
      }
      if (ext.searchQuery.trim()) {
        chips.push({
          label: `"${ext.searchQuery.trim()}"`,
          clear: () => onExternalFilterChange({ searchQuery: '' }),
        });
      }
    }
    return chips;
  }, [localFilters, availableSources, externalFilters, onExternalFilterChange]);

  const openDetail = (car: CarapisPublicListing) => {
    setDetailCar(car);
    setActivePhotoIdx(0);
  };

  const openInquiry = (car: CarapisPublicListing) => {
    setInquiryCar(car);
    setInqError('');
    setInqSuccess(null);
    setInqMessage(
      `Hello Auzio Traders team, please confirm current availability and UK landed pricing for the ${car.year} ${car.make} ${car.model}${car.trim ? ` ${car.trim}` : ''} (${car.sourceLabel}, Ref: ${car.id.slice(0, 8).toUpperCase()}).`
    );
  };

  const handleInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inquiryCar) return;

    const cleanName = inqName.trim();
    const cleanCompany = inqCompany.trim();
    const cleanEmail = inqEmail.trim();
    const cleanWhatsapp = inqWhatsapp.trim();
    const cleanMessage = inqMessage.trim();

    if (!cleanName || !cleanEmail || !cleanEmail.includes('@')) {
      setInqError('Please enter your name and a valid email address.');
      return;
    }

    setInqSubmitting(true);
    setInqError('');

    const pricing = calculateDealerGbpPrice(inquiryCar.priceJpy, effectiveUsdRates, jpyFxRates);
    const carTitle = `${inquiryCar.year} ${inquiryCar.make} ${inquiryCar.model}${inquiryCar.trim ? ` ${inquiryCar.trim}` : ''}`;
    const usdRate = effectiveUsdRates.JPY || 154;
    const estFobUsd = Math.round(inquiryCar.priceJpy / usdRate);
    const estTotalUsd = Math.round(pricing.finalJpy / usdRate);

    const formattedDetails = [
      `[Dealer Stock Inquiry — ${inquiryCar.sourceLabel}]`,
      `Car ID: ${inquiryCar.id}`,
      `Source: ${inquiryCar.source} (${inquiryCar.sourceLabel})`,
      `Vehicle: ${carTitle}`,
      `Company: ${cleanCompany || 'N/A'}`,
      `WhatsApp: ${cleanWhatsapp || 'N/A'}`,
      `Quoted Landed UK Price: ${pricing.rateAvailable ? formatGbpAmount(pricing.finalGbp) : 'TBC'} (Original: ${formatOriginalVehiclePrice(inquiryCar)})`,
      `Buyer Message: ${cleanMessage}`,
    ].join('\n');

    let trackingCode = '';
    try {
      const firestoreRes = await submitBuyerInquiry({
        type: 'inquiry',
        vehicleId: 'GENERAL',
        isVehiclePersisted: false,
        vehicleStockCode: `DS-${inquiryCar.source.slice(0, 3).toUpperCase()}-${inquiryCar.id.slice(0, 6).toUpperCase()}`,
        vehicleTitle: carTitle.slice(0, 120),
        buyerName: cleanName,
        buyerEmail: cleanEmail,
        buyerPhone: cleanWhatsapp || 'Not provided',
        buyerCountry: userProfile?.country || 'United Kingdom',
        destinationPortId: activePort.id,
        destinationPortName: `${activePort.name}, ${activePort.country}`,
        shippingMethod: 'roro',
        includeInsurance: true,
        fobPriceUsd: estFobUsd,
        freightUsd: Math.round(pricing.shippingUkJpy / usdRate),
        inspectionUsd: 0,
        insuranceUsd: 0,
        quotedCifUsd: estTotalUsd,
        currency: 'GBP',
        message: formattedDetails.slice(0, 1000),
      });
      trackingCode = firestoreRes.trackingCode;
    } catch (err) {
      console.error('[CarapisDealerStock] Firestore inquiry save failed:', err);
      setInqError('Could not save your inquiry to the database. Please try again.');
      setInqSubmitting(false);
      return;
    }

    let emailDispatched = false;
    try {
      const emailRes = await dispatchDealerStockInquiryEmail({
        carId: inquiryCar.id,
        source: inquiryCar.sourceLabel,
        make: inquiryCar.make,
        model: inquiryCar.model,
        year: inquiryCar.year,
        priceGbp: pricing.finalGbp,
        priceJpy: inquiryCar.priceJpy,
        name: cleanName,
        company: cleanCompany,
        email: cleanEmail,
        whatsapp: cleanWhatsapp,
        message: cleanMessage,
        trackingCode,
      });
      emailDispatched = emailRes.emailDispatched;
    } catch {
      // Firestore record already succeeded; keep smooth UX
    }

    setInqSuccess({
      trackingCode,
      carTitle,
      emailDispatched,
    });
    onInquirySubmitted?.(trackingCode);
    setInqSubmitting(false);
  };

  const detailPricing = detailCar
    ? calculateDealerGbpPrice(detailCar.priceJpy, effectiveUsdRates, jpyFxRates)
    : null;

  const displayedDealerButtons = showAllDealers
    ? visibleSourcesForRegion
    : visibleSourcesForRegion.slice(0, 8);

  const selectedSourceMeta =
    localFilters.source !== 'ALL'
      ? availableSources.find((s) => s.slug === localFilters.source) || null
      : null;

  return (
    <div className="space-y-4">
      {/* Compact Multi-Dealer Source & UK Budget Bar (Synced with Tokyo Auction Search & Sidebar) */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 shadow-xs space-y-3">
        {/* Region Switcher + Quick UK Price Ceiling + Reset */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex flex-wrap items-center bg-slate-50 border border-slate-200 rounded-xl p-1 text-xs gap-1">
            {(
              [
                { id: 'ALL', label: `All Dealers (${availableSources.length})`, count: listings.length },
                { id: 'JAPAN', label: `Japan Dealers (${japanSources.length})`, count: japanCachedTotal },
                {
                  id: 'INTERNATIONAL',
                  label: `Other Global (${internationalSources.length})`,
                  count: internationalCachedTotal,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => updateLocalFilter({ regionTab: tab.id })}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                  localFilters.regionTab === tab.id
                    ? 'bg-[#0F172A] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#0F172A] hover:bg-white'
                }`}
              >
                {tab.id === 'INTERNATIONAL' && <Globe2 className="w-3.5 h-3.5" />}
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5">
              <label
                htmlFor="dealer-max-gbp"
                className="text-[11px] font-bold text-[#354c6b] whitespace-nowrap"
              >
                Max UK £:
              </label>
              <input
                id="dealer-max-gbp"
                type="number"
                min={0}
                step="any"
                placeholder="e.g. 15000"
                value={localFilters.maxPriceGbp}
                onChange={(e) => updateLocalFilter({ maxPriceGbp: e.target.value })}
                className="w-28 px-2.5 py-1.5 text-xs bg-[#F7F8FA] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#C8102E] focus:bg-white"
              />
            </div>

            {activeDealerChips.length > 0 && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-[#0c3c78] bg-[#edf4ff] hover:bg-[#dceafb] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset All</span>
              </button>
            )}
          </div>
        </div>

        {/* Dealer Marketplace Selector Row */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[#ebf1fa]">
          <button
            type="button"
            onClick={() => updateLocalFilter({ source: 'ALL' })}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
              localFilters.source === 'ALL'
                ? 'bg-[#0B1B33] text-white border-[#0B1B33] shadow-2xs'
                : 'bg-[#F7F8FA] text-[#111827] border-[#E5E7EB] hover:border-[#0B1B33]'
            }`}
          >
            All Sources{' '}
            <span className={`tabular-nums text-[11px] ${localFilters.source === 'ALL' ? 'text-red-300' : 'text-slate-500'}`}>
              (
              {(localFilters.regionTab === 'JAPAN'
                ? japanCachedTotal
                : localFilters.regionTab === 'INTERNATIONAL'
                  ? internationalCachedTotal
                  : listings.length
              ).toLocaleString()}
              )
            </span>
          </button>

          {displayedDealerButtons.map((src) => (
            <button
              key={src.slug}
              type="button"
              onClick={() => updateLocalFilter({ source: src.slug })}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                localFilters.source === src.slug
                  ? 'bg-[#0B1B33] text-white border-[#0B1B33] shadow-2xs'
                  : src.cachedCount > 0
                    ? 'bg-[#F7F8FA] text-[#111827] border-[#E5E7EB] hover:border-[#0B1B33]'
                    : 'bg-white text-[#6B7280] border-[#E5E7EB] hover:border-[#0B1B33]'
              }`}
            >
              {src.name}
              {!src.isJapan && (
                <span className="text-[10px] font-normal opacity-75 ml-1">· {src.country}</span>
              )}{' '}
              <span className={`tabular-nums text-[11px] ${localFilters.source === src.slug ? 'text-red-300' : 'opacity-75'}`}>
                ({src.cachedCount.toLocaleString()})
              </span>
            </button>
          ))}

          {visibleSourcesForRegion.length > 8 && (
            <button
              type="button"
              onClick={() => setShowAllDealers((v) => !v)}
              className="px-3 py-1.5 rounded-xl text-xs font-bold text-[#0c3c78] bg-[#e8f1fd] border border-[#c7dcf7] hover:bg-[#dceafb] transition-colors cursor-pointer"
            >
              {showAllDealers
                ? 'Show Fewer Sources'
                : `+${visibleSourcesForRegion.length - 8} More Sources`}
            </button>
          )}
        </div>

        {/* Active Filter Chips (Clear any filter in 1 click) */}
        {activeDealerChips.length > 0 && (
          <div className="pt-2.5 border-t border-[#ebf1fa] flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-bold text-[#4a6280] mr-1">Active Filters:</span>
            {activeDealerChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={chip.clear}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#e8f1fd] text-[#0c3c78] border border-[#bfd7f8] rounded-lg text-[11px] font-bold hover:bg-[#d7e7fb] transition-colors cursor-pointer"
              >
                <span>{chip.label}</span>
                <X className="w-3 h-3" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Results Toolbar: Vehicle Count + Sort By + Grid/List Toggle */}
      {!loading && !error && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-0.5">
          <div className="text-base sm:text-lg font-extrabold text-[#0c0f16] tracking-tight tabular-nums">
            {sortedListings.length.toLocaleString()}{' '}
            <span className="font-bold text-[#1e3554]">
              {sortedListings.length === 1 ? 'Vehicle Found' : 'Vehicles Found'}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-500">Sort By:</span>
              <select
                aria-label="Sort dealer stock vehicles"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as typeof sortBy);
                  setPage(1);
                }}
                className="px-3 py-2 text-xs font-semibold bg-white border border-[#E5E7EB] rounded-xl text-[#111827] focus:outline-none focus:border-[#C8102E] cursor-pointer shadow-2xs"
              >
                <option value="newest">Newest Listed</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="year_desc">Year: Newest First</option>
                <option value="mileage_asc">Mileage: Lowest First</option>
              </select>
            </div>

            <div className="inline-flex items-center bg-white border border-[#E5E7EB] rounded-xl p-0.5 shadow-2xs">
              <button
                type="button"
                aria-label="Grid view"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-[#0B1B33] text-white'
                    : 'text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="List view"
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-[#0B1B33] text-white'
                    : 'text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Loading State */}
      {loading && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div
              key={idx}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs animate-pulse"
            >
              <div className="aspect-[4/3] bg-slate-100" />
              <div className="p-4 space-y-3">
                <div className="h-3 bg-slate-100 rounded w-1/3" />
                <div className="h-4 bg-slate-100 rounded w-3/4" />
                <div className="h-14 bg-slate-50 rounded-xl" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5 text-xs text-red-950">
          <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">{error}</p>
            <p className="text-red-900/80 mt-0.5">
              Dealer Stock is served from our daily server cache. Please retry shortly or contact
              our Yokohama export desk.
            </p>
          </div>
        </div>
      )}

      {/* Empty Cache / Source Awaiting Next Daily Sync / No Filter Match */}
      {!loading && !error && sortedListings.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3 shadow-xs">
          <Car className="w-10 h-10 text-slate-300 mx-auto" />
          <div className="text-base font-bold text-[#0F172A]">
            {selectedSourceMeta && selectedSourceMeta.cachedCount === 0
              ? `${selectedSourceMeta.name} (${selectedSourceMeta.country}) is queued for the next daily round-robin sync`
              : listings.length === 0
                ? 'No cached dealer vehicles available yet'
                : 'No dealer vehicles match your current filters'}
          </div>
          <p className="text-xs sm:text-sm text-slate-600 max-w-lg mx-auto">
            {selectedSourceMeta && selectedSourceMeta.cachedCount === 0
              ? data?.rateLimitResetAt
                ? `Our free Carapis plan (100 requests/day) is currently waiting for its daily quota reset at ${new Date(data.rateLimitResetAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. As soon as it resets, round-robin sync will populate ${selectedSourceMeta.name} automatically.`
                : `${selectedSourceMeta.name} is registered in the round-robin sync queue and will populate on the next daily server cache run.`
              : listings.length === 0
                ? data?.syncStatus?.message ||
                  'Add CARAPIS_API_KEY in server environment secrets so the daily cache job can populate dealer listings.'
                : 'Try broadening your dealer source, make, year range, mileage, or GBP price filter to view more cached vehicles.'}
          </p>
          {listings.length > 0 && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>View All {listings.length.toLocaleString()} Cached Vehicles</span>
            </button>
          )}
        </div>
      )}

      {/* Vehicle Grid / List */}
      {!loading && !error && pageItems.length > 0 && (
        <>
          <div
            className={
              viewMode === 'grid'
                ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4'
                : 'space-y-4'
            }
          >
            {pageItems.map(({ car, pricing }) => {
              const coverPhoto = car.photos[0] || '';
              const isSaved = savedIds.includes(car.id);
              return (
                <article
                  key={car.id}
                  className={`bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden flex hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md transition-all duration-200 ${
                    viewMode === 'list' ? 'flex-col sm:flex-row' : 'flex-col'
                  }`}
                >
                  {/* First Photo */}
                  <div
                    className={`relative bg-slate-100 overflow-hidden shrink-0 ${
                      viewMode === 'list' ? 'sm:w-72 aspect-[4/3]' : 'aspect-[4/3]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => openDetail(car)}
                      className="w-full h-full block cursor-pointer"
                    >
                      {coverPhoto ? (
                        <img
                          src={coverPhoto}
                          alt={`${car.year} ${car.make} ${car.model}`}
                          loading="lazy"
                          className="w-full h-full object-cover hover:scale-[1.03] transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-400 gap-1.5">
                          <ImageOff className="w-7 h-7" />
                          <span className="text-[11px] font-medium">Photos on request</span>
                        </div>
                      )}
                    </button>

                    {/* Source + Country Label */}
                    <div className="absolute top-2.5 left-2.5 px-2.5 py-1 bg-[#0F172A]/90 text-white text-[11px] font-semibold rounded-lg backdrop-blur-xs shadow-xs">
                      {car.sourceLabel}
                      {car.country && car.country !== 'Japan' ? ` · ${car.country}` : ''}
                    </div>

                    {/* Save / Favorite Toggle */}
                    <button
                      type="button"
                      aria-label={isSaved ? 'Remove from saved vehicles' : 'Save vehicle'}
                      onClick={() => toggleSaved(car.id)}
                      className={`absolute top-2.5 right-2.5 w-8 h-8 rounded-full flex items-center justify-center border shadow-xs transition-colors cursor-pointer ${
                        isSaved
                          ? 'bg-[#DC2626] border-[#DC2626] text-white'
                          : 'bg-white/95 border-slate-200 text-[#0F172A] hover:bg-white'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${isSaved ? 'fill-white' : ''}`} />
                    </button>

                    {car.photos.length > 1 && (
                      <div className="absolute bottom-2.5 right-2.5 px-2 py-0.5 bg-[#0F172A]/80 text-white tabular-nums text-[10px] font-semibold rounded-md">
                        {car.photos.length} photos
                      </div>
                    )}
                  </div>

                  {/* Card Body */}
                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div className="space-y-2.5">
                      <div>
                        <button
                          type="button"
                          onClick={() => openDetail(car)}
                          className="text-left text-[15px] font-semibold text-[#0F172A] hover:text-[#DC2626] leading-snug transition-colors cursor-pointer line-clamp-2"
                        >
                          {car.make} {car.model}
                          {car.trim ? ` ${car.trim}` : ''}
                        </button>
                        <div className="flex items-center gap-1.5 text-[11.5px] text-slate-500 mt-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{car.location}</span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-2 text-[11px] text-slate-600 font-medium border-t border-slate-100">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          <span className="tabular-nums">{car.year}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Gauge className="w-3.5 h-3.5 text-slate-400" />
                          <span className="tabular-nums">
                            {car.mileageKm !== null
                              ? `${car.mileageKm.toLocaleString()} km`
                              : 'TBC'}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Fuel className="w-3.5 h-3.5 text-slate-400" />
                          <span>{car.fuelType}</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Settings2 className="w-3.5 h-3.5 text-slate-400" />
                          <span>{car.transmission}</span>
                        </span>
                      </div>
                    </div>

                    {/* One Final Price Block (Gated by Dealer Login) */}
                    <div className="space-y-2.5">
                      {canViewDealerPrices ? (
                        <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                              Estimated UK Landed Price
                            </span>
                            <button
                              type="button"
                              onClick={() => openDetail(car)}
                              title="Includes vehicle price, Auzio export fee, UK ocean freight & FX"
                              className="text-slate-400 hover:text-[#DC2626] transition-colors cursor-pointer"
                            >
                              <Info className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="text-[22px] leading-tight font-bold tabular-nums text-[#0F172A] mt-0.5">
                            {pricing.rateAvailable
                              ? formatGbpAmount(pricing.finalGbp)
                              : 'FX Loading...'}
                          </div>
                          <div className="text-[11px] tabular-nums text-slate-500 mt-0.5">
                            Original dealer price: {formatOriginalVehiclePrice(car)}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-1">
                            Price and availability to be confirmed.
                          </div>
                        </div>
                      ) : (
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-center space-y-2">
                          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
                            <Lock className="w-3.5 h-3.5 text-[#DC2626]" />
                            <span>Dealer Price Hidden</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenLogin('login')}
                            className="w-full py-2 px-3 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                          >
                            Log in to see price
                          </button>
                          <div className="text-[10px] text-slate-500">
                            Price and availability to be confirmed.
                          </div>
                        </div>
                      )}

                      {/* Actions */}
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => openDetail(car)}
                          className="py-2.5 px-3 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                        >
                          View Details
                        </button>
                        <button
                          type="button"
                          onClick={() => openInquiry(car)}
                          className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg shadow-xs transition-colors cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Send Enquiry</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs shadow-xs">
              <span className="tabular-nums text-slate-600">
                Page <strong className="text-[#0F172A]">{safePage}</strong> of{' '}
                <strong className="text-[#0F172A]">{totalPages}</strong> (
                {sortedListings.length.toLocaleString()} vehicles)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-3.5 py-1.5 font-semibold text-white bg-[#0B1B33] hover:bg-[#13284A] disabled:opacity-40 rounded-xl cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* ===================================================================
          CAR DETAIL MODAL (All Photos, Specs, Inspection/Accident/Price History)
          Strictly omits original source URL & original dealer contacts
      =================================================================== */}
      {detailCar && detailPricing && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDetailCar(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="auzio-modal-in relative bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="sticky top-0 z-10 bg-[#0B1B33] text-white px-5 py-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-red-300">
                  {detailCar.sourceLabel} ({detailCar.country || 'Japan'}) · Cars We Can Source From
                  Japan
                </div>
                <h4 className="text-lg font-extrabold truncate">
                  {detailCar.year} {detailCar.make} {detailCar.model}
                  {detailCar.trim ? ` ${detailCar.trim}` : ''}
                </h4>
              </div>
              <button
                type="button"
                aria-label="Close vehicle detail"
                onClick={() => setDetailCar(null)}
                className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-6">
              {/* Photo Gallery */}
              <div className="space-y-3">
                <div className="relative aspect-[16/10] bg-slate-100 rounded-xl overflow-hidden border border-slate-200">
                  {detailCar.photos.length > 0 ? (
                    <>
                      <img
                        src={detailCar.photos[activePhotoIdx] || detailCar.photos[0]}
                        alt={`${detailCar.year} ${detailCar.make} ${detailCar.model}`}
                        className="w-full h-full object-contain bg-slate-950"
                      />
                      {detailCar.photos.length > 1 && (
                        <>
                          <button
                            type="button"
                            aria-label="Previous photo"
                            onClick={() =>
                              setActivePhotoIdx((idx) =>
                                idx === 0 ? detailCar.photos.length - 1 : idx - 1
                              )
                            }
                            className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-slate-950/80 text-white hover:bg-slate-900 cursor-pointer"
                          >
                            <ChevronLeft className="w-5 h-5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Next photo"
                            onClick={() =>
                              setActivePhotoIdx((idx) => (idx + 1) % detailCar.photos.length)
                            }
                            className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-slate-950/80 text-white hover:bg-slate-900 cursor-pointer"
                          >
                            <ChevronRight className="w-5 h-5" />
                          </button>
                          <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded bg-slate-950/80 text-white tabular-nums text-xs">
                            {activePhotoIdx + 1} / {detailCar.photos.length}
                          </div>
                        </>
                      )}
                    </>
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 gap-2">
                      <ImageOff className="w-10 h-10" />
                      <span className="text-xs font-medium">
                        Additional dealer photos available upon inquiry
                      </span>
                    </div>
                  )}
                </div>

                {detailCar.photos.length > 1 && (
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {detailCar.photos.map((photo, idx) => (
                      <button
                        key={photo}
                        type="button"
                        onClick={() => setActivePhotoIdx(idx)}
                        className={`shrink-0 w-20 h-14 rounded-lg overflow-hidden border-2 cursor-pointer ${
                          idx === activePhotoIdx
                            ? 'border-[#c8102e]'
                            : 'border-slate-200 opacity-75 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={photo}
                          alt={`Thumbnail ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Price + Primary Inquiry CTA */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center bg-slate-50 border border-slate-200 rounded-xl p-4">
                <div className="md:col-span-7">
                  {canViewDealerPrices ? (
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Estimated All-In UK Landed Price
                      </div>
                      <div className="text-3xl font-extrabold tabular-nums text-slate-950 mt-0.5">
                        {detailPricing.rateAvailable
                          ? formatGbpAmount(detailPricing.finalGbp)
                          : 'FX Loading...'}
                      </div>
                      <div className="text-xs tabular-nums text-slate-600 mt-0.5">
                        Original dealer vehicle price: {formatOriginalVehiclePrice(detailCar)}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        Price and availability to be confirmed.
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900">
                        <Lock className="w-4 h-4 text-[#c8102e]" />
                        <span>Dealer Login Required to View Full Pricing</span>
                      </div>
                      <p className="text-xs text-slate-600">
                        Sign in to your verified dealer account to unlock landed GBP quotes and live
                        Japanese auction lots.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setDetailCar(null);
                          onOpenLogin('login');
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-red-400 text-xs font-bold cursor-pointer"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>Log in to see price</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="md:col-span-5 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailCar;
                      setDetailCar(null);
                      openInquiry(target);
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#c8102e] hover:bg-[#a30d25] text-white text-sm font-bold transition-colors cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>Send Inquiry About This Car</span>
                  </button>
                  <p className="text-[11px] text-slate-500 text-center">
                    Auzio Traders handles inspection, purchase, deregistration &amp; UK export.
                  </p>
                </div>
              </div>

              {/* Specifications Grid */}
              <div>
                <h5 className="text-sm font-bold text-slate-950 mb-3">Vehicle Specifications</h5>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  {[
                    ['Make', detailCar.make],
                    ['Model', detailCar.model],
                    ['Trim / Grade', detailCar.trim || 'Standard'],
                    ['Year', String(detailCar.year)],
                    [
                      'Mileage',
                      detailCar.mileageKm !== null
                        ? `${detailCar.mileageKm.toLocaleString()} km`
                        : 'To be confirmed',
                    ],
                    ['Fuel Type', detailCar.fuelType],
                    ['Transmission', detailCar.transmission],
                    ['Body Type', detailCar.bodyType],
                    ['Exterior Color', detailCar.color],
                    ['Location', detailCar.location],
                    [
                      'Marketplace Source',
                      `${detailCar.sourceLabel}${detailCar.country ? ` (${detailCar.country})` : ''}`,
                    ],
                    ['Reference ID', detailCar.id.slice(0, 12).toUpperCase()],
                  ].map(([label, val]) => (
                    <div
                      key={label}
                      className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2"
                    >
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        {label}
                      </div>
                      <div className="font-bold text-slate-900 mt-0.5 truncate">{val}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Optional Inspection Sheet, Accident History & Price History */}
              {(detailCar.inspectionSheet ||
                detailCar.accidentHistory ||
                detailCar.priceHistory) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {detailCar.inspectionSheet && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-950">
                        <FileCheck2 className="w-4 h-4 text-emerald-700" />
                        <span>Inspection Information</span>
                      </div>
                      {detailCar.inspectionSheet.summary && (
                        <p className="text-xs text-slate-700">{detailCar.inspectionSheet.summary}</p>
                      )}
                      {detailCar.inspectionSheet.verified !== null &&
                        detailCar.inspectionSheet.verified !== undefined && (
                          <div className="text-xs text-emerald-800 font-semibold">
                            Marketplace Verified: {detailCar.inspectionSheet.verified ? 'Yes' : 'No'}
                          </div>
                        )}
                      {detailCar.inspectionSheet.rawDetails && (
                        <dl className="grid grid-cols-2 gap-1.5 text-[11px] pt-1 border-t border-slate-200">
                          {Object.entries(detailCar.inspectionSheet.rawDetails).map(([k, v]) => (
                            <div key={k}>
                              <dt className="text-slate-500 capitalize">{k.replace(/_/g, ' ')}</dt>
                              <dd className="font-semibold text-slate-900">{String(v)}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </div>
                  )}

                  {detailCar.accidentHistory && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-950">
                        <ShieldCheck
                          className={`w-4 h-4 ${
                            detailCar.accidentHistory.hasAccident === true
                              ? 'text-[#c8102e]'
                              : 'text-emerald-700'
                          }`}
                        />
                        <span>Accident &amp; Repair History</span>
                      </div>
                      <p className="text-xs font-semibold text-slate-800">
                        {detailCar.accidentHistory.summary ||
                          (detailCar.accidentHistory.hasAccident === false
                            ? 'No accident history reported'
                            : detailCar.accidentHistory.hasAccident === true
                              ? 'Repair history noted'
                              : 'Not specified')}
                      </p>
                      {detailCar.accidentHistory.details && (
                        <p className="text-xs text-slate-600">{detailCar.accidentHistory.details}</p>
                      )}
                    </div>
                  )}

                  {detailCar.priceHistory && detailCar.priceHistory.length > 0 && (
                    <div className="md:col-span-2 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-950">
                        <TrendingDown className="w-4 h-4 text-[#c8102e]" />
                        <span>Recorded Price History</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        {detailCar.priceHistory.map((entry, idx) => (
                          <div
                            key={`${entry.date}-${idx}`}
                            className="bg-white border border-slate-200 rounded-lg px-2.5 py-2"
                          >
                            <div className="text-[10px] text-slate-500">{entry.date}</div>
                            <div className="tabular-nums font-bold text-slate-950">
                              {formatJpyAmount(entry.priceJpy)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================
          SEND INQUIRY MODAL (Name, Company, Email, WhatsApp, Message)
          Saves to Firestore inquiries + dispatches server email notification
      =================================================================== */}
      {inquiryCar && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!inqSubmitting) setInquiryCar(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="auzio-modal-in relative bg-white rounded-2xl border border-slate-200 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-slate-950 text-white px-5 py-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-red-400">
                  Sourcing Inquiry · {inquiryCar.sourceLabel}
                </div>
                <h4 className="text-base font-extrabold truncate">
                  {inquiryCar.year} {inquiryCar.make} {inquiryCar.model}
                </h4>
              </div>
              <button
                type="button"
                aria-label="Close inquiry modal"
                onClick={() => setInquiryCar(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {inqSuccess ? (
              <div className="p-6 text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h5 className="text-lg font-extrabold text-slate-950">Inquiry Sent Successfully</h5>
                  <p className="text-xs text-slate-600">
                    Your inquiry for <strong>{inqSuccess.carTitle}</strong> has been saved to our
                    Yokohama sourcing desk.
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 tabular-nums text-xs">
                  Tracking Reference:{' '}
                  <strong className="text-slate-950">{inqSuccess.trackingCode}</strong>
                </div>
                <button
                  type="button"
                  onClick={() => setInquiryCar(null)}
                  className="px-5 py-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  Back to Dealer Stock
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleInquirySubmit(e)} className="p-5 space-y-3.5">
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-950">
                      {inquiryCar.year} {inquiryCar.make} {inquiryCar.model}
                      {inquiryCar.trim ? ` ${inquiryCar.trim}` : ''}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Source: {inquiryCar.sourceLabel} · ID: {inquiryCar.id.slice(0, 8).toUpperCase()}
                    </div>
                  </div>
                  {canViewDealerPrices && (
                    <div className="text-right shrink-0">
                      <div className="tabular-nums font-extrabold text-slate-950">
                        {formatGbpAmount(
                          calculateDealerGbpPrice(inquiryCar.priceJpy, effectiveUsdRates, jpyFxRates)
                            .finalGbp
                        )}
                      </div>
                      <div className="tabular-nums text-[10px] text-slate-500">
                        {formatOriginalVehiclePrice(inquiryCar)}
                      </div>
                    </div>
                  )}
                </div>

                {inqError && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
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
                      placeholder="Your name"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#c8102e]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Company / Dealership
                    </label>
                    <input
                      type="text"
                      value={inqCompany}
                      onChange={(e) => setInqCompany(e.target.value)}
                      placeholder="Company name"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#c8102e]"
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
                      placeholder="dealer@company.co.uk"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#c8102e]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      WhatsApp Number
                    </label>
                    <input
                      type="tel"
                      value={inqWhatsapp}
                      onChange={(e) => setInqWhatsapp(e.target.value)}
                      placeholder="+44 7700 900000"
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#c8102e]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Message
                  </label>
                  <textarea
                    rows={3}
                    value={inqMessage}
                    onChange={(e) => setInqMessage(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-[#c8102e]"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setInquiryCar(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={inqSubmitting}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-[#c8102e] hover:bg-[#a30d25] disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{inqSubmitting ? 'Sending...' : 'Send Inquiry'}</span>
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
