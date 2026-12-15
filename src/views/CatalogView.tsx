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
  MessageCircle,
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
import { getPortById } from '../data/ports';
import { EN_COPY } from '../i18n/en';
import { fetchAuctionMeta, searchLiveAuctions } from '../services/auctionFeedService';
import { fetchCachedDealerStock } from '../services/carapisClient';
import { fetchJpDirectCachedListings } from '../services/jpDirectDealersClient';
import {
  EXPORT_MAKES,
  PRICE_TIERS,
  type AuctionMinGradeFilter,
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
import {
  buildVehicleWhatsAppUrl,
  formatDateTime,
  getVehicleFixedPriceJpy,
} from '../utils/formatters';
import type {
  AuctionFeedTable,
  BodyType,
  CatalogSourceMode,
  CifBreakdown,
  CompanySettings,
  CurrencyCode,
  DrivetrainType,
  FuelType,
  JpDirectListing,
  LiveAuctionFeedMode,
  LiveAuctionMetaResponse,
  TransmissionType,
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

function normalizeJpFuel(raw: string): FuelType {
  const s = (raw || '').toLowerCase();
  if (s.includes('hybrid') || s.includes('hv') || s.includes('phev')) return 'Hybrid';
  if (s.includes('diesel')) return 'Diesel';
  if (s.includes('ev') || s.includes('electric')) return 'Electric';
  return 'Petrol';
}

function normalizeJpTransmission(raw: string): TransmissionType {
  const s = (raw || '').toLowerCase();
  if (s.includes('mt') || s.includes('manual')) return 'Manual';
  if (s.includes('cvt')) return 'CVT';
  return 'Automatic';
}

function normalizeJpDrivetrain(raw: string): DrivetrainType {
  const s = (raw || '').toLowerCase();
  if (s.includes('4wd') || s.includes('4x4')) return '4WD';
  if (s.includes('awd')) return 'AWD';
  return '2WD';
}

function normalizeJpBodyType(raw: string): BodyType {
  const s = `${normalizeBodyTypeLabel(raw || '')} ${raw || ''}`.toLowerCase();
  if (s.includes('pickup') || s.includes('truck')) return 'Pickup';
  if (s.includes('sedan')) return 'Sedan';
  if (s.includes('hatch') || s.includes('kei')) return 'Hatchback';
  if (s.includes('van') || s.includes('mpv') || s.includes('minivan')) return 'Van';
  if (s.includes('coupe') || s.includes('sport')) return 'Coupe';
  if (s.includes('wagon') || s.includes('estate')) return 'Wagon';
  return 'SUV';
}

function jpDirectToVehicle(item: JpDirectListing, jpyPerUsd: number): Vehicle {
  const safeRate = jpyPerUsd > 0 ? jpyPerUsd : 154;
  const exactJpy = Math.max(0, Math.round(item.priceJpy || item.totalPriceJpy || 0));
  const fobUsd = exactJpy > 0 ? Math.round(exactJpy / safeRate) : 0;
  return {
    id: `jpdirect-${item.refId}`,
    stockCode: item.refId,
    listingType: 'partner_stock',
    auctionDate: item.cachedAt || '',
    make: item.make || 'Japan Dealer',
    model: item.model || item.title || 'Vehicle',
    trim: item.trim || '',
    year: item.year || new Date().getFullYear(),
    chassisCode: item.chassisCode || item.refId,
    mileageKm: item.mileageKm || 0,
    engineCc: item.engineCc || 0,
    fuelType: normalizeJpFuel(item.fuelType),
    transmission: normalizeJpTransmission(item.transmission),
    drivetrain: normalizeJpDrivetrain(item.drivetrain),
    steering: 'RHD',
    exteriorColor: item.color || 'Verified',
    bodyType: normalizeJpBodyType(item.bodyType),
    originPort: 'Yokohama',
    volumeM3: 15,
    fobPriceUsd: fobUsd,
    fobPriceJpy: exactJpy,
    sellingCurrency: 'JPY',
    status: 'available',
    featured: false,
    images: item.photos && item.photos.length > 0 ? item.photos : [],
    features: item.equipment || [],
    auctionReport: {
      exteriorGrade: item.repairHistory === 'No Repair History' ? '4.5' : '4',
      interiorGrade: 'B',
      auctionHouse: item.sourceLabel || 'JP Direct Dealer',
      lotNumber: item.refId,
      inspectionDate: item.cachedAt ? item.cachedAt.slice(0, 10) : '',
      inspectorNotes: `${item.sourceLabel} · ${item.location || item.prefecture || 'Japan'} · ${item.repairHistory}`,
      mechanicalStatus: {
        engine: 'Verified by JP Dealer',
        transmission: 'Verified by JP Dealer',
        suspension: 'Verified by JP Dealer',
        airConditioning: 'Verified by JP Dealer',
        frame: item.repairHistory || 'Verified',
      },
      panelMarks: {},
    },
  };
}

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
  onStartBidRequest,
  onOpenSourcingWizard,
  onOpenWorkflowStatus,
  onNavigateShipping,
}: CatalogViewProps) {
  const [sourceMode, setSourceModeState] = useState<CatalogSourceMode>(
    externalSourceMode || 'curated'
  );
  // In embedded homepage mode, default to unified 'all' tab showing Auzio Stock + JP Direct + Live Auctions
  const [embeddedAllMode, setEmbeddedAllMode] = useState<boolean>(
    embedded && (!externalSourceMode || externalSourceMode === 'curated')
  );
  const [jpDirectCachedItems, setJpDirectCachedItems] = useState<JpDirectListing[]>([]);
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
      if (externalSourceMode !== 'curated') {
        setEmbeddedAllMode(false);
      }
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
        setJpDirectCachedItems(res.listings || []);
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
      setEmbeddedAllMode(false);
      setSourceMode('curated');
      updateFilters(patch);
    },
    [setSourceMode, updateFilters]
  );

  const handleSelectLiveAuctionsFromSidebar = useCallback(() => {
    setEmbeddedAllMode(false);
    setSourceMode('live_auctions');
    setLivePage(1);
  }, [setSourceMode]);

  const jpyRateForDisplay = liveFxRates?.JPY || settings.exchangeRates.JPY || 152;

  // Publicly browseable curated Firestore vehicles exclude archived units
  const visibleCuratedVehicles = useMemo(
    () => vehicles.filter((v) => v.status !== 'archived'),
    [vehicles]
  );

  // Convert cached JP Direct Dealer listings into Vehicle cards for unified "All Car Options" grid
  const jpDirectAsVehicles = useMemo(
    () => jpDirectCachedItems.slice(0, 48).map((item) => jpDirectToVehicle(item, jpyRateForDisplay)),
    [jpDirectCachedItems, jpyRateForDisplay]
  );

  // Unified list for the embedded "All Car Options" homepage tab (Auzio Stock first, then JP Direct Dealers & loaded live lots)
  const allCombinedVehicles = useMemo(() => {
    const seen = new Set<string>();
    const combined: Vehicle[] = [];
    for (const v of [...visibleCuratedVehicles, ...jpDirectAsVehicles, ...liveItems]) {
      if (!seen.has(v.id)) {
        seen.add(v.id);
        combined.push(v);
      }
    }
    return combined;
  }, [visibleCuratedVehicles, jpDirectAsVehicles, liveItems]);

  // Active source dataset for counts & filtering
  const activeBaseVehicles =
    embedded && embeddedAllMode
      ? allCombinedVehicles
      : sourceMode === 'live_auctions'
        ? liveItems
        : visibleCuratedVehicles;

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
        if (
          filters.model !== 'ALL' &&
          filters.model.trim() !== '' &&
          !`${v.model} ${v.trim}`.toLowerCase().includes(filters.model.trim().toLowerCase())
        )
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
            getVehicleFixedPriceJpy(v, jpyPerUsd) ||
            Math.round(v.fobPriceUsd * jpyPerUsd);
          if (!matchesPriceJpyRange(approxJpy, filters.priceJpyRange)) return false;
        }
        const qRaw = filters.searchQuery.trim();
        if (qRaw) {
          if (sourceMode === 'curated' || (embedded && embeddedAllMode)) {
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
    embedded,
    embeddedAllMode,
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

  // Unified makes across all export brands, yard stock, live auctions, and JP dealers
  const embeddedQuickMakes = useMemo(() => {
    const map = new Map<string, string>();
    const addMake = (name?: string) => {
      const clean = (name || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    };
    for (const mk of EXPORT_MAKES) addMake(mk);
    for (const v of allCombinedVehicles) addMake(v.make);
    if (liveMeta?.makes) {
      for (const m of liveMeta.makes) addMake(m.name);
    }
    if (jpDirectSummary?.makeCounts) {
      for (const mk of Object.keys(jpDirectSummary.makeCounts)) addMake(mk);
    }
    if (dealerStockSummary?.makeCounts) {
      for (const mk of Object.keys(dealerStockSummary.makeCounts)) addMake(mk);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [allCombinedVehicles, liveMeta, jpDirectSummary, dealerStockSummary]);

  // Unified models for the searchable Model datalist (filtered by selected Make when set)
  const embeddedQuickModels = useMemo(() => {
    const map = new Map<string, string>();
    const selectedMakeLower = filters.make !== 'ALL' ? filters.make.toLowerCase() : '';
    const addModel = (modelName?: string) => {
      const clean = (modelName || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    };
    for (const v of allCombinedVehicles) {
      if (selectedMakeLower && v.make.toLowerCase() !== selectedMakeLower) continue;
      addModel(v.model);
    }
    const mergeModelMap = (
      modelsByMake?: Record<string, { name: string; count?: number }[]>
    ) => {
      if (!modelsByMake) return;
      for (const [mk, list] of Object.entries(modelsByMake)) {
        if (selectedMakeLower && mk.toLowerCase() !== selectedMakeLower) continue;
        for (const item of list) addModel(item.name);
      }
    };
    mergeModelMap(liveMeta?.modelsByMake);
    mergeModelMap(jpDirectSummary?.modelsByMake);
    mergeModelMap(dealerStockSummary?.modelsByMake);
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [allCombinedVehicles, filters.make, liveMeta, jpDirectSummary, dealerStockSummary]);

  const hasEmbeddedQuickFilter =
    Boolean(filters.searchQuery.trim()) ||
    filters.make !== 'ALL' ||
    (filters.model !== 'ALL' && Boolean(filters.model.trim())) ||
    (Boolean(filters.minGrade) && filters.minGrade !== 'ALL') ||
    filters.fuel !== 'ALL' ||
    filters.transmission !== 'ALL' ||
    Boolean(filters.yearMin) ||
    Boolean(filters.yearMax) ||
    Boolean(filters.maxMileageKm) ||
    (Boolean(filters.priceJpyRange) && filters.priceJpyRange !== 'ALL');

  const activeEmbeddedTab: 'all' | CatalogSourceMode = embeddedAllMode ? 'all' : sourceMode;

  const totalAllOptionsCount =
    visibleCuratedVehicles.length +
    (jpDirectAvailableCount || jpDirectCachedItems.length) +
    (liveMeta?.totalEstimatedLots || liveItems.length);

  // =========================================================================
  // COMPACT ABOVE-THE-FOLD HOMEPAGE STOREFRONT (embedded === true)
  // =========================================================================
  if (embedded) {
    return (
      <div id="stock-results" className="max-w-7xl mx-auto px-4 sm:px-6 space-y-4">
        {/* Row 1: 4 Prominent Vehicle Source Tabs with Live Counts */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div
            role="tablist"
            aria-label="Vehicle inventory sources"
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            {/* Tab 1: All Car Options */}
            <button
              type="button"
              role="tab"
              aria-selected={activeEmbeddedTab === 'all'}
              onClick={() => {
                setEmbeddedAllMode(true);
                setSourceMode('curated');
                updateFilters({ listingType: 'ALL', physicalStockOnly: false, todaysOfferOnly: false });
              }}
              className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                activeEmbeddedTab === 'all'
                  ? 'bg-[#0F172A] text-white border-[#0F172A]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:text-[#0F172A]'
              }`}
            >
              <span>All Car Options</span>
              <span
                className={`tabular-nums text-[11px] px-1.5 py-0.5 rounded font-semibold ${
                  activeEmbeddedTab === 'all'
                    ? 'bg-white/15 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {totalAllOptionsCount.toLocaleString()}
              </span>
            </button>

            {/* Tab 2: Auzio Physical Stock */}
            <button
              type="button"
              role="tab"
              aria-selected={activeEmbeddedTab === 'curated'}
              onClick={() => {
                setEmbeddedAllMode(false);
                setSourceMode('curated');
                updateFilters({ listingType: 'ALL', physicalStockOnly: false, todaysOfferOnly: false });
              }}
              className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                activeEmbeddedTab === 'curated'
                  ? 'bg-[#0F172A] text-white border-[#0F172A]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:text-[#0F172A]'
              }`}
            >
              <ShieldCheck
                className={`w-3.5 h-3.5 shrink-0 ${
                  activeEmbeddedTab === 'curated' ? 'text-emerald-400' : 'text-emerald-600'
                }`}
                strokeWidth={2}
              />
              <span>Auzio Physical Stock</span>
              <span
                className={`tabular-nums text-[11px] px-1.5 py-0.5 rounded font-semibold ${
                  activeEmbeddedTab === 'curated'
                    ? 'bg-white/15 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {visibleCuratedVehicles.length.toLocaleString()}
              </span>
            </button>

            {/* Tab 3: Live Japanese Auctions */}
            <button
              type="button"
              role="tab"
              aria-selected={activeEmbeddedTab === 'live_auctions'}
              onClick={() => {
                setEmbeddedAllMode(false);
                setSourceMode('live_auctions');
                setLivePage(1);
              }}
              className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                activeEmbeddedTab === 'live_auctions'
                  ? 'bg-[#0F172A] text-white border-[#0F172A]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:text-[#0F172A]'
              }`}
            >
              {isAuthenticated ? (
                <Radio
                  className={`w-3.5 h-3.5 shrink-0 ${
                    activeEmbeddedTab === 'live_auctions' ? 'text-[#F87171]' : 'text-[#DC2626]'
                  }`}
                  strokeWidth={2}
                />
              ) : (
                <Lock
                  className={`w-3.5 h-3.5 shrink-0 ${
                    activeEmbeddedTab === 'live_auctions' ? 'text-[#F87171]' : 'text-[#DC2626]'
                  }`}
                  strokeWidth={2}
                />
              )}
              <span>Live Japanese Auctions</span>
              {(liveMeta?.totalEstimatedLots || liveItems.length) > 0 && (
                <span
                  className={`tabular-nums text-[11px] px-1.5 py-0.5 rounded font-semibold ${
                    activeEmbeddedTab === 'live_auctions'
                      ? 'bg-[#DC2626] text-white'
                      : 'bg-red-50 text-[#DC2626]'
                  }`}
                >
                  {(liveMeta?.totalEstimatedLots || liveItems.length).toLocaleString()}
                </span>
              )}
            </button>

            {/* Tab 4: JP Direct Dealers */}
            <button
              type="button"
              role="tab"
              aria-selected={activeEmbeddedTab === 'jp_direct_dealers'}
              onClick={() => {
                setEmbeddedAllMode(false);
                setSourceMode('jp_direct_dealers');
              }}
              className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                activeEmbeddedTab === 'jp_direct_dealers'
                  ? 'bg-[#0F172A] text-white border-[#0F172A]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:text-[#0F172A]'
              }`}
            >
              <Globe2
                className={`w-3.5 h-3.5 shrink-0 ${
                  activeEmbeddedTab === 'jp_direct_dealers' ? 'text-sky-300' : 'text-slate-500'
                }`}
                strokeWidth={2}
              />
              <span>JP Direct Dealers</span>
              {(jpDirectAvailableCount || jpDirectCachedItems.length) > 0 && (
                <span
                  className={`tabular-nums text-[11px] px-1.5 py-0.5 rounded font-semibold ${
                    activeEmbeddedTab === 'jp_direct_dealers'
                      ? 'bg-white/15 text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {(jpDirectAvailableCount || jpDirectCachedItems.length).toLocaleString()}
                </span>
              )}
            </button>
          </div>

          {/* Secondary Dealer Portal Switch (Goo-net & CarSensor) */}
          {carapisAvailableCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setEmbeddedAllMode(false);
                setSourceMode('dealer_stock');
              }}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                activeEmbeddedTab === 'dealer_stock'
                  ? 'bg-[#0F172A] text-white border-[#0F172A]'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:text-[#0F172A] hover:bg-slate-100'
              }`}
            >
              <Building2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              <span>Goo-net &amp; CarSensor</span>
              <span className="tabular-nums text-[11px] opacity-80">
                ({carapisAvailableCount.toLocaleString()})
              </span>
            </button>
          )}
        </div>

        {/* Row 2: Comprehensive Multi-Criteria Search Filter Bar (All Makes, Models, Years, Grade, Fuel, Transmission, Mileage, JPY Range) */}
        <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-2.5 space-y-2">
          {/* Sub-row 1: Universal Search, Make, Model, Auction Grade, Destination Port, Reset */}
          <div className="flex flex-wrap lg:flex-nowrap items-center gap-2">
            <div className="relative flex-1 min-w-[210px]">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.75}
              />
              <input
                type="text"
                value={filters.searchQuery}
                onChange={(e) => updateFilters({ searchQuery: e.target.value })}
                placeholder="Search any car, make, model, chassis, lot #..."
                aria-label="Search any car, make, model, chassis, or lot number"
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-white border border-slate-200 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0F172A]"
              />
            </div>

            <select
              aria-label="Filter by Make"
              value={filters.make}
              onChange={(e) => updateFilters({ make: e.target.value, model: 'ALL' })}
              className="h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-sm text-[#0F172A] focus:outline-none focus:border-[#0F172A] cursor-pointer min-w-[130px]"
            >
              <option value="ALL">All Makes</option>
              {embeddedQuickMakes.map((mk) => (
                <option key={mk} value={mk}>
                  {mk}
                </option>
              ))}
            </select>

            <div className="relative min-w-[140px] flex-1 lg:flex-none lg:w-44">
              <input
                type="text"
                list="embedded-catalog-models"
                aria-label="Filter by Model"
                value={filters.model === 'ALL' ? '' : filters.model}
                onChange={(e) =>
                  updateFilters({
                    model: e.target.value.trim() ? e.target.value : 'ALL',
                  })
                }
                placeholder="Any Model (e.g. Prius)"
                className="w-full h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0F172A]"
              />
              <datalist id="embedded-catalog-models">
                {embeddedQuickModels.map((mod) => (
                  <option key={mod} value={mod} />
                ))}
              </datalist>
            </div>

            <select
              aria-label="Filter by Auction Grade"
              value={filters.minGrade || 'ALL'}
              onChange={(e) => {
                const val = e.target.value as AuctionMinGradeFilter;
                updateFilters({
                  minGrade: val,
                  highGradeOnly: val === '4.5' || val === '5',
                });
              }}
              className="h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-sm text-[#0F172A] focus:outline-none focus:border-[#0F172A] cursor-pointer min-w-[130px]"
            >
              <option value="ALL">Any Grade</option>
              <option value="5">Grade 5 / S</option>
              <option value="4.5">Grade 4.5+</option>
              <option value="4">Grade 4+</option>
              <option value="3.5">Grade 3.5+</option>
            </select>

            <button
              type="button"
              onClick={onNavigateShipping}
              title="Change destination port"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white border border-slate-200 hover:border-slate-300 text-xs font-medium text-slate-700 cursor-pointer whitespace-nowrap shrink-0"
            >
              <MapPin className="w-3.5 h-3.5 text-[#DC2626] shrink-0" strokeWidth={2} />
              <span>Port: {activePort.name}</span>
            </button>

            {hasEmbeddedQuickFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 h-9 px-2.5 rounded-lg bg-white border border-slate-200 hover:border-slate-300 text-xs font-semibold text-slate-600 hover:text-[#0F172A] cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={2} />
                <span>Reset</span>
              </button>
            )}
          </div>

          {/* Sub-row 2: Fuel Type, Transmission, Year Range (Min/Max), Max Mileage (km), Price Range (JPY) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            <select
              aria-label="Filter by Fuel Type"
              value={filters.fuel}
              onChange={(e) => updateFilters({ fuel: e.target.value })}
              className="h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-xs sm:text-sm text-[#0F172A] focus:outline-none focus:border-[#0F172A] cursor-pointer"
            >
              <option value="ALL">All Fuel Types</option>
              <option value="Petrol">Petrol</option>
              <option value="Hybrid">Hybrid</option>
              <option value="Diesel">Diesel</option>
              <option value="Electric">Electric (EV)</option>
            </select>

            <select
              aria-label="Filter by Transmission"
              value={filters.transmission}
              onChange={(e) => updateFilters({ transmission: e.target.value })}
              className="h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-xs sm:text-sm text-[#0F172A] focus:outline-none focus:border-[#0F172A] cursor-pointer"
            >
              <option value="ALL">All Transmissions</option>
              <option value="Automatic">Automatic</option>
              <option value="CVT">CVT</option>
              <option value="Manual">Manual</option>
            </select>

            <input
              type="number"
              min={1980}
              max={2027}
              step="1"
              aria-label="Minimum Year"
              value={filters.yearMin}
              onChange={(e) => updateFilters({ yearMin: e.target.value })}
              placeholder="Min Year (e.g. 2015)"
              className="h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-xs sm:text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0F172A] tabular-nums"
            />

            <input
              type="number"
              min={1980}
              max={2027}
              step="1"
              aria-label="Maximum Year"
              value={filters.yearMax}
              onChange={(e) => updateFilters({ yearMax: e.target.value })}
              placeholder="Max Year (e.g. 2026)"
              className="h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-xs sm:text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0F172A] tabular-nums"
            />

            <select
              aria-label="Filter by Max Mileage (km)"
              value={filters.maxMileageKm}
              onChange={(e) => updateFilters({ maxMileageKm: e.target.value })}
              className="h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-xs sm:text-sm text-[#0F172A] focus:outline-none focus:border-[#0F172A] cursor-pointer tabular-nums"
            >
              <option value="">Any Mileage (km)</option>
              <option value="30000">Up to 30,000 km</option>
              <option value="50000">Up to 50,000 km</option>
              <option value="80000">Up to 80,000 km</option>
              <option value="100000">Up to 100,000 km</option>
              <option value="150000">Up to 150,000 km</option>
              <option value="200000">Up to 200,000 km</option>
            </select>

            <select
              aria-label="Filter by Price Range (JPY)"
              value={filters.priceJpyRange || 'ALL'}
              onChange={(e) =>
                updateFilters({
                  priceJpyRange: e.target.value as CatalogFilterState['priceJpyRange'],
                })
              }
              className="h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-xs sm:text-sm text-[#0F172A] focus:outline-none focus:border-[#0F172A] cursor-pointer tabular-nums"
            >
              <option value="ALL">All JPY Ranges</option>
              <option value="under_1m">Under ¥1,000,000</option>
              <option value="1m_2m">¥1,000,000 – ¥2,000,000</option>
              <option value="2m_3_5m">¥2,000,000 – ¥3,500,000</option>
              <option value="3_5m_5m">¥3,500,000 – ¥5,000,000</option>
              <option value="over_5m">Over ¥5,000,000</option>
            </select>
          </div>
        </div>

        <div id="catalog-listings-anchor" className="scroll-mt-20" />

        {/* Row 3: Active Tab Content */}
        {activeEmbeddedTab === 'dealer_stock' ? (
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
        ) : activeEmbeddedTab === 'jp_direct_dealers' ? (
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
        ) : activeEmbeddedTab === 'live_auctions' && !isAuthenticated ? (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 text-center space-y-3">
            <div className="w-10 h-10 rounded-lg bg-[#0F172A] text-white flex items-center justify-center mx-auto">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-1 max-w-lg mx-auto">
              <h3 className="text-base font-semibold text-[#0F172A]">
                Sign in to Browse Live Japanese Auctions
              </h3>
              <p className="text-sm text-slate-600">
                Live USS, TAA, CAA &amp; HAA auction lanes are restricted to registered dealers and staff.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onOpenLogin?.('login')}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Log in to View Live Auctions</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEmbeddedAllMode(false);
                  setSourceMode('jp_direct_dealers');
                }}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <Globe2 className="w-3.5 h-3.5" />
                <span>Browse JP Direct Dealers</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Compact Live Auction Controls Strip (only when Live Japanese Auctions tab is active) */}
            {activeEmbeddedTab === 'live_auctions' && isAuthenticated && (
              <div className="bg-[#0F172A] text-white rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setLiveTable('main');
                      setLivePage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      liveTable === 'main'
                        ? 'bg-[#DC2626] text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Upcoming Live Lots
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLiveTable('stats');
                      setLivePage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                      liveTable === 'stats'
                        ? 'bg-[#DC2626] text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Sold Price Stats
                  </button>
                  {liveMeta?.auctions && liveMeta.auctions.length > 0 && (
                    <select
                      aria-label="Filter by Japanese auction house"
                      value={liveAuctionHouse}
                      onChange={(e) => {
                        setLiveAuctionHouse(e.target.value);
                        setLivePage(1);
                      }}
                      className="h-7 px-2 rounded bg-white/10 border border-white/20 text-white text-xs cursor-pointer"
                    >
                      <option value="ALL" className="text-[#0F172A]">
                        All Auction Houses ({liveMeta.auctions.length})
                      </option>
                      {liveMeta.auctions.slice(0, 60).map((house) => (
                        <option key={house.name} value={house.name} className="text-[#0F172A]">
                          {house.name} ({house.count.toLocaleString()})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setLiveRefreshTick((t) => t + 1)}
                  className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded bg-white/10 hover:bg-white/20 text-white font-semibold cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${liveLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
            )}

            {activeEmbeddedTab === 'live_auctions' && liveError && !liveLoading && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs text-red-900">
                <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0" />
                <span>{liveError}</span>
              </div>
            )}

            {/* High-Density 3-to-4 Column Vehicle Grid */}
            {activeEmbeddedTab === 'live_auctions' && liveLoading ? (
              <CardSkeletonGrid count={8} />
            ) : filteredVehicles.length === 0 ? (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-8 text-center space-y-3">
                <div className="text-base font-semibold text-[#0F172A]">
                  No vehicles match your current filters
                </div>
                <p className="text-sm text-slate-600 max-w-md mx-auto">
                  Reset your filters or request custom sourcing directly from Japanese auctions and dealers.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Filters</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenSourcingWizard}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold cursor-pointer"
                  >
                    <span>Request a Vehicle</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                  {filteredVehicles.map((vehicle) => {
                    const isSaved = savedVehicleIds.includes(vehicle.id);
                    const isLiveFeed = Boolean(vehicle.auctionSourceMeta);
                    const isJpDealer =
                      vehicle.id.startsWith('jpdirect-') || vehicle.listingType === 'partner_stock';
                    const sourceBadgeLabel = isLiveFeed
                      ? 'Live Auction'
                      : isJpDealer
                        ? 'JP Dealer'
                        : 'Yard Stock';
                    const sourceBadgeStyle = isLiveFeed
                      ? 'bg-[#0F172A]/90 text-white'
                      : isJpDealer
                        ? 'bg-sky-900/90 text-white'
                        : 'bg-emerald-700/90 text-white';
                    const auctionStartJpy = vehicle.auctionSourceMeta?.rawStartPriceJpy || 0;
                    const auctionAvgJpy = vehicle.auctionSourceMeta?.rawAvgPriceJpy || 0;
                    const showAuctionPrices =
                      isLiveFeed && (auctionStartJpy > 0 || auctionAvgJpy > 0);
                    const stockOrLotCode = vehicle.auctionSourceMeta?.lotNumber
                      ? `Lot #${vehicle.auctionSourceMeta.lotNumber}`
                      : vehicle.stockCode;
                    const whatsappHref = buildVehicleWhatsAppUrl({
                      whatsappPhone: settings.whatsappPhone,
                      whatsappNumber: settings.whatsappNumber,
                      year: vehicle.year,
                      make: vehicle.make,
                      model: vehicle.model,
                      stockOrLotCode,
                    });
                    const gradeLabel = vehicle.auctionReport?.exteriorGrade
                      ? `Grade ${vehicle.auctionReport.exteriorGrade}`
                      : 'Verified';

                    return (
                      <article
                        key={vehicle.id}
                        className="bg-white border border-slate-200 rounded-xl shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 overflow-hidden flex flex-col"
                      >
                        {/* 16:10 Clean Photo */}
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

                          <span
                            className={`absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md text-[11px] font-semibold tracking-wide ${sourceBadgeStyle}`}
                          >
                            {sourceBadgeLabel}
                          </span>

                          <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-white/95 text-[#0F172A] border border-slate-200 tabular-nums">
                            {gradeLabel}
                          </span>

                          {!isLiveFeed && vehicle.status !== 'available' && (
                            <span className="absolute bottom-2.5 left-2.5 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-[#DC2626] text-white">
                              {vehicle.status}
                            </span>
                          )}
                        </div>

                        {/* Compact Card Body */}
                        <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                          <div>
                            <button
                              type="button"
                              onClick={() => onSelectVehicle(vehicle)}
                              className="text-left text-[15px] font-semibold text-[#0F172A] hover:text-[#DC2626] transition-colors cursor-pointer line-clamp-1 w-full"
                            >
                              {vehicle.year} {vehicle.make} {vehicle.model}
                            </button>
                            <div className="text-xs text-slate-500 mt-1 truncate tabular-nums">
                              {vehicle.mileageKm > 0
                                ? `${vehicle.mileageKm.toLocaleString()} km`
                                : 'Sheet Verified'}{' '}
                              · {vehicle.transmission} · {gradeLabel}
                            </div>
                          </div>

                          {/* Auction Start / Average Price (Live Auctions Only) + WhatsApp for Price */}
                          <div className="pt-2.5 border-t border-slate-100 space-y-2">
                            {showAuctionPrices && (
                              <div className="grid grid-cols-2 gap-2 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-1.5">
                                <div>
                                  <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                                    Auction Start
                                  </div>
                                  <div className="text-[13px] font-bold text-[#0F172A] tabular-nums">
                                    {auctionStartJpy > 0
                                      ? `¥${auctionStartJpy.toLocaleString('en-US')}`
                                      : '—'}
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                                    Average Price
                                  </div>
                                  <div className="text-[13px] font-bold text-[#0F172A] tabular-nums">
                                    {auctionAvgJpy > 0
                                      ? `¥${auctionAvgJpy.toLocaleString('en-US')}`
                                      : '—'}
                                  </div>
                                </div>
                              </div>
                            )}

                            <div className="flex items-center gap-1.5">
                              <a
                                href={whatsappHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                              >
                                <MessageCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                                <span>WhatsApp for Price</span>
                              </a>
                              <button
                                type="button"
                                onClick={() => onSelectVehicle(vehicle)}
                                className="h-8 px-2.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                              >
                                Details
                              </button>
                              {onToggleSavedVehicle && (
                                <button
                                  type="button"
                                  onClick={() => onToggleSavedVehicle(vehicle.id)}
                                  aria-label={isSaved ? 'Remove from saved' : 'Save vehicle'}
                                  className={`w-8 h-8 inline-flex items-center justify-center rounded-lg border transition-colors cursor-pointer shrink-0 ${
                                    isSaved
                                      ? 'bg-red-50 text-[#DC2626] border-red-200'
                                      : 'bg-white text-slate-400 border-slate-200 hover:text-[#DC2626] hover:border-red-200'
                                  }`}
                                >
                                  <Heart
                                    className={`w-3.5 h-3.5 ${isSaved ? 'fill-[#DC2626]' : ''}`}
                                    strokeWidth={2}
                                  />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>

                {/* Live Auctions Pagination Bar (embedded mode) */}
                {activeEmbeddedTab === 'live_auctions' && liveTotalPages > 1 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="tabular-nums text-slate-600">
                      Page <strong className="text-[#0F172A]">{livePage.toLocaleString()}</strong> of{' '}
                      <strong className="text-[#0F172A]">{liveTotalPages.toLocaleString()}</strong>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={livePage <= 1 || liveLoading}
                        onClick={() => {
                          setLivePage((p) => Math.max(1, p - 1));
                          jumpToResults();
                        }}
                        className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-white border border-slate-200 text-[#0F172A] font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Prev</span>
                      </button>
                      <button
                        type="button"
                        disabled={livePage >= liveTotalPages || liveLoading}
                        onClick={() => {
                          setLivePage((p) => Math.min(liveTotalPages, p + 1));
                          jumpToResults();
                        }}
                        className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[#0F172A] text-white font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        <span>Next</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-16">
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
                    const isCompared = compareIds.includes(vehicle.id);
                    const isSaved = savedVehicleIds.includes(vehicle.id);
                    const listingKey = vehicle.listingType || 'auzio_stock';
                    const listingMeta = EN_COPY.listingTypes[listingKey];
                    const isAuction = listingKey === 'auction_listing';
                    const isLiveFeed = Boolean(vehicle.auctionSourceMeta);
                    const isSoldStat = vehicle.auctionSourceMeta?.table === 'stats';
                    const auctionStartJpy = vehicle.auctionSourceMeta?.rawStartPriceJpy || 0;
                    const auctionAvgJpy = vehicle.auctionSourceMeta?.rawAvgPriceJpy || 0;
                    const showAuctionPrices =
                      isLiveFeed && (auctionStartJpy > 0 || auctionAvgJpy > 0);
                    const stockOrLotCode = vehicle.auctionSourceMeta?.lotNumber
                      ? `Lot #${vehicle.auctionSourceMeta.lotNumber}`
                      : vehicle.stockCode;
                    const whatsappHref = buildVehicleWhatsAppUrl({
                      whatsappPhone: settings.whatsappPhone,
                      whatsappNumber: settings.whatsappNumber,
                      year: vehicle.year,
                      make: vehicle.make,
                      model: vehicle.model,
                      stockOrLotCode,
                    });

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

                          {/* Auction Start & Average Price (Live Auctions Only — FOB/CIF Hidden) */}
                          {showAuctionPrices && (
                            <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 grid grid-cols-2 gap-3">
                              <div>
                                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                  Auction Start Price
                                </div>
                                <div className="text-[16px] font-bold tabular-nums text-[#0F172A] mt-0.5">
                                  {auctionStartJpy > 0
                                    ? `¥${auctionStartJpy.toLocaleString('en-US')}`
                                    : '—'}
                                </div>
                              </div>
                              <div>
                                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                  Average Price
                                </div>
                                <div className="text-[16px] font-bold tabular-nums text-[#0F172A] mt-0.5">
                                  {auctionAvgJpy > 0
                                    ? `¥${auctionAvgJpy.toLocaleString('en-US')}`
                                    : '—'}
                                </div>
                              </div>
                            </div>
                          )}

                          {/* Card Actions: WhatsApp for Price + View + Optional Bid & Heart */}
                          <div className="space-y-2 pt-1">
                            <a
                              href={whatsappHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-full inline-flex items-center justify-center gap-2 h-10 px-3 rounded-[10px] bg-emerald-600 hover:bg-emerald-700 text-white text-[13px] font-semibold transition-colors whitespace-nowrap"
                            >
                              <MessageCircle className="w-4 h-4 shrink-0" strokeWidth={2} />
                              <span>WhatsApp for Price</span>
                            </a>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onSelectVehicle(vehicle)}
                                className="flex-1 auzio-btn auzio-btn-secondary h-9 px-3 text-[13px]"
                              >
                                {isLiveFeed ? 'View Sheet' : 'View Details'}
                              </button>
                              {isAuction && (
                                <button
                                  type="button"
                                  onClick={() => onStartBidRequest(vehicle)}
                                  className="flex-1 auzio-btn auzio-btn-primary h-9 px-3 text-[13px] whitespace-nowrap"
                                >
                                  Bid / Quote
                                </button>
                              )}
                              {onToggleSavedVehicle && (
                                <button
                                  type="button"
                                  onClick={() => onToggleSavedVehicle(vehicle.id)}
                                  aria-label={isSaved ? 'Remove from saved cars' : 'Save vehicle'}
                                  className={`w-9 h-9 shrink-0 inline-flex items-center justify-center rounded-[10px] border transition-colors cursor-pointer ${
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
