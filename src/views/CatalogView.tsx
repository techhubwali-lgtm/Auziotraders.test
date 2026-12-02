import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Award,
  Building2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  Filter,
  Gavel,
  GitCompare,
  Globe2,
  Heart,
  Info,
  Lock,
  LogIn,
  MapPin,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Ship,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CarapisDealerStock,
  type DealerStockCatalogSummary,
} from '../components/CarapisDealerStock';
import { CatalogSidebar } from '../components/CatalogSidebar';
import { JpDirectDealersStock } from '../components/JpDirectDealersStock';
import {
  PRICE_TIERS,
  type CatalogFilterState,
} from '../components/SearchFilterBanner';
import { VehicleImage } from '../components/VehicleImage';
import { calculateCif, formatJpyConverted, formatMoney, getPortById } from '../data/ports';
import { HERO_EXPORT_IMAGE } from '../data/seedData';
import { EN_COPY } from '../i18n/en';
import { fetchAuctionMeta, searchLiveAuctions } from '../services/auctionFeedService';
import { fetchCachedDealerStock } from '../services/carapisClient';
import { fetchJpDirectCachedListings } from '../services/jpDirectDealersClient';
import {
  matchesAuctionDay,
  matchesBodyType,
  matchesDrivetrain,
  matchesFuelType,
  matchesPriceJpyRange,
  matchesPriceTierUsd,
  matchesSearchTokens,
  matchesTransmission,
  normalizeBodyTypeLabel,
} from '../utils/catalogFilterUtils';
import { calculateUkLandedEstimate } from '../utils/formatters';
import type {
  AuctionFeedTable,
  CatalogSourceMode,
  CifBreakdown,
  CompanySettings,
  CurrencyCode,
  LiveAuctionFeedMode,
  LiveAuctionMetaResponse,
  UserProfile,
  Vehicle,
} from '../types/portal';

interface CatalogViewProps {
  vehicles: Vehicle[];
  currency: CurrencyCode;
  selectedPortId: string;
  settings: CompanySettings;
  liveFxRates?: Record<string, number>;
  jpyFxRates?: Record<string, number>;
  isAuthenticated?: boolean;
  userProfile?: UserProfile | null;
  externalSourceMode?: CatalogSourceMode;
  externalFilters?: Partial<CatalogFilterState> | null;
  externalSearchNonce?: number;
  embedded?: boolean;
  compareIds: string[];
  savedVehicleIds?: string[];
  canImportToFirestore: boolean;
  onOpenLogin?: (mode?: 'login' | 'signup') => void;
  onSourceModeChange?: (mode: CatalogSourceMode) => void;
  onDealerInquirySubmitted?: (code: string) => void;
  onRegisterLiveVehicles: (items: Vehicle[]) => void;
  onImportLiveLot: (vehicle: Vehicle) => void;
  onToggleCompare: (vehicleId: string) => void;
  onToggleSavedVehicle?: (vehicleId: string) => void;
  onSelectVehicle: (vehicle: Vehicle) => void;
  onOpenProforma: (params: { vehicle: Vehicle; cif: CifBreakdown }) => void;
  onStartBidRequest: (vehicle: Vehicle) => void;
  onRequestShippingQuote?: (vehicle: Vehicle) => void;
  onOpenSourcingWizard: () => void;
  onOpenWorkflowStatus: () => void;
  onNavigateShipping: () => void;
}

type SortKey = 'featured' | 'fob_asc' | 'fob_desc' | 'year_desc' | 'mileage_asc';

const INITIAL_FILTERS: CatalogFilterState = {
  searchQuery: '',
  make: 'ALL',
  model: 'ALL',
  priceRange: 'ALL',
  bodyType: 'ALL',
  steering: 'ALL',
  yearMin: '',
  yearMax: '',
  listingType: 'ALL',
  originPort: 'ALL',
  fuel: 'ALL',
  transmission: 'ALL',
  todaysOfferOnly: false,
  physicalStockOnly: false,
  highGradeOnly: false,
  maxMileageKm: '',
  drivetrain: 'ALL',
  engineCcRange: 'ALL',
  priceJpyRange: 'ALL',
  auctionDay: 'ALL',
  uhdPhotosOnly: false,
};

const JAPAN_ORIGIN_PORTS = ['Yokohama', 'Nagoya', 'Kobe', 'Osaka', 'Hakata'];

export function CatalogView({
  vehicles,
  currency,
  selectedPortId,
  settings,
  liveFxRates,
  jpyFxRates,
  isAuthenticated = false,
  userProfile = null,
  externalSourceMode,
  externalFilters,
  externalSearchNonce,
  embedded = false,
  compareIds,
  savedVehicleIds = [],
  canImportToFirestore,
  onOpenLogin,
  onSourceModeChange,
  onDealerInquirySubmitted,
  onRegisterLiveVehicles,
  onImportLiveLot,
  onToggleCompare,
  onToggleSavedVehicle,
  onSelectVehicle,
  onOpenProforma,
  onStartBidRequest,
  onRequestShippingQuote,
  onOpenSourcingWizard,
  onOpenWorkflowStatus,
  onNavigateShipping,
}: CatalogViewProps) {
  const [sourceMode, setSourceModeState] = useState<CatalogSourceMode>(
    externalSourceMode || 'curated'
  );
  const [jpDirectAvailableCount, setJpDirectAvailableCount] = useState<number>(0);
  const [carapisAvailableCount, setCarapisAvailableCount] = useState<number>(0);
  const [dealerStockSummary, setDealerStockSummary] = useState<DealerStockCatalogSummary | null>(
    null
  );
  const [resetNonce, setResetNonce] = useState(0);
  const [filters, setFilters] = useState<CatalogFilterState>({
    ...INITIAL_FILTERS,
    ...(externalFilters || {}),
  });
  const [sortBy, setSortBy] = useState<SortKey>('featured');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const setSourceMode = useCallback(
    (next: CatalogSourceMode) => {
      setSourceModeState(next);
      onSourceModeChange?.(next);
    },
    [onSourceModeChange]
  );

  useEffect(() => {
    if (externalSourceMode) {
      setSourceModeState(externalSourceMode);
    }
  }, [externalSourceMode]);

  useEffect(() => {
    if (externalFilters) {
      setFilters({ ...INITIAL_FILTERS, ...externalFilters });
      setLivePage(1);
    }
  }, [externalFilters, externalSearchNonce]);

  // Live AJES / auc.auziotraders.com state
  const [liveMeta, setLiveMeta] = useState<LiveAuctionMetaResponse | null>(null);
  const [liveTable, setLiveTable] = useState<AuctionFeedTable>('main');
  const [liveAuctionHouse, setLiveAuctionHouse] = useState<string>('ALL');
  const [liveItems, setLiveItems] = useState<Vehicle[]>([]);
  const [liveTotalMatches, setLiveTotalMatches] = useState(0);
  const [liveRawUpstreamMatches, setLiveRawUpstreamMatches] = useState(0);
  const [liveGuestLockedRows, setLiveGuestLockedRows] = useState(0);
  const [livePage, setLivePage] = useState(1);
  const [liveTotalPages, setLiveTotalPages] = useState(1);
  const [pageJumpInput, setPageJumpInput] = useState('');
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState('');
  const [liveSyncedAt, setLiveSyncedAt] = useState('');
  const [liveCached, setLiveCached] = useState(false);
  const [liveFeedMode, setLiveFeedMode] = useState<LiveAuctionFeedMode>('live_proxy');
  const [liveRefreshTick, setLiveRefreshTick] = useState(0);

  const activePort = useMemo(() => getPortById(selectedPortId), [selectedPortId]);
  const fmt = (usd: number) => formatMoney(usd, currency, liveFxRates || settings.exchangeRates);

  // Fetch live make/model metadata + Goo-net/CarSensor & JP Direct Dealers cached counts once on mount
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void fetchAuctionMeta().then((meta) => {
      if (active) setLiveMeta(meta);
    });
    void fetchCachedDealerStock(controller.signal)
      .then((res) => {
        if (!active || controller.signal.aborted) return;
        setCarapisAvailableCount(res.listings?.length || 0);
      })
      .catch(() => {
        // Non-blocking: Goo-net & CarSensor tab handles its own retry/error display
      });
    void fetchJpDirectCachedListings(controller.signal)
      .then((res) => {
        if (!active || controller.signal.aborted) return;
        setJpDirectAvailableCount(res.totalAvailableCount || res.totalCached);
      })
      .catch(() => {
        // Non-blocking: JP Direct Dealers tab handles its own retry/error display
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  // Fetch live auction lots ONLY when in live_auctions mode AND logged in as dealer/staff
  useEffect(() => {
    if (sourceMode !== 'live_auctions' || !isAuthenticated) return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLiveLoading(true);
      setLiveError('');

      // Detect if searchQuery looks like a pure numeric Lot # vs Chassis code
      const qRaw = filters.searchQuery.trim();
      const lotParam = /^\d{1,6}$/.test(qRaw) ? qRaw : undefined;
      const chassisParam =
        !lotParam && /^[A-Za-z0-9-]{3,16}$/.test(qRaw) && /\d/.test(qRaw) ? qRaw : undefined;

      void searchLiveAuctions(
        {
          table: liveTable,
          make: filters.make !== 'ALL' ? filters.make : undefined,
          model: filters.model !== 'ALL' ? filters.model : undefined,
          auction: liveAuctionHouse !== 'ALL' ? liveAuctionHouse : undefined,
          yearMin: filters.yearMin || undefined,
          yearMax: filters.yearMax || undefined,
          grade: filters.highGradeOnly ? '4.5' : undefined,
          steering: filters.steering !== 'ALL' ? filters.steering : undefined,
          lot: lotParam,
          chassis: chassisParam,
          page: livePage,
          jpyRate: settings.exchangeRates.JPY || 154,
        },
        controller.signal
      )
        .then((res) => {
          if (controller.signal.aborted) return;
          setLiveFeedMode(res.mode);
          if (!res.ok) {
            setLiveError(res.message || 'Unable to fetch live lots from auction feed.');
            setLiveItems([]);
            setLiveTotalMatches(0);
            setLiveRawUpstreamMatches(0);
            setLiveGuestLockedRows(0);
            setLiveTotalPages(1);
          } else {
            setLiveItems(res.items);
            setLiveTotalMatches(res.totalMatches);
            setLiveRawUpstreamMatches(res.rawUpstreamMatches ?? res.totalMatches);
            setLiveGuestLockedRows(res.guestLockedRows ?? 0);
            setLiveTotalPages(res.totalPages);
            setLiveSyncedAt(res.syncedAt);
            setLiveCached(res.cached);
            onRegisterLiveVehicles(res.items);
            if (res.items.length === 0 && res.message) {
              setLiveError(res.message);
            }
          }
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          setLiveError('Unable to reach live auction proxy.');
        })
        .finally(() => {
          if (!controller.signal.aborted) setLiveLoading(false);
        });
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    sourceMode,
    isAuthenticated,
    liveTable,
    liveAuctionHouse,
    filters.make,
    filters.model,
    filters.yearMin,
    filters.yearMax,
    filters.highGradeOnly,
    filters.steering,
    filters.searchQuery,
    livePage,
    liveRefreshTick,
    settings.exchangeRates.JPY,
    onRegisterLiveVehicles,
  ]);

  const updateFilters = useCallback((patch: Partial<CatalogFilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    setLivePage(1);
  }, []);

  const resetFilters = useCallback(() => {
    setFilters(INITIAL_FILTERS);
    setLiveAuctionHouse('ALL');
    setSortBy('featured');
    setLivePage(1);
    setResetNonce((n) => n + 1);
  }, []);

  const handleSelectCuratedCategory = useCallback(
    (patch: Partial<CatalogFilterState>) => {
      setSourceMode('curated');
      updateFilters(patch);
    },
    [setSourceMode, updateFilters]
  );

  const handleSelectLiveAuctionsFromSidebar = useCallback(() => {
    setSourceMode('live_auctions');
    setLivePage(1);
  }, [setSourceMode]);

  // Publicly browseable curated Firestore vehicles exclude archived units
  const visibleCuratedVehicles = useMemo(
    () => vehicles.filter((v) => v.status !== 'archived'),
    [vehicles]
  );

  // Active source dataset for counts & filtering
  const activeBaseVehicles =
    sourceMode === 'live_auctions' ? liveItems : visibleCuratedVehicles;

  const isLiveAjes =
    liveFeedMode === 'ajes_api' ||
    liveFeedMode === 'auc_vip' ||
    liveMeta?.mode === 'ajes_api' ||
    liveMeta?.mode === 'auc_vip';
  const countsVerified = sourceMode !== 'live_auctions' || isLiveAjes;

  // Exact counts per make for sidebar and Tokyo Auction Search Dashboard
  const makeCounts = useMemo(() => {
    if (sourceMode === 'dealer_stock' && dealerStockSummary) {
      return dealerStockSummary.makeCounts;
    }
    if (sourceMode === 'live_auctions') {
      if (isLiveAjes && liveMeta?.ok) {
        const counts: Record<string, number> = {};
        for (const m of liveMeta.makes) {
          counts[m.name] = m.totalLots;
        }
        return counts;
      }
      const counts: Record<string, number> = {};
      for (const v of liveItems) {
        counts[v.make] = (counts[v.make] || 0) + 1;
      }
      return counts;
    }
    const counts: Record<string, number> = {};
    for (const v of visibleCuratedVehicles) {
      counts[v.make] = (counts[v.make] || 0) + 1;
    }
    return counts;
  }, [sourceMode, dealerStockSummary, isLiveAjes, liveMeta, liveItems, visibleCuratedVehicles]);

  const bodyCounts = useMemo(() => {
    if (sourceMode === 'dealer_stock' && dealerStockSummary) {
      return dealerStockSummary.bodyCounts;
    }
    const counts: Record<string, number> = {};
    for (const v of activeBaseVehicles) {
      const norm = normalizeBodyTypeLabel(v.bodyType);
      counts[norm] = (counts[norm] || 0) + 1;
    }
    return counts;
  }, [sourceMode, dealerStockSummary, activeBaseVehicles]);

  const filteredVehicles = useMemo(() => {
    const minY = filters.yearMin ? Number(filters.yearMin) : 0;
    const maxY = filters.yearMax ? Number(filters.yearMax) : 0;
    const maxKm = filters.maxMileageKm ? Number(filters.maxMileageKm) : 0;
    const jpyPerUsd = settings.exchangeRates.JPY || 154;

    return activeBaseVehicles
      .filter((v) => {
        if (sourceMode === 'curated') {
          if (
            filters.make !== 'ALL' &&
            v.make.toLowerCase() !== filters.make.toLowerCase()
          )
            return false;
          if (filters.model !== 'ALL' && v.model.toLowerCase() !== filters.model.toLowerCase())
            return false;
          if (
            filters.listingType !== 'ALL' &&
            (v.listingType || 'auzio_stock') !== filters.listingType
          )
            return false;
          if (filters.physicalStockOnly && (v.listingType || 'auzio_stock') !== 'auzio_stock')
            return false;
          if (filters.todaysOfferOnly && !v.featured) return false;
        }
        if (filters.bodyType !== 'ALL' && !matchesBodyType(v.bodyType, filters.bodyType))
          return false;
        if (filters.highGradeOnly) {
          const g = v.auctionReport.exteriorGrade;
          if (g !== '4.5' && g !== '5' && g !== '6' && g !== 'S') return false;
        }
        if (filters.uhdPhotosOnly && v.images.length < 2) return false;
        if (filters.originPort !== 'ALL' && v.originPort !== filters.originPort) return false;
        if (filters.steering !== 'ALL' && v.steering !== filters.steering) return false;
        if (filters.fuel !== 'ALL' && !matchesFuelType(v.fuelType, filters.fuel)) return false;
        if (
          filters.transmission !== 'ALL' &&
          !matchesTransmission(v.transmission, filters.transmission)
        )
          return false;
        if (
          filters.drivetrain &&
          filters.drivetrain !== 'ALL' &&
          !matchesDrivetrain(`${v.drivetrain} ${v.trim}`, filters.drivetrain)
        )
          return false;
        if (filters.engineCcRange && filters.engineCcRange !== 'ALL') {
          const cc = v.engineCc || 0;
          if (filters.engineCcRange === 'under_1000' && cc >= 1000) return false;
          if (filters.engineCcRange === '1000_1500' && (cc < 1000 || cc > 1500)) return false;
          if (filters.engineCcRange === '1500_2000' && (cc < 1500 || cc > 2000)) return false;
          if (filters.engineCcRange === '2000_3000' && (cc < 2000 || cc > 3000)) return false;
          if (filters.engineCcRange === 'over_3000' && cc < 3000) return false;
        }
        if (filters.auctionDay && filters.auctionDay !== 'ALL') {
          const dStr =
            v.auctionSourceMeta?.auctionDate ||
            v.auctionDate ||
            v.auctionReport?.inspectionDate;
          if (!matchesAuctionDay(dStr, filters.auctionDay)) return false;
        }
        if (maxKm > 0 && v.mileageKm > maxKm) return false;
        if (minY > 0 && v.year < minY) return false;
        if (maxY > 0 && v.year > maxY) return false;
        if (filters.priceRange !== 'ALL' && !matchesPriceTierUsd(v.fobPriceUsd, filters.priceRange)) {
          return false;
        }
        if (filters.priceJpyRange && filters.priceJpyRange !== 'ALL') {
          const approxJpy =
            v.auctionSourceMeta?.rawAvgPriceJpy ||
            v.auctionSourceMeta?.rawStartPriceJpy ||
            Math.round(v.fobPriceUsd * jpyPerUsd);
          if (!matchesPriceJpyRange(approxJpy, filters.priceJpyRange)) return false;
        }
        if (filters.searchQuery.trim() && sourceMode === 'curated') {
          const hay = `${v.stockCode} ${v.make} ${v.model} ${v.trim} ${v.chassisCode} ${v.year} ${v.exteriorColor} ${v.originPort} ${v.bodyType} ${v.fuelType}`;
          if (!matchesSearchTokens(hay, filters.searchQuery)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (sortBy) {
          case 'fob_asc':
            return a.fobPriceUsd - b.fobPriceUsd;
          case 'fob_desc':
            return b.fobPriceUsd - a.fobPriceUsd;
          case 'year_desc':
            return b.year - a.year;
          case 'mileage_asc':
            return a.mileageKm - b.mileageKm;
          case 'featured':
          default:
            if (a.featured !== b.featured) return a.featured ? -1 : 1;
            return b.year - a.year;
        }
      });
  }, [activeBaseVehicles, sourceMode, filters, sortBy, settings.exchangeRates.JPY]);

  const activeChips = useMemo(() => {
    const chips: { label: string; clear: () => void }[] = [];
    if (filters.make !== 'ALL') {
      chips.push({
        label: `Make: ${filters.make}`,
        clear: () => updateFilters({ make: 'ALL', model: 'ALL' }),
      });
    }
    if (filters.model !== 'ALL') {
      chips.push({
        label: `Model: ${filters.model}`,
        clear: () => updateFilters({ model: 'ALL' }),
      });
    }
    if (filters.priceRange !== 'ALL') {
      const t = PRICE_TIERS.find((x) => x.id === filters.priceRange);
      chips.push({
        label: `Price: ${t?.label || filters.priceRange}`,
        clear: () => updateFilters({ priceRange: 'ALL' }),
      });
    }
    if (filters.bodyType !== 'ALL') {
      chips.push({
        label: `Type: ${filters.bodyType}`,
        clear: () => updateFilters({ bodyType: 'ALL' }),
      });
    }
    if (filters.steering !== 'ALL') {
      chips.push({
        label: `Steering: ${filters.steering}`,
        clear: () => updateFilters({ steering: 'ALL' }),
      });
    }
    if (filters.yearMin || filters.yearMax) {
      chips.push({
        label: `Year: ${filters.yearMin || 'Any'} ~ ${filters.yearMax || 'Any'}`,
        clear: () => updateFilters({ yearMin: '', yearMax: '' }),
      });
    }
    if (sourceMode === 'curated' && filters.listingType !== 'ALL') {
      chips.push({
        label: EN_COPY.listingTypes[filters.listingType].shortLabel,
        clear: () => updateFilters({ listingType: 'ALL', physicalStockOnly: false }),
      });
    }
    if (filters.originPort !== 'ALL') {
      chips.push({
        label: `Port: ${filters.originPort}`,
        clear: () => updateFilters({ originPort: 'ALL' }),
      });
    }
    if (filters.todaysOfferOnly) {
      chips.push({
        label: "Today's Offer",
        clear: () => updateFilters({ todaysOfferOnly: false }),
      });
    }
    if (filters.highGradeOnly) {
      chips.push({
        label: 'Grade 4.5+',
        clear: () => updateFilters({ highGradeOnly: false }),
      });
    }
    if (filters.fuel !== 'ALL') {
      chips.push({
        label: `Fuel: ${filters.fuel}`,
        clear: () => updateFilters({ fuel: 'ALL' }),
      });
    }
    if (filters.transmission !== 'ALL') {
      chips.push({
        label: `Trans: ${filters.transmission}`,
        clear: () => updateFilters({ transmission: 'ALL' }),
      });
    }
    if (filters.maxMileageKm) {
      chips.push({
        label: `Max ${Number(filters.maxMileageKm).toLocaleString()} km`,
        clear: () => updateFilters({ maxMileageKm: '' }),
      });
    }
    if (filters.drivetrain && filters.drivetrain !== 'ALL') {
      chips.push({
        label: `Drive: ${filters.drivetrain}`,
        clear: () => updateFilters({ drivetrain: 'ALL' }),
      });
    }
    if (filters.engineCcRange && filters.engineCcRange !== 'ALL') {
      chips.push({
        label: `Engine: ${filters.engineCcRange.replace(/_/g, ' ')} cc`,
        clear: () => updateFilters({ engineCcRange: 'ALL' }),
      });
    }
    if (filters.auctionDay && filters.auctionDay !== 'ALL') {
      chips.push({
        label: `Auction Day: ${filters.auctionDay}`,
        clear: () => updateFilters({ auctionDay: 'ALL' }),
      });
    }
    if (filters.uhdPhotosOnly) {
      chips.push({
        label: 'UHD Gallery',
        clear: () => updateFilters({ uhdPhotosOnly: false }),
      });
    }
    if (filters.searchQuery.trim()) {
      chips.push({
        label: `"${filters.searchQuery.trim()}"`,
        clear: () => updateFilters({ searchQuery: '' }),
      });
    }
    return chips;
  }, [filters, sourceMode, updateFilters]);

  const jumpToResults = () => {
    const el =
      document.getElementById('catalog-listings-anchor') ||
      document.getElementById('stock-results');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className={embedded ? 'space-y-6' : 'space-y-6 pb-16'}>
      {/* Compact Yokohama Export Hero (hidden when embedded on unified Home page) */}
      {!embedded && (
        <section className="relative bg-[#0B1B33] text-white overflow-hidden border-b border-slate-800">
          <div className="absolute inset-0">
            <img
              src={HERO_EXPORT_IMAGE}
              alt="AUZIO TRADERS Yokohama Ro-Ro export terminal"
              className="w-full h-full object-cover object-center opacity-30"
            />
            <div className="absolute inset-0 bg-[#0B1B33]/80" />
          </div>

          <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-9 lg:py-11">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div className="max-w-2xl space-y-3">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-red-400 tracking-wide">
                  <span>YOKOHAMA · NAGOYA · KOBE · OSAKA</span>
                  <span className="text-slate-500">|</span>
                  <span>DIRECT JAPAN EXPORT DESK</span>
                </div>

                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight text-white">
                  Japanese Used Vehicles Sourced, Inspected &amp; Shipped CIF to Your Port.
                </h1>

                <p className="text-sm text-slate-300 leading-relaxed max-w-xl">
                  Transparent landed CIF pricing to{' '}
                  <span className="text-white font-semibold">
                    {activePort.name}, {activePort.country}
                  </span>{' '}
                  ({activePort.transitDaysMin}–{activePort.transitDaysMax} days est. transit).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('live_auctions');
                    setLivePage(1);
                    jumpToResults();
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#C8102E] rounded-lg hover:bg-[#A30D25] transition-colors cursor-pointer"
                >
                  <Radio className="w-4 h-4" />
                  Browse Live Japanese Auctions
                  {isLiveAjes && liveMeta?.ok && liveMeta.totalEstimatedLots > 0
                    ? ` (${liveMeta.totalEstimatedLots.toLocaleString()})`
                    : ''}
                </button>
                <button
                  type="button"
                  onClick={onOpenSourcingWizard}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-white/10 border border-white/20 rounded-lg hover:bg-white/15 transition-colors cursor-pointer"
                >
                  <Gavel className="w-4 h-4 text-red-400" />
                  Submit Sourcing Request
                </button>
                <button
                  type="button"
                  onClick={onNavigateShipping}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-white/10 border border-white/20 rounded-lg hover:bg-white/15 transition-colors cursor-pointer"
                >
                  <Ship className="w-4 h-4 text-red-400" />
                  Shipping Tariffs
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Main Storefront Container */}
      <div className={embedded ? 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6' : 'max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 space-y-6'}>
        {/* Two-Column Trade Layout: Main Inventory Directory + Right Shop-By Sidebar */}
        <div id="stock-results" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Mobile Sidebar Toggle */}
          <div className="lg:hidden">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen((p) => !p)}
              className="w-full py-2.5 px-4 bg-white border border-[#E5E7EB] rounded-xl text-xs font-semibold text-[#111827] flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-[#0B1B33]" />
                Shop By Make, Price, Body Type &amp; Grade
              </span>
              <span className="text-[#C8102E] font-semibold">
                {mobileSidebarOpen ? 'Hide' : 'Show'}
              </span>
            </button>
            {mobileSidebarOpen && (
              <div className="mt-3">
                <CatalogSidebar
                  filters={filters}
                  onChange={updateFilters}
                  onSelectCuratedCategory={handleSelectCuratedCategory}
                  onSelectLiveAuctions={handleSelectLiveAuctionsFromSidebar}
                  makeCounts={makeCounts}
                  bodyCounts={bodyCounts}
                  countsVerified={countsVerified}
                />
              </div>
            )}
          </div>

          {/* Desktop Right Sidebar (Shop By Make / Price / Type / Category) */}
          <div className="hidden lg:block lg:col-span-3 xl:col-span-3 lg:order-2">
            <CatalogSidebar
              filters={filters}
              onChange={updateFilters}
              onSelectCuratedCategory={handleSelectCuratedCategory}
              onSelectLiveAuctions={handleSelectLiveAuctionsFromSidebar}
              makeCounts={makeCounts}
              bodyCounts={bodyCounts}
              countsVerified={countsVerified}
            />
          </div>

          {/* Left Main Directory Column */}
          <div className="lg:col-span-9 xl:col-span-9 space-y-4 lg:order-1">
            {/* Quick Collection Tabs + Live Auctions Tab + JP Direct Dealers Tab */}
            <div className="bg-white border border-[#E5E7EB] rounded-xl p-4 space-y-3.5 shadow-xs">
              {/* Row 1: Category Quick Tabs */}
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('curated');
                    updateFilters({
                      listingType: 'ALL',
                      todaysOfferOnly: false,
                      physicalStockOnly: false,
                      highGradeOnly: false,
                    });
                  }}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    sourceMode === 'curated' &&
                    filters.listingType === 'ALL' &&
                    !filters.todaysOfferOnly &&
                    !filters.highGradeOnly
                      ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                      : 'bg-white text-[#111827] border-[#E5E7EB] hover:border-[#0B1B33]'
                  }`}
                >
                  <span>Available Stock</span>
                  <span
                    className={`tabular-nums text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                      sourceMode === 'curated' &&
                      filters.listingType === 'ALL' &&
                      !filters.todaysOfferOnly &&
                      !filters.highGradeOnly
                        ? 'bg-[#C8102E] text-white'
                        : 'bg-[#F7F8FA] text-[#111827]'
                    }`}
                  >
                    {visibleCuratedVehicles.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('live_auctions');
                    setLivePage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    sourceMode === 'live_auctions'
                      ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                      : 'bg-white text-[#111827] border-[#E5E7EB] hover:border-[#C8102E]'
                  }`}
                >
                  {isAuthenticated ? (
                    <Radio className="w-3.5 h-3.5 text-[#C8102E]" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-[#C8102E]" />
                  )}
                  <span>Live Auctions</span>
                  {isAuthenticated && liveMeta?.ok && liveMeta.totalEstimatedLots > 0 && (
                    <span
                      className={`tabular-nums text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                        sourceMode === 'live_auctions'
                          ? 'bg-[#C8102E] text-white'
                          : 'bg-red-50 text-[#C8102E]'
                      }`}
                    >
                      {liveMeta.totalEstimatedLots.toLocaleString()}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSourceMode('dealer_stock')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    sourceMode === 'dealer_stock'
                      ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                      : 'bg-white text-[#111827] border-[#E5E7EB] hover:border-[#C8102E]'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5 text-[#C8102E]" />
                  <span>Goo-net &amp; CarSensor</span>
                  {carapisAvailableCount > 0 && (
                    <span
                      className={`tabular-nums text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                        sourceMode === 'dealer_stock'
                          ? 'bg-[#C8102E] text-white'
                          : 'bg-red-50 text-[#C8102E]'
                      }`}
                    >
                      {carapisAvailableCount.toLocaleString()}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSourceMode('jp_direct_dealers')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    sourceMode === 'jp_direct_dealers'
                      ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                      : 'bg-white text-[#111827] border-[#E5E7EB] hover:border-[#C8102E]'
                  }`}
                >
                  <Globe2 className="w-3.5 h-3.5 text-[#C8102E]" />
                  <span>JP Direct Dealers</span>
                  {jpDirectAvailableCount > 0 && (
                    <span
                      className={`tabular-nums text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                        sourceMode === 'jp_direct_dealers'
                          ? 'bg-[#C8102E] text-white'
                          : 'bg-red-50 text-[#C8102E]'
                      }`}
                    >
                      {jpDirectAvailableCount.toLocaleString()}
                    </span>
                  )}
                </button>

                <span className="hidden sm:inline-block h-5 w-px bg-[#E5E7EB] mx-0.5" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('curated');
                    updateFilters({
                      listingType:
                        filters.listingType === 'auzio_stock' ? 'ALL' : 'auzio_stock',
                      physicalStockOnly: filters.listingType !== 'auzio_stock',
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    sourceMode === 'curated' && filters.listingType === 'auzio_stock'
                      ? 'bg-[#16A34A] text-white border-[#16A34A]'
                      : 'bg-white text-[#111827] border-[#E5E7EB] hover:border-[#0B1B33]'
                  }`}
                >
                  <ShieldCheck
                    className={`w-3.5 h-3.5 ${
                      sourceMode === 'curated' && filters.listingType === 'auzio_stock'
                        ? 'text-white'
                        : 'text-[#16A34A]'
                    }`}
                  />
                  <span>Auzio Direct Stock</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('curated');
                    updateFilters({
                      todaysOfferOnly: !filters.todaysOfferOnly,
                      listingType: 'ALL',
                      physicalStockOnly: false,
                    });
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    sourceMode === 'curated' && filters.todaysOfferOnly
                      ? 'bg-[#C8102E] text-white border-[#C8102E]'
                      : 'bg-white text-[#111827] border-[#E5E7EB] hover:border-[#C8102E]'
                  }`}
                >
                  <Sparkles
                    className={`w-3.5 h-3.5 ${
                      sourceMode === 'curated' && filters.todaysOfferOnly
                        ? 'text-white'
                        : 'text-[#C8102E]'
                    }`}
                  />
                  <span>Today&apos;s Offers</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    updateFilters({
                      highGradeOnly: !filters.highGradeOnly,
                    })
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    filters.highGradeOnly
                      ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                      : 'bg-white text-[#111827] border-[#E5E7EB] hover:border-[#0B1B33]'
                  }`}
                >
                  <Award
                    className={`w-3.5 h-3.5 ${
                      filters.highGradeOnly ? 'text-red-300' : 'text-[#0B1B33]'
                    }`}
                  />
                  <span>Grade 4.5+</span>
                </button>
              </div>

              {/* Live Auction Source Banner & Filter Controls (shown to logged-in dealers in Live Auctions mode) */}
              {sourceMode === 'live_auctions' && isAuthenticated && (
                <div className="p-4 bg-[#0B1B33] text-white rounded-xl space-y-3 text-xs border border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 font-semibold text-red-300">
                        <Radio className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {liveFeedMode === 'ajes_api'
                            ? 'Official AJES Live Feed'
                            : liveFeedMode === 'auc_vip'
                              ? 'AUZIO VIP Live Auction Feed'
                              : 'AUZIO Live Auction Feed'}{' '}
                          ({filters.make === 'ALL' ? 'All Makes' : filters.make}
                          {filters.model !== 'ALL' ? ` ${filters.model}` : ''})
                        </span>
                        {isLiveAjes && (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-[10px] font-bold uppercase tracking-wide">
                            Full VIP Access
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-300">
                        {liveTable === 'stats'
                          ? `Historical Japanese auction sold prices converted at ¥${Number(settings.exchangeRates.JPY || 154).toFixed(2)}/USD into ${currency} CIF ${activePort.name}.`
                          : `Live Japanese auction feed from auc.auziotraders.com converted at ¥${Number(settings.exchangeRates.JPY || 154).toFixed(2)}/USD into ${currency} CIF ${activePort.name}.`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {liveSyncedAt && (
                        <span className="text-xs tabular-nums text-slate-300">
                          Synced {new Date(liveSyncedAt).toLocaleTimeString()}
                          {liveCached ? ' (Cached)' : ' (Live)'}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setLiveRefreshTick((t) => t + 1)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded-lg border border-white/20 cursor-pointer"
                      >
                        <RefreshCw className={`w-3 h-3 ${liveLoading ? 'animate-spin' : ''}`} />
                        Refresh
                      </button>
                    </div>
                  </div>

                  {/* Table Toggle (Upcoming Live Auctions vs Sold Statistics) with Real Upstream Totals */}
                  <div className="pt-2.5 border-t border-white/15 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="inline-flex flex-wrap items-center bg-black/30 border border-white/15 rounded-lg p-0.5 gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setLiveTable('main');
                          setLivePage(1);
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                          liveTable === 'main'
                            ? 'bg-[#C8102E] text-white'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <span>Upcoming Live Auctions</span>
                        {liveMeta?.totalEstimatedLots ? (
                          <span className="tabular-nums px-1.5 py-0.5 rounded bg-black/25 text-[11px] font-bold">
                            {liveMeta.totalEstimatedLots.toLocaleString()}
                          </span>
                        ) : null}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLiveTable('stats');
                          setLivePage(1);
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                          liveTable === 'stats'
                            ? 'bg-[#C8102E] text-white'
                            : 'text-sky-100 hover:text-white'
                        }`}
                      >
                        <span>Sold Price Statistics</span>
                        {liveMeta?.totalSoldStatsLots ? (
                          <span className="tabular-nums px-1.5 py-0.5 rounded bg-black/25 text-[11px] font-bold">
                            {liveMeta.totalSoldStatsLots.toLocaleString()}
                          </span>
                        ) : null}
                      </button>
                    </div>

                    {liveMeta?.auctions && liveMeta.auctions.length > 0 && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-sky-200">Auction House:</span>
                        <select
                          aria-label="Filter by Japanese auction house"
                          value={liveAuctionHouse}
                          onChange={(e) => {
                            setLiveAuctionHouse(e.target.value);
                            setLivePage(1);
                          }}
                          className="px-2.5 py-1 text-[11px] font-medium bg-[#090b10] text-white border border-white/20 rounded-lg focus:outline-none focus:border-blue-400 cursor-pointer"
                        >
                          <option value="ALL">All Auction Houses ({liveMeta.auctions.length})</option>
                          {liveMeta.auctions.slice(0, 60).map((house) => (
                            <option key={house.name} value={house.name}>
                              {house.name} ({house.count.toLocaleString()})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Direct Live Make / Model / Year / Lot & Chassis Filter Row */}
                  <div className="pt-2.5 border-t border-white/15 grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <select
                      aria-label="Live auction make"
                      value={filters.make}
                      onChange={(e) => updateFilters({ make: e.target.value, model: 'ALL' })}
                      className="px-2.5 py-1.5 text-xs font-medium bg-[#090b10] text-white border border-white/20 rounded-lg focus:outline-none focus:border-red-400 cursor-pointer"
                    >
                      <option value="ALL">
                        All Makes ({liveMeta?.makes?.length || 70})
                      </option>
                      {(liveMeta?.makes || []).map((mk) => (
                        <option key={mk.id} value={mk.name}>
                          {mk.name}
                          {mk.totalLots > 0 ? ` (${mk.totalLots.toLocaleString()})` : ''}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Live auction model"
                      value={filters.model}
                      disabled={filters.make === 'ALL'}
                      onChange={(e) => updateFilters({ model: e.target.value })}
                      className="px-2.5 py-1.5 text-xs font-medium bg-[#090b10] text-white border border-white/20 rounded-lg focus:outline-none focus:border-red-400 disabled:opacity-50 cursor-pointer"
                    >
                      <option value="ALL">
                        {filters.make === 'ALL' ? 'Select Make First' : 'All Models'}
                      </option>
                      {(liveMeta?.modelsByMake?.[filters.make] || []).map((mod) => (
                        <option key={`${mod.makeId}-${mod.name}`} value={mod.name}>
                          {mod.name}
                          {mod.count > 0 ? ` (${mod.count.toLocaleString()})` : ''}
                        </option>
                      ))}
                    </select>

                    <input
                      type="number"
                      min={1985}
                      max={2027}
                      placeholder="Year from (e.g. 2018)"
                      value={filters.yearMin}
                      onChange={(e) => updateFilters({ yearMin: e.target.value })}
                      className="px-2.5 py-1.5 text-xs bg-[#090b10] text-white placeholder:text-slate-400 border border-white/20 rounded-lg focus:outline-none focus:border-red-400"
                    />

                    <input
                      type="text"
                      placeholder="Lot # or Chassis (e.g. AAHH40W)"
                      value={filters.searchQuery}
                      onChange={(e) => updateFilters({ searchQuery: e.target.value })}
                      className="px-2.5 py-1.5 text-xs bg-[#090b10] text-white placeholder:text-slate-400 border border-white/20 rounded-lg focus:outline-none focus:border-red-400"
                    />

                    <button
                      type="button"
                      onClick={resetFilters}
                      className="px-3 py-1.5 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-lg cursor-pointer"
                    >
                      Reset Filters
                    </button>
                  </div>

                  {/* Honest VIP Unlock Notice when auc.auziotraders.com guest mode hides locked rows */}
                  {!isLiveAjes && liveGuestLockedRows > 0 && (
                    <div className="px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-400/30 text-amber-100 text-[11px] leading-relaxed">
                      <strong>Guest Preview Mode on auc.auziotraders.com:</strong>{' '}
                      {liveRawUpstreamMatches.toLocaleString()}{' '}
                      {liveTable === 'stats' ? 'sold records' : 'live auction vehicles'} match this
                      search, with {filteredVehicles.length} unlocked on page {livePage} (
                      {liveGuestLockedRows} VIP-only rows hidden by auc.auziotraders.com). To unlock
                      100% of every page, add your <code className="px-1 bg-black/30 rounded">AUC_USERNAME</code> &amp;{' '}
                      <code className="px-1 bg-black/30 rounded">AUC_PASSWORD</code> (your
                      auc.auziotraders.com VIP login) or valid{' '}
                      <code className="px-1 bg-black/30 rounded">AJES_API_CODE</code> in Server
                      Secrets.
                    </div>
                  )}
                </div>
              )}

              {/* Row 2 & 3: Japan Port Filter + Active Chips (hidden in Dealer Stock & JP Direct Dealers modes) */}
              {sourceMode !== 'dealer_stock' && sourceMode !== 'jp_direct_dealers' && (
                <>
                    <div className="pt-3 border-t border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-[#6B7280] font-semibold inline-flex items-center gap-1 mr-1">
                        <MapPin className="w-3.5 h-3.5 text-[#C8102E]" />
                        Shipping from Japan port:
                      </span>
                      <button
                        type="button"
                        onClick={() => updateFilters({ originPort: 'ALL' })}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer ${
                          filters.originPort === 'ALL'
                            ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                            : 'bg-[#F7F8FA] text-[#111827] border-[#E5E7EB] hover:border-[#0B1B33]'
                        }`}
                      >
                        All Ports
                      </button>
                      {JAPAN_ORIGIN_PORTS.map((port) => (
                        <button
                          key={port}
                          type="button"
                          onClick={() =>
                            updateFilters({
                              originPort: filters.originPort === port ? 'ALL' : port,
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer ${
                            filters.originPort === port
                              ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                              : 'bg-[#F7F8FA] text-[#111827] border-[#E5E7EB] hover:border-[#0B1B33]'
                          }`}
                        >
                          {port}
                        </button>
                      ))}
                    </div>

                    {/* Sort Selector */}
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-[#6B7280] font-semibold">Sort By:</span>
                      <select
                        aria-label="Sort vehicles"
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as SortKey)}
                        className="px-3 py-1.5 text-xs font-medium bg-white border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#0B1B33] cursor-pointer"
                      >
                        <option value="featured">Featured First</option>
                        <option value="fob_asc">Price: Low to High</option>
                        <option value="fob_desc">Price: High to Low</option>
                        <option value="year_desc">Year: Newest First</option>
                        <option value="mileage_asc">Mileage: Lowest First</option>
                      </select>
                    </div>
                  </div>

                  {/* Active Filter Chips + Honest Workflow Link */}
                  <div className="pt-2 border-t border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="tabular-nums text-[#6B7280]">
                        {sourceMode === 'live_auctions' ? (
                          isLiveAjes && liveTotalMatches > 0 ? (
                            <>
                              <strong className="text-[#111827]">
                                {liveTotalMatches.toLocaleString()}
                              </strong>{' '}
                              {liveTable === 'stats' ? 'sold records' : 'live auction lots'} (showing{' '}
                              {filteredVehicles.length} on page {livePage.toLocaleString()} of{' '}
                              {liveTotalPages.toLocaleString()}) · CIF to{' '}
                              <strong className="text-[#111827]">{activePort.name}</strong> (
                              {currency})
                            </>
                          ) : (
                            <>
                              <strong className="text-[#111827]">
                                {filteredVehicles.length.toLocaleString()}
                              </strong>{' '}
                              unlocked {liveTable === 'stats' ? 'sold' : 'live'}{' '}
                              {filteredVehicles.length === 1 ? 'lot' : 'lots'} on page{' '}
                              {livePage.toLocaleString()} of {liveTotalPages.toLocaleString()}
                              {liveRawUpstreamMatches > filteredVehicles.length && (
                                <>
                                  {' '}
                                  ·{' '}
                                  <strong className="text-[#111827]">
                                    {liveRawUpstreamMatches.toLocaleString()}
                                  </strong>{' '}
                                  total on auc.auziotraders.com
                                </>
                              )}{' '}
                              · CIF to{' '}
                              <strong className="text-[#111827]">{activePort.name}</strong> (
                              {currency})
                            </>
                          )
                        ) : (
                          <>
                            <strong className="text-[#111827]">{filteredVehicles.length}</strong>{' '}
                            matches · CIF to{' '}
                            <strong className="text-[#111827]">{activePort.name}</strong> (
                            {currency})
                          </>
                        )}
                      </span>
                      {activeChips.map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          onClick={chip.clear}
                          className="inline-flex items-center gap-1 px-2 py-0.5 bg-red-50 text-[#C8102E] border border-red-200 rounded text-xs font-medium hover:bg-red-100 cursor-pointer"
                        >
                          <span>{chip.label}</span>
                          <X className="w-3 h-3" />
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={onOpenWorkflowStatus}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#6B7280] hover:text-[#C8102E] cursor-pointer whitespace-nowrap"
                    >
                      <Info className="w-3.5 h-3.5 text-[#C8102E]" />
                      Auction &amp; Payment Disclosure
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Anchor for smooth SEARCH scroll */}
            <div id="catalog-listings-anchor" className="scroll-mt-24" />

            {/* Dedicated Goo-net & CarSensor (Carapis Multi-Dealer) Storefront */}
            {sourceMode === 'dealer_stock' ? (
              <CarapisDealerStock
                settings={settings}
                liveFxRates={liveFxRates}
                jpyFxRates={jpyFxRates}
                selectedPortId={selectedPortId}
                canViewDealerPrices={isAuthenticated}
                userProfile={userProfile}
                externalFilters={filters}
                resetNonce={resetNonce}
                onExternalFilterChange={updateFilters}
                onResetAllFilters={resetFilters}
                onOpenLogin={(mode) => onOpenLogin?.(mode || 'login')}
                onInquirySubmitted={onDealerInquirySubmitted}
                onCountLoaded={setCarapisAvailableCount}
                onCatalogSummary={setDealerStockSummary}
              />
            ) : sourceMode === 'jp_direct_dealers' ? (
              <JpDirectDealersStock
                currency={currency}
                settings={settings}
                liveFxRates={liveFxRates}
                jpyFxRates={jpyFxRates}
                selectedPortId={selectedPortId}
                canViewDealerPrices={isAuthenticated}
                canManualSync={canImportToFirestore}
                userProfile={userProfile}
                externalFilters={filters}
                resetNonce={resetNonce}
                onOpenLogin={(mode) => onOpenLogin?.(mode || 'login')}
                onInquirySubmitted={onDealerInquirySubmitted}
                onCountLoaded={setJpDirectAvailableCount}
              />
            ) : sourceMode === 'live_auctions' && !isAuthenticated ? (
              <div className="bg-white border border-[#E5E7EB] rounded-xl p-8 sm:p-10 text-center space-y-4 shadow-xs">
                <div className="w-12 h-12 rounded-xl bg-[#0B1B33] text-white flex items-center justify-center mx-auto">
                  <Lock className="w-6 h-6" />
                </div>
                <div className="space-y-1.5 max-w-lg mx-auto">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#C8102E]">
                    Registered Dealers Only
                  </div>
                  <h3 className="text-lg font-bold text-[#111827]">
                    Log in as a Dealer to Access Live Japanese Auctions
                  </h3>
                  <p className="text-sm text-[#6B7280] leading-relaxed">
                    Live auction lanes (USS, TAA, CAA, HAA) and full landed pricing are restricted
                    to logged-in dealers. Sign in to unlock live auction lots, or browse Goo-net,
                    CarSensor &amp; JP Direct Dealers right now.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenLogin?.('login')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#C8102E] hover:bg-[#A30D25] text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>Log in to View Live Auctions</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceMode('dealer_stock')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white border border-[#E5E7EB] hover:border-[#0B1B33] text-[#111827] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Building2 className="w-4 h-4 text-[#C8102E]" />
                    <span>Browse Goo-net &amp; CarSensor</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceMode('jp_direct_dealers')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white border border-[#E5E7EB] hover:border-[#0B1B33] text-[#111827] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Globe2 className="w-4 h-4 text-[#C8102E]" />
                    <span>Browse JP Direct Dealers</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
            {/* Live Feed Error / Notice Banner */}
            {sourceMode === 'live_auctions' && liveError && !liveLoading && (
              <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5 text-xs text-red-950">
                <AlertCircle className="w-4 h-4 text-[#c8102e] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">{liveError}</p>
                  <p className="text-red-900/80">
                    You can also switch back to Curated Stock or submit a Guided Sourcing Request
                    for our Yokohama team to source your exact specification directly at USS/TAA.
                  </p>
                </div>
              </div>
            )}

            {/* Loading Skeletons (Live Auctions Mode) */}
            {sourceMode === 'live_auctions' && liveLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {[1, 2, 3, 4, 5, 6].map((idx) => (
                  <div
                    key={idx}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden animate-pulse"
                  >
                    <div className="aspect-[4/3] bg-slate-200" />
                    <div className="p-4 space-y-3">
                      <div className="h-3 bg-slate-200 rounded w-1/2" />
                      <div className="h-4 bg-slate-200 rounded w-3/4" />
                      <div className="grid grid-cols-2 gap-2">
                        <div className="h-3 bg-slate-100 rounded" />
                        <div className="h-3 bg-slate-100 rounded" />
                      </div>
                      <div className="h-12 bg-slate-100 rounded-lg" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredVehicles.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
                <div className="text-base font-bold text-slate-950">
                  No {sourceMode === 'live_auctions' ? 'live auction lots' : 'immediate yard stock'}{' '}
                  match {filters.make !== 'ALL' ? `${filters.make} ` : ''}
                  {filters.bodyType !== 'ALL' ? `${filters.bodyType} ` : ''}
                  with your current filters
                </div>
                <p className="text-xs sm:text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
                  Our Yokohama buyers source directly from 120+ Japanese auto auctions (USS, TAA,
                  CAA, HAA) daily. Submit a Guided Sourcing Request with your Maximum Bid Ceiling
                  and we will shortlist matching units with translated inspection sheets.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset Filters
                  </button>
                  {sourceMode === 'curated' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSourceMode('live_auctions');
                        setLivePage(1);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-900 bg-red-100 border border-red-300 rounded-lg hover:bg-red-200 cursor-pointer"
                    >
                      <Radio className="w-3.5 h-3.5 text-[#c8102e]" />
                      Search Live Auctions Instead
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenSourcingWizard}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#c8102e] rounded-lg hover:bg-[#a30d25] cursor-pointer"
                  >
                    Request Custom Auction Sourcing
                    {filters.make !== 'ALL' ? ` for ${filters.make}` : ''}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredVehicles.map((vehicle) => {
                    const cif = calculateCif({
                      fobUsd: vehicle.fobPriceUsd,
                      volumeM3: vehicle.volumeM3,
                      portId: selectedPortId,
                      shippingMethod: 'roro',
                      includeInsurance: true,
                    });
                    const isCompared = compareIds.includes(vehicle.id);
                    const isSaved = savedVehicleIds.includes(vehicle.id);
                    const isUkPort =
                      activePort.country === 'United Kingdom' ||
                      selectedPortId === 'southampton-uk' ||
                      selectedPortId === 'liverpool-uk';
                    const ukLandedEst =
                      isUkPort && cif.rateAvailable
                        ? calculateUkLandedEstimate({
                            carPriceUsd: vehicle.fobPriceUsd,
                            shippingUsd: cif.freightUsd + cif.inspectionUsd + cif.insuranceUsd,
                          })
                        : null;
                    const listingKey = vehicle.listingType || 'auzio_stock';
                    const listingMeta = EN_COPY.listingTypes[listingKey];
                    const isAuction = listingKey === 'auction_listing';
                    const isLiveFeed = Boolean(vehicle.auctionSourceMeta);
                    const isSoldStat = vehicle.auctionSourceMeta?.table === 'stats';
                    const rawJpy = isSoldStat
                      ? vehicle.auctionSourceMeta?.rawFinishPriceJpy ||
                        vehicle.auctionSourceMeta?.rawAvgPriceJpy ||
                        0
                      : vehicle.auctionSourceMeta?.rawAvgPriceJpy ||
                        vehicle.auctionSourceMeta?.rawStartPriceJpy ||
                        vehicle.auctionSourceMeta?.rawFinishPriceJpy ||
                        0;

                    return (
                      <article
                        key={vehicle.id}
                        className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden flex flex-col hover:border-[#0B1B33]/40 hover:shadow-md transition-all"
                      >
                        {/* Photo Header */}
                        <div className="relative aspect-[4/3] bg-[#F7F8FA] overflow-hidden">
                          <button
                            type="button"
                            onClick={() => onSelectVehicle(vehicle)}
                            className="w-full h-full block cursor-pointer"
                          >
                            <VehicleImage
                              src={vehicle.images[0]}
                              alt={`${vehicle.year} ${vehicle.make} ${vehicle.model}`}
                              className="hover:scale-[1.03] transition-transform duration-300"
                            />
                          </button>

                          <div className="absolute top-2.5 left-2.5 px-2.5 py-1 bg-[#0B1B33]/90 text-white tabular-nums text-xs font-semibold rounded-md">
                            {isLiveFeed
                              ? `LOT #${vehicle.auctionSourceMeta?.lotNumber}`
                              : vehicle.stockCode}
                          </div>

                          <div className="absolute top-2.5 right-2.5 px-2.5 py-0.5 bg-white/95 text-[#111827] tabular-nums text-xs font-semibold rounded-md border border-[#E5E7EB]">
                            Grade {vehicle.auctionReport.exteriorGrade}/
                            {vehicle.auctionReport.interiorGrade}
                          </div>

                          {isLiveFeed && vehicle.auctionSourceMeta?.auctionDate && (
                            <div className="absolute bottom-2.5 left-2.5 px-2 py-0.5 bg-[#0B1B33]/90 text-white tabular-nums text-xs font-medium rounded-md">
                              {vehicle.auctionSourceMeta.auctionHouse} ·{' '}
                              {vehicle.auctionSourceMeta.auctionDate}
                            </div>
                          )}

                          {isLiveFeed && vehicle.auctionSourceMeta?.auctionStatus && (
                            <div
                              className={`absolute bottom-2.5 right-2.5 px-2 py-0.5 text-xs font-semibold uppercase rounded-md ${
                                vehicle.auctionSourceMeta.auctionStatus.toLowerCase() === 'sold'
                                  ? 'bg-[#16A34A] text-white'
                                  : 'bg-[#0B1B33]/90 text-white'
                              }`}
                            >
                              {vehicle.auctionSourceMeta.auctionStatus}
                            </div>
                          )}

                          {!isLiveFeed && vehicle.status !== 'available' && (
                            <div className="absolute bottom-2.5 left-2.5 px-2 py-0.5 bg-[#C8102E] text-white text-xs font-semibold uppercase tracking-wide rounded-md">
                              {vehicle.status}
                            </div>
                          )}
                        </div>

                        {/* Card Body */}
                        <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                          <div className="space-y-1.5">
                            <div
                              className={`text-xs font-semibold flex items-center justify-between gap-1.5 ${
                                isSoldStat
                                  ? 'text-[#6B7280]'
                                  : isAuction
                                    ? 'text-[#C8102E]'
                                    : listingKey === 'partner_stock'
                                      ? 'text-[#2563EB]'
                                      : 'text-[#16A34A]'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                {isAuction && !isSoldStat && (
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                )}
                                <span className="truncate">
                                  {isSoldStat
                                    ? 'Historical Auction Result (Price Reference)'
                                    : isLiveFeed
                                      ? 'Live Auction Lot — Not Yet Purchased'
                                      : listingMeta.label}
                                </span>
                              </span>
                              {isLiveFeed &&
                                vehicle.auctionSourceMeta?.sourceUrl.startsWith(
                                  'https://auc.auziotraders.com/'
                                ) && (
                                  <a
                                    href={vehicle.auctionSourceMeta.sourceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="View auction sheet"
                                    className="text-[#6B7280] hover:text-[#0B1B33] shrink-0"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                            </div>

                            <div>
                              <button
                                type="button"
                                onClick={() => onSelectVehicle(vehicle)}
                                className="text-left text-base font-bold text-[#111827] hover:text-[#C8102E] leading-snug cursor-pointer"
                              >
                                {vehicle.year} {vehicle.make} {vehicle.model}
                              </button>
                              <div className="text-xs text-[#6B7280] truncate mt-0.5">
                                {vehicle.trim}
                                {vehicle.chassisCode ? ` · ${vehicle.chassisCode}` : ''}
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-2 text-xs text-[#6B7280] tabular-nums border-t border-[#E5E7EB]">
                              <span>
                                {vehicle.mileageKm > 0
                                  ? `${vehicle.mileageKm.toLocaleString()} km`
                                  : 'Sheet Verified'}
                              </span>
                              <span>{vehicle.engineCc.toLocaleString()} cc</span>
                              <span>
                                {vehicle.fuelType} · {vehicle.transmission}
                              </span>
                              <span>
                                {vehicle.drivetrain} · {vehicle.steering}
                              </span>
                            </div>
                          </div>

                          {/* Pricing Block */}
                          <div className="space-y-2">
                            {isLiveFeed && rawJpy > 0 && (
                              <div className="flex items-baseline justify-between gap-2 text-xs px-1">
                                <span className="text-[#6B7280]">
                                  {vehicle.auctionSourceMeta?.priceBasis === 'finish'
                                    ? 'Sold Hammer'
                                    : vehicle.auctionSourceMeta?.priceBasis === 'average'
                                      ? 'Auction Avg'
                                      : 'Auction Start'}
                                </span>
                                <span className="font-semibold text-[#C8102E] tabular-nums text-right">
                                  {formatJpyConverted(rawJpy, currency, settings.exchangeRates)}
                                  {currency !== 'JPY' && (
                                    <span className="text-xs font-normal text-[#6B7280] ml-1">
                                      (¥{rawJpy.toLocaleString()})
                                    </span>
                                  )}
                                </span>
                              </div>
                            )}

                            <div className="bg-[#F7F8FA] border border-[#E5E7EB] rounded-lg px-3.5 py-2.5 space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold text-[#6B7280]">
                                  {cif.rateAvailable ? 'Est. CIF Total' : 'Ocean Shipping'}
                                </span>
                                <span className="text-xs text-[#6B7280] truncate max-w-[50%]">
                                  to {activePort.name}
                                </span>
                              </div>
                              <div className="flex items-baseline justify-between gap-2">
                                {cif.rateAvailable ? (
                                  <div className="text-lg font-bold tabular-nums text-[#111827]">
                                    {fmt(cif.totalCifUsd)}
                                  </div>
                                ) : (
                                  <div className="text-sm font-semibold text-[#0B1B33]">
                                    Custom Quote
                                  </div>
                                )}
                                <span className="text-xs text-[#6B7280] tabular-nums">
                                  {isSoldStat ? 'Ref. FOB' : `FOB ${fmt(vehicle.fobPriceUsd)}`}
                                </span>
                              </div>
                              {ukLandedEst && (
                                <div className="pt-1.5 mt-1 border-t border-[#E5E7EB] flex items-baseline justify-between gap-2 text-xs">
                                  <span className="text-[#6B7280]">
                                    UK Landed Est. (10% duty, 20% VAT)
                                  </span>
                                  <span className="font-semibold text-[#0B1B33] tabular-nums shrink-0">
                                    {fmt(ukLandedEst.totalLandedUsd)}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Actions */}
                          <div className="space-y-2 pt-0.5">
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => onSelectVehicle(vehicle)}
                                className="py-2 px-2.5 text-xs font-semibold text-[#111827] bg-white border border-[#E5E7EB] hover:border-[#0B1B33] rounded-lg transition-colors cursor-pointer"
                              >
                                {isLiveFeed ? 'Sheet & CIF' : 'View Details'}
                              </button>
                              {!cif.rateAvailable ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onRequestShippingQuote
                                      ? onRequestShippingQuote(vehicle)
                                      : onStartBidRequest(vehicle)
                                  }
                                  className="py-2 px-2.5 text-xs font-semibold text-white bg-[#C8102E] hover:bg-[#A30D25] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  Request Quote
                                </button>
                              ) : isAuction ? (
                                <button
                                  type="button"
                                  onClick={() => onStartBidRequest(vehicle)}
                                  className="py-2 px-2.5 text-xs font-semibold text-white bg-[#C8102E] hover:bg-[#A30D25] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  Bid / Quote
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onOpenProforma({ vehicle, cif })}
                                  className="inline-flex items-center justify-center gap-1 py-2 px-2.5 text-xs font-semibold text-white bg-[#C8102E] hover:bg-[#A30D25] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                  Proforma P/I
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onToggleCompare(vehicle.id)}
                                className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                                  isCompared
                                    ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                                    : 'bg-[#F7F8FA] text-[#6B7280] border-[#E5E7EB] hover:border-[#0B1B33] hover:text-[#111827]'
                                }`}
                              >
                                <GitCompare className="w-3.5 h-3.5" />
                                {isCompared ? 'In Compare' : '+ Compare'}
                              </button>
                              {onToggleSavedVehicle && (
                                <button
                                  type="button"
                                  onClick={() => onToggleSavedVehicle(vehicle.id)}
                                  aria-label={isSaved ? 'Remove from saved cars' : 'Save vehicle'}
                                  className={`inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                                    isSaved
                                      ? 'bg-red-50 text-[#C8102E] border-red-200'
                                      : 'bg-[#F7F8FA] text-[#6B7280] border-[#E5E7EB] hover:border-[#C8102E] hover:text-[#C8102E]'
                                  }`}
                                >
                                  <Heart className={`w-3.5 h-3.5 ${isSaved ? 'fill-[#C8102E]' : ''}`} />
                                  <span>{isSaved ? 'Saved' : 'Save'}</span>
                                </button>
                              )}
                              {canImportToFirestore && isLiveFeed && (
                                <button
                                  type="button"
                                  onClick={() => onImportLiveLot(vehicle)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#0B1B33] hover:bg-slate-800 rounded-lg cursor-pointer"
                                >
                                  <Download className="w-3 h-3 text-red-300" />
                                  Import
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>

                {/* Live Auctions Full Multi-Page Pagination Bar */}
                {sourceMode === 'live_auctions' && liveTotalPages > 1 && (
                  <div className="bg-white border border-[#E5E7EB] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span className="tabular-nums text-[#6B7280]">
                      Page <strong className="text-[#111827]">{livePage.toLocaleString()}</strong>{' '}
                      of{' '}
                      <strong className="text-[#111827]">{liveTotalPages.toLocaleString()}</strong>{' '}
                      (
                      {(isLiveAjes
                        ? liveTotalMatches
                        : liveRawUpstreamMatches || liveTotalMatches
                      ).toLocaleString()}{' '}
                      {liveTable === 'stats' ? 'sold auction records' : 'live auction lots'})
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={livePage <= 1 || liveLoading}
                        onClick={() => {
                          setLivePage(1);
                          jumpToResults();
                        }}
                        className="px-2.5 py-1.5 font-semibold text-[#111827] bg-white border border-[#E5E7EB] hover:border-[#0B1B33] disabled:opacity-40 rounded-lg cursor-pointer"
                      >
                        First
                      </button>
                      <button
                        type="button"
                        disabled={livePage <= 1 || liveLoading}
                        onClick={() => {
                          setLivePage((p) => Math.max(1, p - 1));
                          jumpToResults();
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-[#111827] bg-white border border-[#E5E7EB] hover:border-[#0B1B33] disabled:opacity-40 rounded-lg cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        Prev
                      </button>
                      <form
                        className="inline-flex items-center gap-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const target = Number.parseInt(pageJumpInput, 10);
                          if (Number.isFinite(target) && target >= 1 && target <= liveTotalPages) {
                            setLivePage(target);
                            setPageJumpInput('');
                            jumpToResults();
                          }
                        }}
                      >
                        <input
                          type="number"
                          min={1}
                          max={liveTotalPages}
                          value={pageJumpInput}
                          onChange={(e) => setPageJumpInput(e.target.value)}
                          placeholder={`Page 1-${liveTotalPages}`}
                          aria-label="Jump to auction page"
                          className="w-24 px-2 py-1.5 text-xs bg-[#F7F8FA] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#0B1B33]"
                        />
                        <button
                          type="submit"
                          disabled={liveLoading || !pageJumpInput.trim()}
                          className="px-2.5 py-1.5 font-semibold text-[#111827] bg-[#F7F8FA] border border-[#E5E7EB] hover:border-[#0B1B33] disabled:opacity-40 rounded-lg cursor-pointer"
                        >
                          Go
                        </button>
                      </form>
                      <button
                        type="button"
                        disabled={livePage >= liveTotalPages || liveLoading}
                        onClick={() => {
                          setLivePage((p) => Math.min(liveTotalPages, p + 1));
                          jumpToResults();
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-white bg-[#0B1B33] hover:bg-slate-800 disabled:opacity-40 rounded-lg cursor-pointer"
                      >
                        Next
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
