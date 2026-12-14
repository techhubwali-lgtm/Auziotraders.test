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
  Loader2,
  Lock,
  LogIn,
  MapPin,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Ship,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdvancedCarSearchFilter } from '../components/AdvancedCarSearchFilter';
import {
  CarapisDealerStock,
  type DealerStockCatalogSummary,
} from '../components/CarapisDealerStock';
import { CatalogSidebar } from '../components/CatalogSidebar';
import { JpDirectDealersStock } from '../components/JpDirectDealersStock';
import { VehicleImage } from '../components/VehicleImage';
import { CardSkeletonGrid, SmoothCountUp } from '../components/ui/DesignSystem';
import { calculateCif, formatJpyConverted, formatMoney, getPortById } from '../data/ports';
import { EN_COPY } from '../i18n/en';
import { fetchAuctionMeta, searchLiveAuctions } from '../services/auctionFeedService';
import { fetchCachedDealerStock } from '../services/carapisClient';
import { fetchJpDirectCachedListings } from '../services/jpDirectDealersClient';
import {
  PRICE_TIERS,
  type CatalogFilterState,
  type CatalogSortKey,
  matchesAuctionDay,
  matchesAuctionGrade,
  matchesBodyType,
  matchesCustomPriceRange,
  matchesDrivetrain,
  matchesExteriorColor,
  matchesFuelType,
  matchesPriceJpyRange,
  matchesPriceTierUsd,
  matchesSearchTokens,
  matchesTransmission,
  normalizeBodyTypeLabel,
} from '../utils/catalogFilterUtils';
import { calculateUkLandedEstimate, formatDateTime } from '../utils/formatters';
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

type SortKey = CatalogSortKey;

const INITIAL_FILTERS: CatalogFilterState = {
  searchQuery: '',
  make: 'ALL',
  model: 'ALL',
  priceRange: 'ALL',
  priceMin: '',
  priceMax: '',
  color: 'ALL',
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
  minGrade: 'ALL',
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
  const [jpDirectCachedCount, setJpDirectCachedCount] = useState<number>(0);
  const [jpDirectLastSyncedAt, setJpDirectLastSyncedAt] = useState<string | null>(null);
  const [carapisAvailableCount, setCarapisAvailableCount] = useState<number>(0);
  const [carapisLastSyncedAt, setCarapisLastSyncedAt] = useState<string | null>(null);
  const [jpDirectFullSearchNonce, setJpDirectFullSearchNonce] = useState<number>(0);
  const [jpDirectLiveSearching, setJpDirectLiveSearching] = useState<boolean>(false);
  const [dealerStockSummary, setDealerStockSummary] = useState<DealerStockCatalogSummary | null>(
    null
  );
  const [jpDirectSummary, setJpDirectSummary] = useState<DealerStockCatalogSummary | null>(null);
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
        setCarapisAvailableCount(res.listings?.length || res.totalCached || 0);
        setCarapisLastSyncedAt(res.lastSyncedAt || null);
      })
      .catch(() => {
        // Non-blocking: Goo-net & CarSensor tab handles its own retry/error display
      });
    void fetchJpDirectCachedListings(controller.signal)
      .then((res) => {
        if (!active || controller.signal.aborted) return;
        setJpDirectAvailableCount(res.totalAvailableCount || res.totalCached);
        setJpDirectCachedCount(res.totalCached || 0);
        setJpDirectLastSyncedAt(res.lastSyncedAt || null);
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
          grade:
            filters.minGrade && filters.minGrade !== 'ALL'
              ? filters.minGrade
              : filters.highGradeOnly
                ? '4.5'
                : undefined,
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
    filters.minGrade,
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

  // Exact counts per make for sidebar and Advanced Car Search Filter
  const makeCounts = useMemo(() => {
    if (sourceMode === 'dealer_stock' && dealerStockSummary) {
      return dealerStockSummary.makeCounts;
    }
    if (sourceMode === 'jp_direct_dealers' && jpDirectSummary) {
      return jpDirectSummary.makeCounts;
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
  }, [
    sourceMode,
    dealerStockSummary,
    jpDirectSummary,
    isLiveAjes,
    liveMeta,
    liveItems,
    visibleCuratedVehicles,
  ]);

  const bodyCounts = useMemo(() => {
    if (sourceMode === 'dealer_stock' && dealerStockSummary) {
      return dealerStockSummary.bodyCounts;
    }
    if (sourceMode === 'jp_direct_dealers' && jpDirectSummary) {
      return jpDirectSummary.bodyCounts;
    }
    const counts: Record<string, number> = {};
    for (const v of activeBaseVehicles) {
      const norm = normalizeBodyTypeLabel(v.bodyType);
      counts[norm] = (counts[norm] || 0) + 1;
    }
    return counts;
  }, [sourceMode, dealerStockSummary, jpDirectSummary, activeBaseVehicles]);

  // Unified model options across all 4 inventory tabs for AdvancedCarSearchFilter
  const availableModels = useMemo(() => {
    const extractFromMap = (
      modelsByMake: Record<string, { name: string; count: number }[]> | undefined
    ): { name: string; count?: number }[] => {
      if (!modelsByMake) return [];
      if (filters.make !== 'ALL') {
        const exact = modelsByMake[filters.make];
        if (exact) return exact;
        const target = filters.make.toLowerCase();
        for (const [mk, list] of Object.entries(modelsByMake)) {
          if (mk.toLowerCase() === target) return list;
        }
        return [];
      }
      const merged = new Map<string, number>();
      for (const list of Object.values(modelsByMake)) {
        for (const item of list) {
          if (!item.name) continue;
          merged.set(item.name, (merged.get(item.name) || 0) + (item.count || 0));
        }
      }
      return Array.from(merged.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    };

    if (sourceMode === 'dealer_stock') {
      return extractFromMap(dealerStockSummary?.modelsByMake);
    }

    if (sourceMode === 'jp_direct_dealers') {
      return extractFromMap(jpDirectSummary?.modelsByMake);
    }

    if (sourceMode === 'live_auctions') {
      if (filters.make !== 'ALL' && liveMeta?.modelsByMake) {
        const exact = liveMeta.modelsByMake[filters.make];
        if (exact && exact.length > 0) {
          return exact.map((m) => ({ name: m.name, count: m.count }));
        }
        const target = filters.make.toLowerCase();
        for (const [mk, list] of Object.entries(liveMeta.modelsByMake)) {
          if (mk.toLowerCase() === target && list.length > 0) {
            return list.map((m) => ({ name: m.name, count: m.count }));
          }
        }
      }
      const counts = new Map<string, number>();
      for (const v of liveItems) {
        if (filters.make !== 'ALL' && v.make.toLowerCase() !== filters.make.toLowerCase()) {
          continue;
        }
        const m = (v.model || '').trim();
        if (!m) continue;
        counts.set(m, (counts.get(m) || 0) + 1);
      }
      return Array.from(counts.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    }

    const counts = new Map<string, number>();
    for (const v of visibleCuratedVehicles) {
      if (filters.make !== 'ALL' && v.make.toLowerCase() !== filters.make.toLowerCase()) {
        continue;
      }
      const m = (v.model || '').trim();
      if (!m) continue;
      counts.set(m, (counts.get(m) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [
    sourceMode,
    filters.make,
    dealerStockSummary,
    jpDirectSummary,
    liveMeta,
    liveItems,
    visibleCuratedVehicles,
  ]);

  const filteredVehicles = useMemo(() => {
    const minY = filters.yearMin ? Number(filters.yearMin) : 0;
    const maxY = filters.yearMax ? Number(filters.yearMax) : 0;
    const maxKm = filters.maxMileageKm ? Number(filters.maxMileageKm) : 0;
    const jpyPerUsd = settings.exchangeRates.JPY || 154;
    const fxRates = liveFxRates || settings.exchangeRates;
    const fxRate = fxRates[currency] || 1;

    return activeBaseVehicles
      .filter((v) => {
        if (
          filters.make !== 'ALL' &&
          v.make.toLowerCase() !== filters.make.toLowerCase()
        )
          return false;
        if (filters.model !== 'ALL' && v.model.toLowerCase() !== filters.model.toLowerCase())
          return false;
        if (sourceMode === 'curated') {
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
        const effectiveGrade =
          filters.minGrade && filters.minGrade !== 'ALL'
            ? filters.minGrade
            : filters.highGradeOnly
              ? '4.5'
              : 'ALL';
        if (effectiveGrade !== 'ALL') {
          if (!matchesAuctionGrade(v.auctionReport.exteriorGrade, effectiveGrade)) return false;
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
        if (filters.color && filters.color !== 'ALL') {
          if (!matchesExteriorColor(v.exteriorColor, filters.color)) return false;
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
        if (filters.priceMin || filters.priceMax) {
          const priceInCurrency = Math.round(v.fobPriceUsd * fxRate);
          if (!matchesCustomPriceRange(priceInCurrency, filters.priceMin, filters.priceMax)) {
            return false;
          }
        }
        if (filters.priceJpyRange && filters.priceJpyRange !== 'ALL') {
          const approxJpy =
            v.auctionSourceMeta?.rawAvgPriceJpy ||
            v.auctionSourceMeta?.rawStartPriceJpy ||
            Math.round(v.fobPriceUsd * jpyPerUsd);
          if (!matchesPriceJpyRange(approxJpy, filters.priceJpyRange)) return false;
        }
        const qRaw = filters.searchQuery.trim();
        if (qRaw) {
          if (sourceMode === 'curated') {
            const hay = `${v.stockCode} ${v.make} ${v.model} ${v.trim} ${v.chassisCode} ${v.year} ${v.exteriorColor} ${v.originPort} ${v.bodyType} ${v.fuelType}`;
            if (!matchesSearchTokens(hay, qRaw)) return false;
          } else if (sourceMode === 'live_auctions') {
            const isLotParam = /^\d{1,6}$/.test(qRaw);
            const isChassisParam =
              !isLotParam && /^[A-Za-z0-9-]{3,16}$/.test(qRaw) && /\d/.test(qRaw);
            if (!isLotParam && !isChassisParam) {
              const hay = `${v.stockCode} ${v.make} ${v.model} ${v.trim} ${v.chassisCode} ${v.year} ${v.exteriorColor} ${v.originPort} ${v.bodyType} ${v.fuelType} ${v.auctionReport.lotNumber} ${v.auctionSourceMeta?.lotNumber || ''} ${v.auctionSourceMeta?.auctionHouse || ''}`;
              if (!matchesSearchTokens(hay, qRaw)) return false;
            }
          }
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
  }, [
    activeBaseVehicles,
    sourceMode,
    filters,
    sortBy,
    currency,
    liveFxRates,
    settings.exchangeRates,
  ]);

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
    const activeGradeChip =
      filters.minGrade && filters.minGrade !== 'ALL'
        ? filters.minGrade
        : filters.highGradeOnly
          ? '4.5'
          : 'ALL';
    if (activeGradeChip !== 'ALL') {
      chips.push({
        label: activeGradeChip === '5' ? 'Grade 5 / S' : `Grade ${activeGradeChip}+`,
        clear: () => updateFilters({ highGradeOnly: false, minGrade: 'ALL' }),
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
    if (filters.priceMin || filters.priceMax) {
      const minLabel = filters.priceMin
        ? `${Number(filters.priceMin).toLocaleString()} ${currency}`
        : 'Any';
      const maxLabel = filters.priceMax
        ? `${Number(filters.priceMax).toLocaleString()} ${currency}`
        : 'Any';
      chips.push({
        label: `Budget: ${minLabel} – ${maxLabel}`,
        clear: () => updateFilters({ priceMin: '', priceMax: '' }),
      });
    }
    if (filters.color && filters.color !== 'ALL') {
      const colorLabel = filters.color.charAt(0).toUpperCase() + filters.color.slice(1);
      chips.push({
        label: `Color: ${colorLabel}`,
        clear: () => updateFilters({ color: 'ALL' }),
      });
    }
    if (filters.searchQuery.trim()) {
      chips.push({
        label: `"${filters.searchQuery.trim()}"`,
        clear: () => updateFilters({ searchQuery: '' }),
      });
    }
    return chips;
  }, [filters, sourceMode, currency, updateFilters]);

  const jumpToResults = () => {
    const el =
      document.getElementById('catalog-listings-anchor') ||
      document.getElementById('stock-results');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleTriggerFullJapanSearch = () => {
    if (sourceMode !== 'jp_direct_dealers') {
      setSourceMode('jp_direct_dealers');
    }
    setJpDirectFullSearchNonce((n) => n + 1);
    setTimeout(() => {
      jumpToResults();
    }, 60);
  };

  const handleAdvancedSearchSubmit = () => {
    if (sourceMode === 'jp_direct_dealers' || sourceMode === 'dealer_stock') {
      handleTriggerFullJapanSearch();
      return;
    }
    if (sourceMode === 'curated' && filteredVehicles.length === 0) {
      handleTriggerFullJapanSearch();
      return;
    }
    if (sourceMode === 'live_auctions') {
      setLiveRefreshTick((t) => t + 1);
    }
    jumpToResults();
  };

  const isGrade45Active =
    filters.highGradeOnly || filters.minGrade === '4.5' || filters.minGrade === '5';

  const activeNetworkLastSynced =
    sourceMode === 'dealer_stock'
      ? carapisLastSyncedAt || jpDirectLastSyncedAt
      : jpDirectLastSyncedAt || carapisLastSyncedAt;

  return (
    <div className={embedded ? 'space-y-6' : 'space-y-6 pb-16'}>
      {/* Compact Yokohama Export Hero (hidden when embedded on unified Home page) */}
      {!embedded && (
        <section className="relative auzio-navy-pattern text-white overflow-hidden border-b border-white/10">
          <div className="relative auzio-container py-10 lg:py-12">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div className="max-w-2xl space-y-3">
                <div className="inline-flex items-center gap-2 auzio-eyebrow text-[#F87171]">
                  <span>YOKOHAMA · NAGOYA · KOBE · OSAKA</span>
                  <span className="text-white/30">|</span>
                  <span>DIRECT JAPAN EXPORT DESK</span>
                </div>

                <h1 className="auzio-h1 text-white">
                  Japanese Used Vehicles Sourced, Inspected &amp; Shipped CIF to Your Port.
                </h1>

                <p className="text-[16px] text-[#CBD5E1] leading-relaxed max-w-xl">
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
                  className="auzio-btn auzio-btn-primary"
                >
                  <Radio className="w-5 h-5" strokeWidth={1.75} />
                  <span>
                    Browse Live Japanese Auctions
                    {isLiveAjes && liveMeta?.ok && liveMeta.totalEstimatedLots > 0 && (
                      <>
                        {' ('}
                        <SmoothCountUp value={liveMeta.totalEstimatedLots} />
                        {')'}
                      </>
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onOpenSourcingWizard}
                  className="auzio-btn auzio-btn-ghost"
                >
                  <Gavel className="w-5 h-5 text-[#F87171]" strokeWidth={1.75} />
                  <span>Submit Sourcing Request</span>
                </button>
                <button
                  type="button"
                  onClick={onNavigateShipping}
                  className="auzio-btn auzio-btn-ghost"
                >
                  <Ship className="w-5 h-5 text-[#F87171]" strokeWidth={1.75} />
                  <span>Shipping Tariffs</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Main Storefront Container */}
      <div className="auzio-container space-y-6">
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
                  sourceMode={sourceMode}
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
              sourceMode={sourceMode}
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
            {/* 4-Tab Inventory Source Switcher + Always-Visible Quick-Filter Pills + Network Banner */}
            <div className="auzio-card-web p-4 sm:p-5 space-y-4">
              {/* Row 1: 4 Distinct Source Tabs */}
              <div
                role="tablist"
                aria-label="Vehicle inventory sources"
                className="flex flex-wrap items-center p-1.5 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] gap-1.5"
              >
                {/* Tab 1: Available Stock */}
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === 'curated'}
                  onClick={() => {
                    setSourceMode('curated');
                    updateFilters({
                      listingType: 'ALL',
                      todaysOfferOnly: false,
                      physicalStockOnly: false,
                    });
                  }}
                  className={`inline-flex items-center gap-2 px-3.5 h-10 text-[13px] font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    sourceMode === 'curated'
                      ? 'bg-[#0B1B33] text-white shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A] hover:bg-white/80'
                  }`}
                >
                  <span>Available Stock</span>
                  <span
                    className={`tabular-nums text-[11.5px] px-2 py-0.5 rounded-full font-bold ${
                      sourceMode === 'curated'
                        ? 'bg-[#C8102E] text-white'
                        : 'bg-white text-[#0F172A] border border-[#E2E8F0]'
                    }`}
                  >
                    <SmoothCountUp value={visibleCuratedVehicles.length} durationMs={750} />
                  </span>
                </button>

                {/* Tab 2: Live Auctions */}
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === 'live_auctions'}
                  onClick={() => {
                    setSourceMode('live_auctions');
                    setLivePage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 h-10 text-[13px] font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    sourceMode === 'live_auctions'
                      ? 'bg-[#0B1B33] text-white shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A] hover:bg-white/80'
                  }`}
                >
                  {isAuthenticated ? (
                    <Radio className="w-4 h-4 text-[#C8102E] shrink-0" strokeWidth={1.75} />
                  ) : (
                    <Lock className="w-4 h-4 text-[#C8102E] shrink-0" strokeWidth={1.75} />
                  )}
                  <span>Live Auctions</span>
                  {liveMeta?.totalEstimatedLots && liveMeta.totalEstimatedLots > 0 ? (
                    <span
                      className={`tabular-nums text-[11.5px] px-2 py-0.5 rounded-full font-bold ${
                        sourceMode === 'live_auctions'
                          ? 'bg-[#C8102E] text-white'
                          : 'bg-[#FEF2F2] text-[#C8102E] border border-[#FECACA]'
                      }`}
                    >
                      <SmoothCountUp value={liveMeta.totalEstimatedLots} durationMs={1150} />
                    </span>
                  ) : null}
                </button>

                {/* Tab 3: Goo-net & CarSensor */}
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === 'dealer_stock'}
                  onClick={() => setSourceMode('dealer_stock')}
                  className={`inline-flex items-center gap-1.5 px-3.5 h-10 text-[13px] font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    sourceMode === 'dealer_stock'
                      ? 'bg-[#0B1B33] text-white shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A] hover:bg-white/80'
                  }`}
                >
                  <Building2 className="w-4 h-4 text-[#C8102E] shrink-0" strokeWidth={1.75} />
                  <span>Goo-net &amp; CarSensor</span>
                  {carapisAvailableCount > 0 && (
                    <span
                      className={`tabular-nums text-[11.5px] px-2 py-0.5 rounded-full font-bold ${
                        sourceMode === 'dealer_stock'
                          ? 'bg-[#C8102E] text-white'
                          : 'bg-[#FEF2F2] text-[#C8102E] border border-[#FECACA]'
                      }`}
                    >
                      <SmoothCountUp value={carapisAvailableCount} durationMs={950} />
                    </span>
                  )}
                </button>

                {/* Tab 4: JP Direct Dealers */}
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === 'jp_direct_dealers'}
                  onClick={() => setSourceMode('jp_direct_dealers')}
                  className={`inline-flex items-center gap-1.5 px-3.5 h-10 text-[13px] font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    sourceMode === 'jp_direct_dealers'
                      ? 'bg-[#0B1B33] text-white shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A] hover:bg-white/80'
                  }`}
                >
                  <Globe2 className="w-4 h-4 text-[#C8102E] shrink-0" strokeWidth={1.75} />
                  <span>JP Direct Dealers</span>
                  {jpDirectAvailableCount > 0 && (
                    <span
                      className={`tabular-nums text-[11.5px] px-2 py-0.5 rounded-full font-bold ${
                        sourceMode === 'jp_direct_dealers'
                          ? 'bg-[#C8102E] text-white'
                          : 'bg-[#FEF2F2] text-[#C8102E] border border-[#FECACA]'
                      }`}
                    >
                      <SmoothCountUp value={jpDirectAvailableCount} durationMs={1050} />
                    </span>
                  )}
                </button>
              </div>

              {/* Row 2: Always-Visible Quick-Filter Pills + Optional Japan Departure Ports */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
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
                    className={`inline-flex items-center gap-1.5 px-3.5 h-9 text-[12.5px] font-semibold rounded-full border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      sourceMode === 'curated' && filters.listingType === 'auzio_stock'
                        ? 'bg-[#15803D] text-white border-[#15803D] shadow-xs'
                        : 'bg-white text-[#0F172A] border-[#CBD5E1] hover:border-[#0B1B33]'
                    }`}
                  >
                    <ShieldCheck
                      className={`w-3.5 h-3.5 shrink-0 ${
                        sourceMode === 'curated' && filters.listingType === 'auzio_stock'
                          ? 'text-white'
                          : 'text-[#15803D]'
                      }`}
                      strokeWidth={2}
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
                    className={`inline-flex items-center gap-1.5 px-3.5 h-9 text-[12.5px] font-semibold rounded-full border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      sourceMode === 'curated' && filters.todaysOfferOnly
                        ? 'bg-[#C8102E] text-white border-[#C8102E] shadow-xs'
                        : 'bg-white text-[#0F172A] border-[#CBD5E1] hover:border-[#C8102E]'
                    }`}
                  >
                    <Sparkles
                      className={`w-3.5 h-3.5 shrink-0 ${
                        sourceMode === 'curated' && filters.todaysOfferOnly
                          ? 'text-white'
                          : 'text-[#C8102E]'
                      }`}
                      strokeWidth={2}
                    />
                    <span>Today&apos;s Offers</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updateFilters({
                        highGradeOnly: !isGrade45Active,
                        minGrade: isGrade45Active ? 'ALL' : '4.5',
                      })
                    }
                    className={`inline-flex items-center gap-1.5 px-3.5 h-9 text-[12.5px] font-semibold rounded-full border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isGrade45Active
                        ? 'bg-[#0B1B33] text-white border-[#0B1B33] shadow-xs'
                        : 'bg-white text-[#0F172A] border-[#CBD5E1] hover:border-[#0B1B33]'
                    }`}
                  >
                    <Award
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isGrade45Active ? 'text-[#F87171]' : 'text-[#0B1B33]'
                      }`}
                      strokeWidth={2}
                    />
                    <span>Grade 4.5+</span>
                  </button>
                </div>

                {/* Compact Japan Departure Port Selector (when browsing Available Stock or Live Auctions) */}
                {sourceMode !== 'dealer_stock' && sourceMode !== 'jp_direct_dealers' && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#64748B] mr-0.5">
                      <MapPin className="w-3.5 h-3.5 text-[#C8102E]" strokeWidth={1.75} />
                      <span>Port:</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => updateFilters({ originPort: 'ALL' })}
                      className={`px-2.5 h-7 rounded-full border text-[11.5px] font-semibold cursor-pointer whitespace-nowrap ${
                        filters.originPort === 'ALL'
                          ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                          : 'bg-[#F8FAFC] text-[#334155] border-[#E2E8F0] hover:border-[#0B1B33]'
                      }`}
                    >
                      All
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
                        className={`px-2.5 h-7 rounded-full border text-[11.5px] font-semibold cursor-pointer whitespace-nowrap ${
                          filters.originPort === port
                            ? 'bg-[#C8102E] text-white border-[#C8102E]'
                            : 'bg-[#F8FAFC] text-[#334155] border-[#E2E8F0] hover:border-[#0B1B33]'
                        }`}
                      >
                        {port}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Sleek Navy JAPAN DIRECT STOCK NETWORK Banner (when JP Direct Dealers or Goo-net & CarSensor is active) */}
              {(sourceMode === 'jp_direct_dealers' || sourceMode === 'dealer_stock') && (
                <div className="relative overflow-hidden rounded-xl bg-gradient-to-r from-[#0B1B33] via-[#0F2547] to-[#132E57] text-white p-5 border border-[#1E3A5F] shadow-sm">
                  <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1.5 max-w-2xl">
                      <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-[#FCA5A5]">
                        <span className="relative flex h-2 w-2">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
                        </span>
                        <Globe2 className="w-3.5 h-3.5" strokeWidth={2} />
                        <span>JAPAN DIRECT STOCK NETWORK</span>
                      </div>

                      <h2 className="text-[19px] sm:text-[21px] font-bold tracking-tight text-white">
                        Cars We Can Source From Japan
                      </h2>

                      <p className="text-[13px] text-[#CBD5E1] leading-relaxed">
                        {sourceMode === 'jp_direct_dealers' ? (
                          <>
                            Browse instant cached inventory or query{' '}
                            <strong className="text-white tabular-nums">
                              {(jpDirectAvailableCount || jpDirectCachedCount).toLocaleString()}
                            </strong>{' '}
                            live Japanese dealer vehicles nationwide.
                          </>
                        ) : (
                          <>
                            Browsing{' '}
                            <strong className="text-white tabular-nums">
                              {carapisAvailableCount.toLocaleString()}
                            </strong>{' '}
                            live Goo-net &amp; CarSensor portal vehicles, backed by{' '}
                            <strong className="text-white tabular-nums">
                              {(jpDirectAvailableCount || carapisAvailableCount).toLocaleString()}
                            </strong>{' '}
                            total Japan Direct Network listings.
                          </>
                        )}{' '}
                        Estimated landed pricing in{' '}
                        <strong className="text-white">
                          {currency} / JPY
                        </strong>{' '}
                        to{' '}
                        <strong className="text-white">
                          {activePort.name}, {activePort.country}
                        </strong>
                        .
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-2.5 shrink-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[#CBD5E1] tabular-nums">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 border border-white/15 text-white font-semibold">
                          <span>
                            {sourceMode === 'jp_direct_dealers'
                              ? `${(jpDirectAvailableCount || jpDirectCachedCount).toLocaleString()} Live JP Vehicles`
                              : `${carapisAvailableCount.toLocaleString()} Portal Listings`}
                          </span>
                        </span>
                        <span className="text-[#CBD5E1]">
                          Synced:{' '}
                          <strong className="text-white font-medium">
                            {activeNetworkLastSynced
                              ? formatDateTime(activeNetworkLastSynced)
                              : 'Live Feed Ready'}
                          </strong>
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={handleTriggerFullJapanSearch}
                        disabled={jpDirectLiveSearching}
                        className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#C8102E] hover:bg-[#A30D25] text-white text-[13px] font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-65"
                      >
                        {jpDirectLiveSearching ? (
                          <Loader2 className="w-4 h-4 animate-spin shrink-0" strokeWidth={2} />
                        ) : (
                          <Search className="w-4 h-4 shrink-0" strokeWidth={2} />
                        )}
                        <span>Search Full Japan Stock</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Live Auction Source Banner & Filter Controls (shown to logged-in dealers in Live Auctions mode) */}
              {sourceMode === 'live_auctions' && isAuthenticated && (
                <div className="p-4 bg-[#0B1B33] text-white rounded-xl space-y-3 text-[13px] border border-white/10">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 font-semibold text-[#F87171]">
                        <Radio className="w-4 h-4 shrink-0" strokeWidth={1.75} />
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
                          <span className="auzio-badge bg-[#16A34A]/20 text-[#86EFAC] border border-[#16A34A]/40">
                            Full VIP Access
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] text-[#CBD5E1]">
                        {liveTable === 'stats'
                          ? `Historical Japanese auction sold prices converted at ¥${Number(settings.exchangeRates.JPY || 154).toFixed(2)}/USD into ${currency} CIF ${activePort.name}.`
                          : `Live Japanese auction feed from auc.auziotraders.com converted at ¥${Number(settings.exchangeRates.JPY || 154).toFixed(2)}/USD into ${currency} CIF ${activePort.name}.`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {liveSyncedAt && (
                        <span className="text-[12px] tabular-nums text-[#CBD5E1]">
                          Synced {new Date(liveSyncedAt).toLocaleTimeString()}
                          {liveCached ? ' (Cached)' : ' (Live)'}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setLiveRefreshTick((t) => t + 1)}
                        className="inline-flex items-center gap-1.5 px-3 h-9 text-[12px] font-semibold bg-[#13284A] hover:bg-white/15 text-white rounded-lg border border-white/20 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${liveLoading ? 'animate-spin' : ''}`} strokeWidth={1.75} />
                        Refresh
                      </button>
                    </div>
                  </div>

                  {/* Table Toggle (Upcoming Live Auctions vs Sold Statistics) with Real Upstream Totals */}
                  <div className="pt-2.5 border-t border-white/15 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="inline-flex flex-wrap items-center bg-[#13284A] border border-white/15 rounded-lg p-1 gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setLiveTable('main');
                          setLivePage(1);
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold rounded-md transition-colors cursor-pointer ${
                          liveTable === 'main'
                            ? 'bg-[#C8102E] text-white'
                            : 'text-[#CBD5E1] hover:text-white'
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
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-semibold rounded-md transition-colors cursor-pointer ${
                          liveTable === 'stats'
                            ? 'bg-[#C8102E] text-white'
                            : 'text-[#CBD5E1] hover:text-white'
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
                        <span className="text-[12px] text-[#CBD5E1]">Auction House:</span>
                        <select
                          aria-label="Filter by Japanese auction house"
                          value={liveAuctionHouse}
                          onChange={(e) => {
                            setLiveAuctionHouse(e.target.value);
                            setLivePage(1);
                          }}
                          className="px-2.5 h-9 text-[12px] font-medium bg-[#13284A] text-white border border-white/20 rounded-lg focus:outline-none focus:border-[#C8102E] cursor-pointer"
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
                      className="px-2.5 h-10 text-[13px] font-medium bg-[#13284A] text-white border border-white/20 rounded-lg focus:outline-none focus:border-[#C8102E] cursor-pointer"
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
                      className="px-2.5 h-10 text-[13px] font-medium bg-[#13284A] text-white border border-white/20 rounded-lg focus:outline-none focus:border-[#C8102E] disabled:opacity-50 cursor-pointer"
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
                      className="px-2.5 h-10 text-[13px] bg-[#13284A] text-white placeholder:text-[#CBD5E1]/70 border border-white/20 rounded-lg focus:outline-none focus:border-[#C8102E]"
                    />

                    <input
                      type="text"
                      placeholder="Lot # or Chassis (e.g. AAHH40W)"
                      value={filters.searchQuery}
                      onChange={(e) => updateFilters({ searchQuery: e.target.value })}
                      className="px-2.5 h-10 text-[13px] bg-[#13284A] text-white placeholder:text-[#CBD5E1]/70 border border-white/20 rounded-lg focus:outline-none focus:border-[#C8102E]"
                    />

                    <button
                      type="button"
                      onClick={resetFilters}
                      className="px-3 h-10 text-[13px] font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-lg cursor-pointer"
                    >
                      Reset Filters
                    </button>
                  </div>

                  {/* Honest VIP Unlock Notice when auc.auziotraders.com guest mode hides locked rows */}
                  {!isLiveAjes && liveGuestLockedRows > 0 && (
                    <div className="px-3.5 py-2.5 rounded-lg bg-[#D97706]/15 border border-[#D97706]/35 text-[#FEF3C7] text-[12px] leading-relaxed">
                      <strong>Guest Preview Mode on auc.auziotraders.com:</strong>{' '}
                      {liveRawUpstreamMatches.toLocaleString()}{' '}
                      {liveTable === 'stats' ? 'sold records' : 'live auction vehicles'} match this
                      search, with {filteredVehicles.length} unlocked on page {livePage} (
                      {liveGuestLockedRows} VIP-only rows hidden by auc.auziotraders.com). To unlock
                      100% of every page, add your <span className="px-1 bg-black/25 rounded font-semibold">AUC_USERNAME</span> &amp;{' '}
                      <span className="px-1 bg-black/25 rounded font-semibold">AUC_PASSWORD</span> (your
                      auc.auziotraders.com VIP login) or valid{' '}
                      <span className="px-1 bg-black/25 rounded font-semibold">AJES_API_CODE</span> in Server
                      Secrets.
                    </div>
                  )}
                </div>
              )}

              {/* Active Results Summary & Chips (hidden in Dealer Stock & JP Direct Dealers modes) */}
              {sourceMode !== 'dealer_stock' && sourceMode !== 'jp_direct_dealers' && (
                <>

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

            {/* Advanced Car Search Filter (controls all 4 inventory tabs — always-open 2-row grid) */}
            <AdvancedCarSearchFilter
              filters={filters}
              sourceMode={sourceMode}
              currency={currency}
              sortBy={sortBy}
              makeCounts={makeCounts}
              availableModels={availableModels}
              countsVerified={countsVerified}
              isSearchingLive={jpDirectLiveSearching}
              onChange={updateFilters}
              onSortChange={setSortBy}
              onReset={resetFilters}
              onSearchSubmit={handleAdvancedSearchSubmit}
            />

            {/* Anchor for smooth SEARCH scroll */}
            <div id="catalog-listings-anchor" className="scroll-mt-24" />

            {/* Dedicated Goo-net & CarSensor (Carapis Multi-Dealer) Storefront */}
            {sourceMode === 'dealer_stock' ? (
              <CarapisDealerStock
                currency={currency}
                settings={settings}
                liveFxRates={liveFxRates}
                jpyFxRates={jpyFxRates}
                selectedPortId={selectedPortId}
                canViewDealerPrices={isAuthenticated}
                userProfile={userProfile}
                externalFilters={filters}
                externalSortBy={sortBy}
                resetNonce={resetNonce}
                onExternalFilterChange={updateFilters}
                onResetAllFilters={resetFilters}
                onOpenLogin={(mode) => onOpenLogin?.(mode || 'login')}
                onInquirySubmitted={onDealerInquirySubmitted}
                onCountLoaded={setCarapisAvailableCount}
                onMetaLoaded={(meta) => {
                  setCarapisAvailableCount(meta.totalCached);
                  setCarapisLastSyncedAt(meta.lastSyncedAt);
                }}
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
                externalSortBy={sortBy}
                fullSearchNonce={jpDirectFullSearchNonce}
                hideExternalChrome={true}
                resetNonce={resetNonce}
                onResetAllFilters={resetFilters}
                onOpenLogin={(mode) => onOpenLogin?.(mode || 'login')}
                onInquirySubmitted={onDealerInquirySubmitted}
                onCountLoaded={(totalAvailable, totalCached) => {
                  setJpDirectAvailableCount(totalAvailable || totalCached);
                  setJpDirectCachedCount(totalCached);
                }}
                onMetaLoaded={(meta) => {
                  setJpDirectAvailableCount(meta.totalAvailableCount || meta.totalCached);
                  setJpDirectCachedCount(meta.totalCached);
                  setJpDirectLastSyncedAt(meta.lastSyncedAt);
                }}
                onLiveSearchingChange={setJpDirectLiveSearching}
                onCatalogSummary={setJpDirectSummary}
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

            {/* Shimmer Loading Skeletons (Live Auctions Mode) */}
            {sourceMode === 'live_auctions' && liveLoading ? (
              <CardSkeletonGrid count={6} />
            ) : filteredVehicles.length === 0 ? (
              <div className="auzio-card-web p-10 text-center space-y-4">
                <div className="auzio-h3 text-[#111827]">
                  No {sourceMode === 'live_auctions' ? 'live auction lots' : 'immediate yard stock'}{' '}
                  match {filters.make !== 'ALL' ? `${filters.make} ` : ''}
                  {filters.bodyType !== 'ALL' ? `${filters.bodyType} ` : ''}
                  with your current filters
                </div>
                <p className="text-[14px] text-[#6B7280] max-w-lg mx-auto leading-relaxed">
                  Our Yokohama buyers source directly from 120+ Japanese auto auctions (USS, TAA,
                  CAA, HAA) daily. Submit a Guided Sourcing Request with your Maximum Bid Ceiling
                  and we will shortlist matching units with translated inspection sheets.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="auzio-btn auzio-btn-secondary h-10 text-[13px]"
                  >
                    <RotateCcw className="w-4 h-4" strokeWidth={1.75} />
                    <span>Reset Filters</span>
                  </button>
                  {sourceMode === 'curated' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSourceMode('live_auctions');
                        setLivePage(1);
                      }}
                      className="auzio-btn auzio-btn-danger h-10 text-[13px]"
                    >
                      <Radio className="w-4 h-4" strokeWidth={1.75} />
                      <span>Search Live Auctions Instead</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenSourcingWizard}
                    className="auzio-btn auzio-btn-primary h-10 text-[13px]"
                  >
                    <span>
                      Request Custom Auction Sourcing
                      {filters.make !== 'ALL' ? ` for ${filters.make}` : ''}
                    </span>
                    <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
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
                        className="auzio-card-web auzio-card-hover overflow-hidden flex flex-col h-full"
                      >
                        {/* 16:10 Rounded-Top Image with Auction Lot & Grade Badges */}
                        <div className="relative aspect-[16/10] bg-slate-100 overflow-hidden shrink-0">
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

                          {isLiveFeed && vehicle.auctionSourceMeta?.lotNumber && (
                            <div className="absolute top-3 left-3 auzio-badge bg-[#0F172A]/90 text-white tabular-nums">
                              LOT #{vehicle.auctionSourceMeta.lotNumber}
                            </div>
                          )}

                          <div className="absolute top-3 right-3 auzio-badge bg-white/95 text-[#0F172A] border border-slate-200 tabular-nums">
                            Grade {vehicle.auctionReport.exteriorGrade}/
                            {vehicle.auctionReport.interiorGrade}
                          </div>

                          {isLiveFeed && vehicle.auctionSourceMeta?.auctionDate && (
                            <div className="absolute bottom-3 left-3 auzio-badge bg-[#0F172A]/90 text-white tabular-nums">
                              {vehicle.auctionSourceMeta.auctionHouse} ·{' '}
                              {vehicle.auctionSourceMeta.auctionDate}
                            </div>
                          )}

                          {isLiveFeed && vehicle.auctionSourceMeta?.auctionStatus && (
                            <div
                              className={`absolute bottom-3 right-3 auzio-badge uppercase ${
                                vehicle.auctionSourceMeta.auctionStatus.toLowerCase() === 'sold'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-[#0F172A]/90 text-white'
                              }`}
                            >
                              {vehicle.auctionSourceMeta.auctionStatus}
                            </div>
                          )}

                          {!isLiveFeed && vehicle.status !== 'available' && (
                            <div className="absolute bottom-3 left-3 auzio-badge bg-[#DC2626] text-white uppercase">
                              {vehicle.status}
                            </div>
                          )}
                        </div>

                        {/* Card Body */}
                        <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                          <div className="space-y-2">
                            <div
                              className={`text-[12px] font-semibold flex items-center justify-between gap-1.5 ${
                                isSoldStat
                                  ? 'text-slate-500'
                                  : isAuction
                                    ? 'text-[#DC2626]'
                                    : listingKey === 'partner_stock'
                                      ? 'text-blue-600'
                                      : 'text-emerald-600'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 min-w-0">
                                {isAuction && !isSoldStat && (
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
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
                                    className="text-slate-500 hover:text-[#DC2626] shrink-0"
                                  >
                                    <ExternalLink className="w-4 h-4" strokeWidth={1.75} />
                                  </a>
                                )}
                            </div>

                            <div>
                              <button
                                type="button"
                                onClick={() => onSelectVehicle(vehicle)}
                                className="text-left auzio-h3 text-[#0F172A] hover:text-[#DC2626] transition-colors cursor-pointer line-clamp-1"
                              >
                                {vehicle.year} {vehicle.make} {vehicle.model}
                              </button>
                              <div className="text-[13px] text-slate-500 truncate mt-1 tabular-nums">
                                {vehicle.year} ·{' '}
                                {vehicle.mileageKm > 0
                                  ? `${vehicle.mileageKm.toLocaleString()} km`
                                  : 'Sheet Verified'}{' '}
                                · {vehicle.engineCc.toLocaleString()} cc · {vehicle.steering}
                              </div>
                            </div>
                          </div>

                          {/* Pricing Block */}
                          <div className="space-y-2">
                            {isLiveFeed && rawJpy > 0 && (
                              <div className="flex items-baseline justify-between gap-2 text-[12px] px-1">
                                <span className="text-slate-500">
                                  {vehicle.auctionSourceMeta?.priceBasis === 'finish'
                                    ? 'Sold Hammer'
                                    : vehicle.auctionSourceMeta?.priceBasis === 'average'
                                      ? 'Auction Avg'
                                      : 'Auction Start'}
                                </span>
                                <span className="font-semibold text-[#DC2626] tabular-nums text-right">
                                  {formatJpyConverted(rawJpy, currency, settings.exchangeRates)}
                                  {currency !== 'JPY' && (
                                    <span className="font-normal text-slate-500 ml-1">
                                      (¥{rawJpy.toLocaleString()})
                                    </span>
                                  )}
                                </span>
                              </div>
                            )}

                            <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-3 space-y-1">
                              <div className="flex items-center justify-between text-[12px]">
                                <span className="font-semibold text-slate-500">
                                  {cif.rateAvailable ? 'Est. CIF Total' : 'Ocean Shipping'}
                                </span>
                                <span className="text-slate-500 truncate max-w-[50%]">
                                  to {activePort.name}
                                </span>
                              </div>
                              <div className="flex items-baseline justify-between gap-2">
                                {cif.rateAvailable ? (
                                  <div className="text-[20px] font-bold tabular-nums text-[#0F172A]">
                                    {fmt(cif.totalCifUsd)}
                                  </div>
                                ) : (
                                  <div className="text-[14px] font-semibold text-[#0F172A]">
                                    Custom Quote
                                  </div>
                                )}
                                <span className="text-[12px] text-slate-500 tabular-nums">
                                  {isSoldStat
                                    ? 'Ref. FOB'
                                    : vehicle.fobPriceJpy && vehicle.fobPriceJpy > 0
                                      ? `FOB ${formatJpyConverted(vehicle.fobPriceJpy, currency, liveFxRates || settings.exchangeRates)}`
                                      : `FOB ${fmt(vehicle.fobPriceUsd)}`}
                                </span>
                              </div>
                              {ukLandedEst && (
                                <div className="pt-1.5 mt-1 border-t border-slate-200 flex items-baseline justify-between gap-2 text-[12px]">
                                  <span className="text-slate-500">
                                    UK Landed Est. (10% duty, 20% VAT)
                                  </span>
                                  <span className="font-semibold text-[#0F172A] tabular-nums shrink-0">
                                    {fmt(ukLandedEst.totalLandedUsd)}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Card Actions: View (Secondary) + Primary CTA + Heart */}
                          <div className="space-y-2 pt-1">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onSelectVehicle(vehicle)}
                                className="flex-1 auzio-btn auzio-btn-secondary h-10 px-3 text-[13px]"
                              >
                                {isLiveFeed ? 'View Sheet' : 'View'}
                              </button>
                              {!cif.rateAvailable ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onRequestShippingQuote
                                      ? onRequestShippingQuote(vehicle)
                                      : onStartBidRequest(vehicle)
                                  }
                                  className="flex-1 auzio-btn auzio-btn-primary h-10 px-3 text-[13px] whitespace-nowrap"
                                >
                                  Request Quote
                                </button>
                              ) : isAuction ? (
                                <button
                                  type="button"
                                  onClick={() => onStartBidRequest(vehicle)}
                                  className="flex-1 auzio-btn auzio-btn-primary h-10 px-3 text-[13px] whitespace-nowrap"
                                >
                                  Bid / Quote
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onOpenProforma({ vehicle, cif })}
                                  className="flex-1 auzio-btn auzio-btn-primary h-10 px-3 text-[13px] whitespace-nowrap"
                                >
                                  <FileText className="w-4 h-4" strokeWidth={1.75} />
                                  <span>Proforma</span>
                                </button>
                              )}
                              {onToggleSavedVehicle && (
                                <button
                                  type="button"
                                  onClick={() => onToggleSavedVehicle(vehicle.id)}
                                  aria-label={isSaved ? 'Remove from saved cars' : 'Save vehicle'}
                                  className={`w-10 h-10 shrink-0 inline-flex items-center justify-center rounded-[10px] border transition-colors cursor-pointer ${
                                    isSaved
                                      ? 'bg-red-50 text-[#DC2626] border-red-200'
                                      : 'bg-white text-slate-500 border-slate-200 hover:border-[#DC2626] hover:text-[#DC2626]'
                                  }`}
                                >
                                  <Heart
                                    className={`w-4 h-4 ${isSaved ? 'fill-[#DC2626]' : ''}`}
                                    strokeWidth={1.75}
                                  />
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onToggleCompare(vehicle.id)}
                                className={`flex-1 inline-flex items-center justify-center gap-1.5 h-8 text-[12px] font-medium rounded-lg border transition-colors cursor-pointer ${
                                  isCompared
                                    ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                                    : 'bg-[#F7F8FA] text-[#6B7280] border-[#E5E7EB] hover:border-[#0B1B33] hover:text-[#111827]'
                                }`}
                              >
                                <GitCompare className="w-3.5 h-3.5" strokeWidth={1.75} />
                                {isCompared ? 'In Compare' : '+ Compare'}
                              </button>
                              {canImportToFirestore && isLiveFeed && (
                                <button
                                  type="button"
                                  onClick={() => onImportLiveLot(vehicle)}
                                  className="inline-flex items-center gap-1 px-2.5 h-8 text-[12px] font-semibold text-white bg-[#0B1B33] hover:bg-[#13284A] rounded-lg cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5 text-[#F87171]" strokeWidth={1.75} />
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
