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
import {
  TokyoAuctionSearchPanel,
  type AuctionSearchModelOption,
} from '../components/TokyoAuctionSearchPanel';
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
import type {
  AuctionFeedTable,
  CatalogSourceMode,
  CifBreakdown,
  CompanySettings,
  CurrencyCode,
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
  canImportToFirestore: boolean;
  onOpenLogin?: (mode?: 'login' | 'signup') => void;
  onSourceModeChange?: (mode: CatalogSourceMode) => void;
  onDealerInquirySubmitted?: (code: string) => void;
  onRegisterLiveVehicles: (items: Vehicle[]) => void;
  onImportLiveLot: (vehicle: Vehicle) => void;
  onToggleCompare: (vehicleId: string) => void;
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
  canImportToFirestore,
  onOpenLogin,
  onSourceModeChange,
  onDealerInquirySubmitted,
  onRegisterLiveVehicles,
  onImportLiveLot,
  onToggleCompare,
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
  const [dealerStockCount, setDealerStockCount] = useState<number>(0);
  const [jpDirectAvailableCount, setJpDirectAvailableCount] = useState<number>(0);
  const [dealerFilteredCount, setDealerFilteredCount] = useState<number | null>(null);
  const [dealerSummary, setDealerSummary] = useState<DealerStockCatalogSummary | null>(null);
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
  const [livePage, setLivePage] = useState(1);
  const [liveTotalPages, setLiveTotalPages] = useState(1);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState('');
  const [liveSyncedAt, setLiveSyncedAt] = useState('');
  const [liveCached, setLiveCached] = useState(false);
  const [liveFeedMode, setLiveFeedMode] = useState<'ajes_api' | 'live_proxy' | 'unavailable'>('live_proxy');
  const [liveRefreshTick, setLiveRefreshTick] = useState(0);

  const activePort = useMemo(() => getPortById(selectedPortId), [selectedPortId]);
  const fmt = (usd: number) => formatMoney(usd, currency, liveFxRates || settings.exchangeRates);

  // Fetch live make/model metadata from auc.auziotraders.com + local cached dealer summary once on mount
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void fetchAuctionMeta().then((meta) => {
      if (active) setLiveMeta(meta);
    });
    void fetchCachedDealerStock(controller.signal)
      .then((res) => {
        if (!active || controller.signal.aborted) return;
        setDealerStockCount(res.totalCached);
        const makeCountsMap: Record<string, number> = {};
        const bodyCountsMap: Record<string, number> = {};
        const modelMap = new Map<string, Map<string, number>>();
        for (const item of res.listings) {
          makeCountsMap[item.make] = (makeCountsMap[item.make] || 0) + 1;
          const normBody = normalizeBodyTypeLabel(item.bodyType);
          bodyCountsMap[normBody] = (bodyCountsMap[normBody] || 0) + 1;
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
        setDealerSummary({
          total: res.totalCached,
          makeCounts: makeCountsMap,
          bodyCounts: bodyCountsMap,
          modelsByMake,
        });
      })
      .catch(() => {
        // Non-blocking: dealer tab handles its own retry/error display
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
          make: filters.make !== 'ALL' ? filters.make : 'Toyota',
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
            setLiveTotalPages(1);
          } else {
            setLiveItems(res.items);
            setLiveTotalMatches(res.totalMatches);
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

  const isLiveAjes = liveFeedMode === 'ajes_api' || liveMeta?.mode === 'ajes_api';
  const countsVerified = sourceMode !== 'live_auctions' || isLiveAjes;

  // Exact counts per make for sidebar and Tokyo Auction Search Dashboard
  const makeCounts = useMemo(() => {
    if (sourceMode === 'dealer_stock' && dealerSummary) {
      return dealerSummary.makeCounts;
    }
    if (sourceMode === 'live_auctions') {
      if (isLiveAjes && liveMeta?.ok) {
        const counts: Record<string, number> = {};
        for (const m of liveMeta.makes) {
          counts[m.name] = m.totalLots;
        }
        return counts;
      }
      // In live_proxy mode, only count actual viewable lots returned by the feed — never unverified upstream totals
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
  }, [sourceMode, dealerSummary, isLiveAjes, liveMeta, liveItems, visibleCuratedVehicles]);

  // Dynamic model options + exact counts for TokyoAuctionSearchPanel
  const searchModelsByMake = useMemo<Record<string, AuctionSearchModelOption[]>>(() => {
    if (sourceMode === 'dealer_stock' && dealerSummary) {
      return dealerSummary.modelsByMake;
    }
    if (sourceMode === 'live_auctions') {
      if (isLiveAjes && liveMeta?.ok) {
        const out: Record<string, AuctionSearchModelOption[]> = {};
        for (const [mk, list] of Object.entries(liveMeta.modelsByMake)) {
          out[mk] = list.map((m) => ({ name: m.name, count: m.count }));
        }
        return out;
      }
      // In live_proxy mode, compute exact counts from currently viewable liveItems while keeping model names searchable
      const loadedCounts = new Map<string, Map<string, { name: string; count: number }>>();
      for (const v of liveItems) {
        const mkKey = v.make.toLowerCase();
        let modMap = loadedCounts.get(mkKey);
        if (!modMap) {
          modMap = new Map();
          loadedCounts.set(mkKey, modMap);
        }
        const modKey = v.model.toLowerCase();
        const prev = modMap.get(modKey);
        if (prev) {
          prev.count += 1;
        } else {
          modMap.set(modKey, { name: v.model, count: 1 });
        }
      }

      const out: Record<string, AuctionSearchModelOption[]> = {};
      if (liveMeta?.ok) {
        for (const [mk, list] of Object.entries(liveMeta.modelsByMake)) {
          const mkLoaded = loadedCounts.get(mk.toLowerCase());
          const seen = new Set<string>();
          const merged: AuctionSearchModelOption[] = [];
          for (const m of list) {
            const mKey = m.name.toLowerCase();
            seen.add(mKey);
            const exactCount = mkLoaded?.get(mKey)?.count || 0;
            merged.push({ name: m.name, count: exactCount });
          }
          if (mkLoaded) {
            for (const [mKey, entry] of mkLoaded.entries()) {
              if (!seen.has(mKey)) {
                merged.push({ name: entry.name, count: entry.count });
              }
            }
          }
          merged.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
          out[mk] = merged;
        }
      }
      // Ensure any make present in liveItems is represented even if missing from meta
      for (const v of liveItems) {
        const existingKey = Object.keys(out).find(
          (k) => k.toLowerCase() === v.make.toLowerCase()
        );
        if (!existingKey) {
          const mkLoaded = loadedCounts.get(v.make.toLowerCase());
          out[v.make] = mkLoaded
            ? Array.from(mkLoaded.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
            : [];
        }
      }
      return out;
    }
    const map = new Map<string, Map<string, AuctionSearchModelOption>>();
    for (const v of visibleCuratedVehicles) {
      let mkMap = map.get(v.make);
      if (!mkMap) {
        mkMap = new Map<string, AuctionSearchModelOption>();
        map.set(v.make, mkMap);
      }
      const prev = mkMap.get(v.model);
      if (prev) {
        prev.count += 1;
      } else {
        mkMap.set(v.model, { name: v.model, chassis: v.chassisCode, count: 1 });
      }
    }
    const out: Record<string, AuctionSearchModelOption[]> = {};
    for (const [mk, mkMap] of map.entries()) {
      out[mk] = Array.from(mkMap.values()).sort((a, b) => a.name.localeCompare(b.name));
    }
    return out;
  }, [sourceMode, dealerSummary, isLiveAjes, liveMeta, liveItems, visibleCuratedVehicles]);

  const bodyCounts = useMemo(() => {
    if (sourceMode === 'dealer_stock' && dealerSummary) {
      return dealerSummary.bodyCounts;
    }
    const counts: Record<string, number> = {};
    for (const v of activeBaseVehicles) {
      const norm = normalizeBodyTypeLabel(v.bodyType);
      counts[norm] = (counts[norm] || 0) + 1;
    }
    return counts;
  }, [sourceMode, dealerSummary, activeBaseVehicles]);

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

  const totalCarsInJapan = useMemo(() => {
    if (sourceMode === 'dealer_stock') {
      return dealerSummary?.total ?? dealerStockCount;
    }
    if (sourceMode === 'curated') {
      return visibleCuratedVehicles.length;
    }
    if (isLiveAjes && liveMeta?.ok && liveMeta.totalEstimatedLots > 0) {
      return liveMeta.totalEstimatedLots;
    }
    return filteredVehicles.length;
  }, [
    sourceMode,
    dealerSummary,
    dealerStockCount,
    visibleCuratedVehicles.length,
    isLiveAjes,
    liveMeta,
    filteredVehicles.length,
  ]);

  const totalCounterLabel = useMemo(() => {
    if (sourceMode === 'dealer_stock') return 'Dealer Vehicles';
    if (sourceMode === 'curated') return 'Vehicles in Stock';
    return isLiveAjes ? 'Active Auction Lots' : 'Live Lots Shown';
  }, [sourceMode, isLiveAjes]);

  const liveSearchMatchCount = useMemo(() => {
    if (!isLiveAjes || filteredVehicles.length !== liveItems.length) {
      return filteredVehicles.length;
    }
    return liveTotalMatches;
  }, [isLiveAjes, filteredVehicles.length, liveItems.length, liveTotalMatches]);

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
        <section className="relative bg-slate-950 text-white overflow-hidden border-b border-slate-800">
          <div className="absolute inset-0">
            <img
              src={HERO_EXPORT_IMAGE}
              alt="AUZIO TRADERS Yokohama Ro-Ro export terminal"
              className="w-full h-full object-cover object-center opacity-35"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/85 to-slate-950/45" />
          </div>

          <div className="relative max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-9 lg:py-11">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div className="max-w-2xl space-y-3">
                <div className="inline-flex items-center gap-2 text-xs font-mono text-red-400 tracking-wide">
                  <span>YOKOHAMA · NAGOYA · KOBE · OSAKA</span>
                  <span className="text-slate-600">|</span>
                  <span>DIRECT JAPAN EXPORT DESK</span>
                </div>

                <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight leading-[1.15] text-white">
                  Japanese Used Vehicles Sourced, Inspected &amp; Shipped CIF to Your Port.
                </h1>

                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-xl">
                  Transparent landed CIF pricing to{' '}
                  <span className="text-white font-semibold">
                    {activePort.name}, {activePort.country}
                  </span>{' '}
                  ({activePort.transitDaysMin}–{activePort.transitDaysMax} days est. transit).
                  Browse AUZIO Direct Stock or search live Japanese auctions from{' '}
                  <span className="font-mono text-red-300">auc.auziotraders.com</span>.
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
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#c8102e] rounded-lg hover:bg-[#a30d25] transition-colors cursor-pointer"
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
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-200 bg-slate-900 border border-slate-700 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Gavel className="w-4 h-4 text-red-400" />
                  Submit Custom Sourcing Request
                </button>
                <button
                  type="button"
                  onClick={onNavigateShipping}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-slate-200 bg-slate-900 border border-slate-700 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <Ship className="w-4 h-4 text-red-400" />
                  14-Country Tariffs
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
              className="w-full py-2.5 px-4 bg-white border border-[#dce6f4] rounded-xl text-xs font-bold text-[#0c0f16] flex items-center justify-between cursor-pointer shadow-2xs"
            >
              <span className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-[#1557c0]" />
                Shop By Make, Price, Body Type &amp; Grade
              </span>
              <span className="text-[#1557c0]">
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
            {/* Quick Collection Tabs + Live Auctions Tab + Shipping Origin Port Bar */}
            <div className="bg-white border border-[#dce6f4] rounded-2xl p-4 space-y-3.5 shadow-[0_4px_20px_-6px_rgba(12,42,94,0.08)]">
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
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                    sourceMode === 'curated' &&
                    filters.listingType === 'ALL' &&
                    !filters.todaysOfferOnly &&
                    !filters.highGradeOnly
                      ? 'bg-gradient-to-r from-[#090b10] to-[#1557c0] text-white border-[#090b10] shadow-xs'
                      : 'bg-white text-[#1e3554] border-[#dce6f4] hover:border-[#1557c0] hover:text-[#0c3c78]'
                  }`}
                >
                  <span>Available Stock</span>
                  <span
                    className={`font-mono text-[11px] px-2 py-0.5 rounded-full ${
                      sourceMode === 'curated' &&
                      filters.listingType === 'ALL' &&
                      !filters.todaysOfferOnly &&
                      !filters.highGradeOnly
                        ? 'bg-[#c8102e] text-white font-extrabold'
                        : 'bg-[#eef4fc] text-[#1e3554]'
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
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                    sourceMode === 'live_auctions'
                      ? 'bg-gradient-to-r from-[#090b10] to-[#1557c0] text-white border-[#090b10] shadow-xs'
                      : 'bg-white text-[#1e3554] border-[#dce6f4] hover:border-[#c8102e]'
                  }`}
                >
                  {isAuthenticated ? (
                    <Radio className="w-3.5 h-3.5 text-red-500" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-red-500" />
                  )}
                  <span>Live Auctions</span>
                  {isAuthenticated && isLiveAjes && liveMeta?.ok && liveMeta.totalEstimatedLots > 0 && (
                    <span
                      className={`font-mono text-[11px] px-2 py-0.5 rounded-full font-extrabold ${
                        sourceMode === 'live_auctions'
                          ? 'bg-[#c8102e] text-white'
                          : 'bg-red-50 text-[#c8102e]'
                      }`}
                    >
                      {liveMeta.totalEstimatedLots.toLocaleString()}
                    </span>
                  )}
                  {isAuthenticated &&
                    !isLiveAjes &&
                    sourceMode === 'live_auctions' &&
                    !liveLoading && (
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded-full font-extrabold bg-[#c8102e] text-white">
                        {filteredVehicles.length.toLocaleString()}
                      </span>
                    )}
                </button>

                <button
                  type="button"
                  onClick={() => setSourceMode('dealer_stock')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                    sourceMode === 'dealer_stock'
                      ? 'bg-gradient-to-r from-[#090b10] to-[#1557c0] text-white border-[#090b10] shadow-xs'
                      : 'bg-white text-[#1e3554] border-[#dce6f4] hover:border-[#1557c0] hover:text-[#0c3c78]'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5" />
                  <span>Dealer Stock</span>
                  {dealerStockCount > 0 && (
                    <span
                      className={`font-mono text-[11px] px-2 py-0.5 rounded-full font-extrabold ${
                        sourceMode === 'dealer_stock'
                          ? 'bg-[#c8102e] text-white'
                          : 'bg-[#eef4fc] text-[#1e3554]'
                      }`}
                    >
                      {dealerStockCount.toLocaleString()}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSourceMode('jp_direct_dealers')}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                    sourceMode === 'jp_direct_dealers'
                      ? 'bg-gradient-to-r from-[#090b10] to-[#1557c0] text-white border-[#090b10] shadow-xs'
                      : 'bg-white text-[#1e3554] border-[#dce6f4] hover:border-[#c8102e] hover:text-[#0c3c78]'
                  }`}
                >
                  <Globe2 className="w-3.5 h-3.5 text-[#c8102e]" />
                  <span>JP Direct Dealers</span>
                  {jpDirectAvailableCount > 0 && (
                    <span
                      className={`font-mono text-[11px] px-2 py-0.5 rounded-full font-extrabold ${
                        sourceMode === 'jp_direct_dealers'
                          ? 'bg-[#c8102e] text-white'
                          : 'bg-red-50 text-[#c8102e]'
                      }`}
                    >
                      {jpDirectAvailableCount.toLocaleString()}
                    </span>
                  )}
                </button>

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
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                    sourceMode === 'curated' && filters.listingType === 'auzio_stock'
                      ? 'bg-[#0f4c3a] text-white border-[#0f4c3a]'
                      : 'bg-white text-[#1e3554] border-[#dce6f4] hover:border-[#1557c0]'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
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
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                    sourceMode === 'curated' && filters.todaysOfferOnly
                      ? 'bg-gradient-to-r from-[#090b10] to-[#1557c0] text-red-300 border-[#090b10]'
                      : 'bg-white text-[#1e3554] border-[#dce6f4] hover:border-[#c8102e]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-red-500" />
                  <span>Today&apos;s Offers</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    updateFilters({
                      highGradeOnly: !filters.highGradeOnly,
                    })
                  }
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                    filters.highGradeOnly
                      ? 'bg-gradient-to-r from-[#090b10] to-[#1557c0] text-red-300 border-[#090b10]'
                      : 'bg-white text-[#1e3554] border-[#dce6f4] hover:border-[#1557c0]'
                  }`}
                >
                  <Award className="w-3.5 h-3.5 text-[#1557c0]" />
                  <span>Grade 4.5+</span>
                </button>
              </div>

              {/* Compact Tokyo Auction Search Dashboard inside Main Catalog Card */}
              {sourceMode !== 'jp_direct_dealers' && (
                <TokyoAuctionSearchPanel
                  filters={filters}
                  onChange={updateFilters}
                  onReset={resetFilters}
                  onSearch={jumpToResults}
                  makeCounts={makeCounts}
                  modelsByMake={searchModelsByMake}
                  totalCarsInJapan={totalCarsInJapan}
                  totalCounterLabel={totalCounterLabel}
                  countsVerified={countsVerified}
                  matchCount={
                    sourceMode === 'dealer_stock'
                      ? dealerFilteredCount ?? dealerStockCount
                      : sourceMode === 'live_auctions'
                        ? isAuthenticated && !liveLoading
                          ? liveSearchMatchCount
                          : undefined
                        : filteredVehicles.length
                  }
                />
              )}

              {/* Live Auction Source Banner (shown only to logged-in dealers in Live Auctions mode) */}
              {sourceMode === 'live_auctions' && isAuthenticated && (
                <div className="p-4 bg-gradient-to-r from-[#090b10] via-[#0e2046] to-[#1557c0] text-white rounded-xl space-y-3 text-xs border border-[#1d54a0]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 font-semibold text-red-300">
                        <Radio className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {liveFeedMode === 'ajes_api'
                            ? 'Official AJES SQL Feed · auziotraders.com'
                            : 'Live Auction Feed · auc.auziotraders.com'}{' '}
                          ({filters.make === 'ALL' ? 'Toyota' : filters.make}
                          {filters.model !== 'ALL' ? ` ${filters.model}` : ''})
                        </span>
                      </div>
                      <p className="text-[11px] text-sky-100/85">
                        {liveTable === 'stats'
                          ? `Showing actual historical Japanese auction hammer prices converted at ¥${Number(settings.exchangeRates.JPY || 154).toFixed(2)}/USD into ${currency} CIF ${activePort.name} to help calibrate your Maximum Bid Ceiling.`
                          : `On-demand live auction query converted at ¥${Number(settings.exchangeRates.JPY || 154).toFixed(2)}/USD into ${currency} landed CIF ${activePort.name}. Click any lot to fetch its full sheet & gallery by ID.`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {liveSyncedAt && (
                        <span className="text-[10px] font-mono text-sky-200/80">
                          Synced {new Date(liveSyncedAt).toLocaleTimeString()}
                          {liveCached ? ' (Cached)' : ' (Live)'}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setLiveRefreshTick((t) => t + 1)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-white rounded-lg border border-white/20 cursor-pointer"
                      >
                        <RefreshCw className={`w-3 h-3 ${liveLoading ? 'animate-spin' : ''}`} />
                        Refresh
                      </button>
                    </div>
                  </div>

                  {/* Table Toggle (Upcoming Live Auctions vs Sold Statistics) + Auction House Filter */}
                  <div className="pt-2.5 border-t border-white/15 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="inline-flex items-center bg-[#090b10]/70 border border-white/15 rounded-lg p-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setLiveTable('main');
                          setLivePage(1);
                        }}
                        className={`px-3 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                          liveTable === 'main'
                            ? 'bg-[#c8102e] text-white font-bold'
                            : 'text-sky-100 hover:text-white'
                        }`}
                      >
                        Upcoming Live Auctions
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLiveTable('stats');
                          setLivePage(1);
                        }}
                        className={`px-3 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                          liveTable === 'stats'
                            ? 'bg-[#c8102e] text-white font-bold'
                            : 'text-sky-100 hover:text-white'
                        }`}
                      >
                        Sold Price Statistics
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
                </div>
              )}

              {/* Row 2 & 3: Japan Port Filter + Active Chips (hidden in Dealer Stock & JP Direct Dealers modes) */}
              {sourceMode !== 'dealer_stock' && sourceMode !== 'jp_direct_dealers' && (
                <>
                  <div className="pt-3 border-t border-[#ebf1fa] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-[#4a6280] font-semibold inline-flex items-center gap-1 mr-1">
                        <MapPin className="w-3.5 h-3.5 text-red-500" />
                        Shipping from Japan port:
                      </span>
                      <button
                        type="button"
                        onClick={() => updateFilters({ originPort: 'ALL' })}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                          filters.originPort === 'ALL'
                            ? 'bg-[#090b10] text-white border-[#090b10]'
                            : 'bg-[#f6f9fe] text-[#1e3554] border-[#dce6f4] hover:border-[#1557c0]'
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
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer ${
                            filters.originPort === port
                              ? 'bg-[#1557c0] text-white border-[#1557c0]'
                              : 'bg-[#f6f9fe] text-[#1e3554] border-[#dce6f4] hover:border-[#1557c0]'
                          }`}
                        >
                          {port}
                        </button>
                      ))}
                    </div>

                    {/* Sort Selector */}
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-[#4a6280] font-semibold">Sort By:</span>
                      <select
                        aria-label="Sort vehicles"
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as SortKey)}
                        className="px-3 py-1.5 text-xs font-semibold bg-[#f8fbff] border border-[#cddcf0] rounded-xl text-[#0c0f16] focus:outline-none focus:border-[#1557c0] cursor-pointer"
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
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-slate-600">
                        {sourceMode === 'live_auctions' ? (
                          isLiveAjes &&
                          filteredVehicles.length === liveItems.length &&
                          liveTotalMatches > filteredVehicles.length ? (
                            <>
                              <strong className="text-slate-950">
                                {liveTotalMatches.toLocaleString()}
                              </strong>{' '}
                              live lots (showing {filteredVehicles.length} on page {livePage}) · CIF
                              to <strong className="text-slate-950">{activePort.name}</strong> (
                              {currency})
                            </>
                          ) : (
                            <>
                              <strong className="text-slate-950">
                                {filteredVehicles.length.toLocaleString()}
                              </strong>{' '}
                              live {filteredVehicles.length === 1 ? 'lot' : 'lots'} shown · CIF to{' '}
                              <strong className="text-slate-950">{activePort.name}</strong> (
                              {currency})
                            </>
                          )
                        ) : (
                          <>
                            <strong className="text-slate-950">{filteredVehicles.length}</strong>{' '}
                            matches · CIF to{' '}
                            <strong className="text-slate-950">{activePort.name}</strong> (
                            {currency})
                          </>
                        )}
                      </span>
                      {activeChips.map((chip) => (
                        <button
                          key={chip.label}
                          type="button"
                          onClick={chip.clear}
                          className="inline-flex items-center gap-1 px-2 py-0.5 bg-red-50 text-red-950 border border-red-200 rounded text-[11px] font-semibold hover:bg-red-100 cursor-pointer"
                        >
                          <span>{chip.label}</span>
                          <X className="w-3 h-3" />
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={onOpenWorkflowStatus}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-[#a30d25] cursor-pointer whitespace-nowrap"
                    >
                      <Info className="w-3.5 h-3.5 text-[#c8102e]" />
                      Auction &amp; Payment Disclosure
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Anchor for smooth SEARCH scroll */}
            <div id="catalog-listings-anchor" className="scroll-mt-24" />

            {/* Dedicated JP Direct Dealers Storefront (Apple Auto Network + FLEX Japan) */}
            {sourceMode === 'jp_direct_dealers' ? (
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
                onCountLoaded={(avail) => setJpDirectAvailableCount(avail)}
              />
            ) : sourceMode === 'dealer_stock' ? (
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
                onCountLoaded={setDealerStockCount}
                onFilteredCountChange={setDealerFilteredCount}
                onCatalogSummary={setDealerSummary}
              />
            ) : sourceMode === 'live_auctions' && !isAuthenticated ? (
              <div className="bg-white border border-[#dce6f4] rounded-2xl p-8 sm:p-10 text-center space-y-4 shadow-[0_4px_20px_-6px_rgba(12,42,94,0.08)]">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#090b10] to-[#1557c0] text-red-300 flex items-center justify-center mx-auto shadow-sm">
                  <Lock className="w-6 h-6" />
                </div>
                <div className="space-y-1.5 max-w-lg mx-auto">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#c8102e]">
                    Registered Dealers Only
                  </div>
                  <h3 className="text-xl font-extrabold text-[#0c0f16]">
                    Log in as a Dealer to Access Live Japanese Auctions
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Live auction lanes (USS, TAA, CAA, HAA) and full landed pricing are restricted
                    to logged-in dealers. Sign in to unlock live auction lots, or browse our
                    Japanese Dealer Stock preview right now.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenLogin?.('login')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#090b10] to-[#1557c0] hover:opacity-95 text-white text-xs font-bold transition-opacity cursor-pointer shadow-xs"
                  >
                    <LogIn className="w-4 h-4 text-red-300" />
                    <span>Log in to View Live Auctions</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceMode('dealer_stock')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#f1f6fd] border border-[#dce6f4] hover:bg-[#e5effc] text-[#0c3c78] text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Building2 className="w-4 h-4 text-[#c8102e]" />
                    <span>Browse Dealer Stock</span>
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
                        className="bg-white border border-[#dce6f4] rounded-2xl overflow-hidden flex flex-col hover:border-[#9dc0ef] hover:shadow-[0_12px_28px_-10px_rgba(12,42,94,0.16)] transition-all"
                      >
                        {/* Photo Header */}
                        <div className="relative aspect-[4/3] bg-[#e9f1fb] overflow-hidden">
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

                          <div className="absolute top-2.5 left-2.5 px-2.5 py-1 bg-[#0b2347]/92 text-red-300 font-mono text-[11px] font-bold rounded-lg backdrop-blur-xs">
                            {isLiveFeed
                              ? `LOT #${vehicle.auctionSourceMeta?.lotNumber}`
                              : vehicle.stockCode}
                          </div>

                          <div className="absolute top-2.5 right-2.5 px-2.5 py-0.5 bg-white/95 text-[#0c0f16] font-mono text-[11px] font-bold rounded-lg border border-[#dce6f4] shadow-2xs">
                            Grade {vehicle.auctionReport.exteriorGrade}/
                            {vehicle.auctionReport.interiorGrade}
                          </div>

                          {isLiveFeed && vehicle.auctionSourceMeta?.auctionDate && (
                            <div className="absolute bottom-2.5 left-2.5 px-2 py-0.5 bg-[#0b2347]/85 text-red-300 font-mono text-[10px] font-semibold rounded-md">
                              {vehicle.auctionSourceMeta.auctionHouse} ·{' '}
                              {vehicle.auctionSourceMeta.auctionDate}
                            </div>
                          )}

                          {isLiveFeed && vehicle.auctionSourceMeta?.auctionStatus && (
                            <div
                              className={`absolute bottom-2.5 right-2.5 px-2 py-0.5 text-[10px] font-mono font-bold uppercase rounded-md ${
                                vehicle.auctionSourceMeta.auctionStatus.toLowerCase() === 'sold'
                                  ? 'bg-emerald-700 text-white'
                                  : 'bg-[#0b2347]/90 text-sky-100'
                              }`}
                            >
                              {vehicle.auctionSourceMeta.auctionStatus}
                            </div>
                          )}

                          {!isLiveFeed && vehicle.status !== 'available' && (
                            <div className="absolute bottom-2.5 left-2.5 px-2 py-0.5 bg-red-700 text-white text-[11px] font-semibold uppercase tracking-wide rounded-md">
                              {vehicle.status}
                            </div>
                          )}
                        </div>

                        {/* Card Body */}
                        <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                          <div className="space-y-1.5">
                            <div
                              className={`text-[11px] font-semibold flex items-center justify-between gap-1.5 ${
                                isSoldStat
                                  ? 'text-slate-600'
                                  : isAuction
                                    ? 'text-[#c8102e]'
                                    : listingKey === 'partner_stock'
                                      ? 'text-[#164d99]'
                                      : 'text-emerald-700'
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
                                    title="View on auc.auziotraders.com"
                                    className="text-slate-400 hover:text-[#1557c0] shrink-0"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                            </div>

                            <div>
                              <button
                                type="button"
                                onClick={() => onSelectVehicle(vehicle)}
                                className="text-left text-[15px] font-extrabold text-[#0c0f16] hover:text-[#1557c0] leading-snug cursor-pointer"
                              >
                                {vehicle.year} {vehicle.make} {vehicle.model}
                              </button>
                              <div className="text-xs text-slate-500 truncate mt-0.5">
                                {vehicle.trim}
                                {vehicle.chassisCode ? ` · ${vehicle.chassisCode}` : ''}
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-2 text-[11px] text-[#354c6b] font-mono tabular-nums border-t border-[#eef3fa]">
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
                              <div className="flex items-baseline justify-between gap-2 text-[11px] px-1">
                                <span className="text-[#546e91]">
                                  {vehicle.auctionSourceMeta?.priceBasis === 'finish'
                                    ? 'Sold Hammer'
                                    : vehicle.auctionSourceMeta?.priceBasis === 'average'
                                      ? 'Auction Avg'
                                      : 'Auction Start'}
                                </span>
                                <span className="font-mono font-bold text-[#c8102e] tabular-nums text-right">
                                  {formatJpyConverted(rawJpy, currency, settings.exchangeRates)}
                                  {currency !== 'JPY' && (
                                    <span className="text-[10px] font-normal text-slate-500 ml-1">
                                      (¥{rawJpy.toLocaleString()})
                                    </span>
                                  )}
                                </span>
                              </div>
                            )}

                            <div className="bg-[#f2f7fe] border border-[#dce8fa] rounded-xl px-3.5 py-2.5 space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-bold uppercase tracking-wider text-[#546e91]">
                                  {cif.rateAvailable ? 'Est. CIF Total' : 'Ocean Shipping'}
                                </span>
                                <span className="text-[10px] text-[#546e91] truncate max-w-[50%]">
                                  to {activePort.name}
                                </span>
                              </div>
                              <div className="flex items-baseline justify-between gap-2">
                                {cif.rateAvailable ? (
                                  <div className="text-xl font-extrabold font-mono tabular-nums text-[#0c0f16]">
                                    {fmt(cif.totalCifUsd)}
                                  </div>
                                ) : (
                                  <div className="text-sm font-bold text-[#0c3c78]">
                                    Custom Quote
                                  </div>
                                )}
                                <span className="text-[11px] font-mono text-[#546e91] tabular-nums">
                                  {isSoldStat ? 'Ref. FOB' : `FOB ${fmt(vehicle.fobPriceUsd)}`}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Actions */}
                          <div className="space-y-2 pt-0.5">
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => onSelectVehicle(vehicle)}
                                className="py-2.5 px-2.5 text-xs font-bold text-[#0c3c78] bg-white border border-[#c7d9f5] hover:bg-[#edf4ff] rounded-xl transition-colors cursor-pointer"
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
                                  className="py-2.5 px-2.5 text-xs font-bold text-white bg-gradient-to-r from-[#c8102e] to-[#dc2626] hover:from-[#a30d25] hover:to-[#b91c1c] rounded-xl shadow-xs transition-all cursor-pointer whitespace-nowrap"
                                >
                                  Request Quote
                                </button>
                              ) : isAuction ? (
                                <button
                                  type="button"
                                  onClick={() => onStartBidRequest(vehicle)}
                                  className="py-2.5 px-2.5 text-xs font-bold text-white bg-gradient-to-r from-[#c8102e] to-[#dc2626] hover:from-[#a30d25] hover:to-[#b91c1c] rounded-xl shadow-xs transition-all cursor-pointer whitespace-nowrap"
                                >
                                  Bid / Quote
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onOpenProforma({ vehicle, cif })}
                                  className="inline-flex items-center justify-center gap-1 py-2.5 px-2.5 text-xs font-bold text-white bg-gradient-to-r from-[#c8102e] to-[#dc2626] hover:from-[#a30d25] hover:to-[#b91c1c] rounded-xl shadow-xs transition-all cursor-pointer whitespace-nowrap"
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
                                className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-semibold rounded-xl border transition-colors cursor-pointer ${
                                  isCompared
                                    ? 'bg-[#e8f1fd] text-[#0c3c78] border-[#b7d1f6]'
                                    : 'bg-[#f8fbff] text-[#4a6280] border-[#e2ecf8] hover:bg-[#edf4ff] hover:text-[#0c3c78]'
                                }`}
                              >
                                <GitCompare className="w-3.5 h-3.5" />
                                {isCompared ? 'In Compare' : '+ Compare'}
                              </button>
                              {canImportToFirestore && isLiveFeed && (
                                <button
                                  type="button"
                                  onClick={() => onImportLiveLot(vehicle)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-white bg-[#090b10] hover:bg-[#13458c] rounded-xl cursor-pointer"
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

                {/* Live Auctions Pagination Bar */}
                {sourceMode === 'live_auctions' && liveTotalPages > 1 && (
                  <div className="bg-white border border-[#dce6f4] rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs shadow-2xs">
                    <span className="font-mono text-[#4a6280]">
                      Page <strong className="text-[#0c0f16]">{livePage}</strong> of{' '}
                      <strong className="text-[#0c0f16]">{liveTotalPages.toLocaleString()}</strong>{' '}
                      ({liveTotalMatches.toLocaleString()} live lots)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={livePage <= 1 || liveLoading}
                        onClick={() => {
                          setLivePage((p) => Math.max(1, p - 1));
                          jumpToResults();
                        }}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 font-bold text-[#0c3c78] bg-[#f1f6fd] border border-[#dce6f4] hover:bg-[#e5effc] disabled:opacity-40 rounded-xl cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={livePage >= liveTotalPages || liveLoading}
                        onClick={() => {
                          setLivePage((p) => Math.min(liveTotalPages, p + 1));
                          jumpToResults();
                        }}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 font-bold text-white bg-gradient-to-r from-[#090b10] to-[#1557c0] hover:opacity-95 disabled:opacity-40 rounded-xl cursor-pointer"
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
