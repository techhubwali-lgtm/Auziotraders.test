import {
  ArrowRight,
  Award,
  Calendar,
  Car,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Cog,
  Coins,
  Fuel,
  Gauge,
  Globe,
  Monitor,
  RotateCcw,
  Search,
  Settings2,
  SlidersHorizontal,
  Ticket,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { MakeBrandLogo } from './CatalogSidebar';
import {
  EXPORT_BODY_TYPES,
  EXPORT_MAKES,
  type CatalogFilterState,
} from './SearchFilterBanner';

export interface AuctionSearchModelOption {
  name: string;
  chassis?: string;
  count: number;
}

interface TokyoAuctionSearchPanelProps {
  filters: CatalogFilterState;
  onChange: (patch: Partial<CatalogFilterState>) => void;
  onReset: () => void;
  onSearch: () => void;
  makeCounts: Record<string, number>;
  modelsByMake: Record<string, AuctionSearchModelOption[]>;
  totalCarsInJapan: number;
  totalCounterLabel?: string;
  countsVerified?: boolean;
  matchCount?: number;
}

const PRIORITY_BRAND_ORDER = [
  'Toyota',
  'Nissan',
  'Mazda',
  'Mitsubishi',
  'Honda',
  'Suzuki',
  'Subaru',
  'Isuzu',
  'Daihatsu',
  'Lexus',
  'Hino',
  'UD Trucks',
  'Mercedes-Benz',
  'BMW',
  'Volkswagen',
  'Audi',
  'Land Rover',
  'Jeep',
];

const AUCTION_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;

const YEAR_OPTIONS = [
  { value: '', label: 'Any Year' },
  { value: '2024', label: '2024+' },
  { value: '2022', label: '2022+' },
  { value: '2020', label: '2020+' },
  { value: '2018', label: '2018+' },
  { value: '2016', label: '2016+' },
  { value: '2015', label: '2015+' },
  { value: '2012', label: '2012+' },
  { value: '2010', label: '2010+' },
];

const PRICE_JPY_OPTIONS = [
  { value: 'ALL', label: 'Any Price' },
  { value: 'under_1m', label: 'Under ¥1M' },
  { value: '1m_2m', label: '¥1M – ¥2M' },
  { value: '2m_3_5m', label: '¥2M – ¥3.5M' },
  { value: '3_5m_5m', label: '¥3.5M – ¥5M' },
  { value: 'over_5m', label: 'Over ¥5M' },
];

const MILEAGE_OPTIONS = [
  { value: '', label: 'Any km' },
  { value: '30000', label: '< 30,000 km' },
  { value: '50000', label: '< 50,000 km' },
  { value: '80000', label: '< 80,000 km' },
  { value: '100000', label: '< 100,000 km' },
  { value: '150000', label: '< 150,000 km' },
];

const TRANSMISSION_OPTIONS = [
  { value: 'ALL', label: 'Any' },
  { value: 'Automatic', label: 'Automatic' },
  { value: 'CVT', label: 'CVT' },
  { value: 'Manual', label: 'Manual' },
];

const DRIVE_OPTIONS = [
  { value: 'ALL', label: 'Any' },
  { value: '4WD', label: '4WD' },
  { value: 'AWD', label: 'AWD' },
  { value: '2WD', label: '2WD' },
];

const ENGINE_CC_OPTIONS = [
  { value: 'ALL', label: 'Any' },
  { value: 'under_1000', label: '< 1,000 cc' },
  { value: '1000_1500', label: '1,000–1,500 cc' },
  { value: '1500_2000', label: '1,500–2,000 cc' },
  { value: '2000_3000', label: '2,000–3,000 cc' },
  { value: 'over_3000', label: '3,000+ cc' },
];

const FUEL_OPTIONS = [
  { value: 'ALL', label: 'Any' },
  { value: 'Hybrid', label: 'Hybrid' },
  { value: 'Petrol', label: 'Petrol' },
  { value: 'Diesel', label: 'Diesel' },
  { value: 'Electric', label: 'Electric' },
];

function getTokyoDateTime(): { dateLabel: string; timeLabel: string } {
  const now = new Date();
  try {
    const day = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Tokyo',
      day: '2-digit',
    }).format(now);
    const month = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Tokyo',
      month: 'short',
    }).format(now);
    const year = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
    }).format(now);
    const weekday = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Tokyo',
      weekday: 'short',
    }).format(now);
    const time = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Tokyo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now);
    return {
      dateLabel: `${day} ${month} ${year} (${weekday})`,
      timeLabel: `${time} JST`,
    };
  } catch {
    return {
      dateLabel: now.toDateString(),
      timeLabel: 'JST',
    };
  }
}

export function TokyoAuctionSearchPanel({
  filters,
  onChange,
  onReset,
  onSearch,
  makeCounts,
  modelsByMake,
  totalCarsInJapan,
  totalCounterLabel = 'Cars in Japan',
  countsVerified = true,
  matchCount,
}: TokyoAuctionSearchPanelProps) {
  const [brandQuery, setBrandQuery] = useState('');
  const [modelQuery, setModelQuery] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [jstClock, setJstClock] = useState(getTokyoDateTime);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setJstClock(getTokyoDateTime());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Build ordered make list combining priority Japanese brands + any live makes
  const brandRows = useMemo(() => {
    const seen = new Set<string>();
    const list: { name: string; count: number }[] = [];

    const lookupCount = (target: string): number => {
      if (makeCounts[target] !== undefined) return makeCounts[target];
      const lower = target.toLowerCase();
      for (const [k, v] of Object.entries(makeCounts)) {
        if (k.toLowerCase() === lower) return v;
      }
      return 0;
    };

    for (const make of PRIORITY_BRAND_ORDER) {
      seen.add(make.toLowerCase());
      list.push({ name: make, count: lookupCount(make) });
    }
    for (const make of EXPORT_MAKES) {
      if (!seen.has(make.toLowerCase())) {
        seen.add(make.toLowerCase());
        list.push({ name: make, count: lookupCount(make) });
      }
    }
    for (const [k, v] of Object.entries(makeCounts)) {
      if (!seen.has(k.toLowerCase()) && v > 0) {
        seen.add(k.toLowerCase());
        list.push({ name: k, count: v });
      }
    }

    const q = brandQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((b) => b.name.toLowerCase().includes(q));
  }, [makeCounts, brandQuery]);

  const activeMakeLabel = filters.make !== 'ALL' ? filters.make : 'All Japan';

  const modelRows = useMemo(() => {
    let raw: AuctionSearchModelOption[] = [];
    if (filters.make !== 'ALL') {
      const exact = modelsByMake[filters.make];
      if (exact) {
        raw = exact;
      } else {
        const lower = filters.make.toLowerCase();
        const foundKey = Object.keys(modelsByMake).find((k) => k.toLowerCase() === lower);
        raw = foundKey ? modelsByMake[foundKey] : [];
      }
    } else {
      const merged = new Map<string, AuctionSearchModelOption>();
      for (const models of Object.values(modelsByMake)) {
        for (const m of models) {
          const prev = merged.get(m.name);
          if (prev) {
            prev.count += m.count;
          } else {
            merged.set(m.name, { ...m });
          }
        }
      }
      raw = Array.from(merged.values()).sort((a, b) => a.name.localeCompare(b.name));
    }

    const q = modelQuery.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        (m.chassis && m.chassis.toLowerCase().includes(q))
    );
  }, [modelsByMake, filters.make, modelQuery]);

  const activeMakeTotalCount = useMemo(() => {
    if (filters.make === 'ALL') return totalCarsInJapan;
    const found = brandRows.find(
      (b) => b.name.toLowerCase() === filters.make.toLowerCase()
    );
    if (found && found.count > 0) return found.count;
    return modelRows.reduce((sum, m) => sum + m.count, 0);
  }, [filters.make, totalCarsInJapan, brandRows, modelRows]);

  const activeDay = filters.auctionDay || 'ALL';

  const advancedActiveCount = useMemo(() => {
    let n = 0;
    if (filters.priceJpyRange && filters.priceJpyRange !== 'ALL') n++;
    if (filters.bodyType && filters.bodyType !== 'ALL') n++;
    if (filters.transmission && filters.transmission !== 'ALL') n++;
    if (filters.drivetrain && filters.drivetrain !== 'ALL') n++;
    if (filters.engineCcRange && filters.engineCcRange !== 'ALL') n++;
    if (filters.fuel && filters.fuel !== 'ALL') n++;
    return n;
  }, [filters]);

  const handlePriceJpyChange = (val: string) => {
    onChange({
      priceJpyRange: val,
    });
  };

  return (
    <div className="rounded-xl overflow-hidden bg-[#f4f6fa] border border-[#d9e1ee]">
      {/* Compact Carbon Black & Royal Blue Scenic Header with Crimson Red Accent */}
      <div className="relative overflow-hidden bg-gradient-to-r from-[#090b10] via-[#0e2046] to-[#1557c0] text-white px-3.5 py-2 border-b-2 border-[#c8102e]">
        <svg
          viewBox="0 0 1200 80"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="pointer-events-none select-none absolute inset-0 w-full h-full opacity-40"
        >
          <defs>
            <linearGradient id="tokyoCompactFuji" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
              <stop offset="60%" stopColor="#dbeafe" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#0e2046" stopOpacity="0.85" />
            </linearGradient>
          </defs>
          <path d="M720 80 L835 16 L868 16 L985 80 Z" fill="url(#tokyoCompactFuji)" />
          <path
            d="M835 16 L868 16 L892 34 L876 31 L864 40 L850 32 L836 39 L822 31 L810 34 Z"
            fill="#ffffff"
            opacity="0.95"
          />
          <g transform="translate(1156, 4)" opacity="0.9">
            <path d="M14 0 L17 76 M14 0 L11 76" stroke="#ef4444" strokeWidth="2.2" />
            <path d="M10 24 L18 24 M8 42 L20 42 M6 60 L22 60" stroke="#ef4444" strokeWidth="1.6" />
          </g>
        </svg>

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <Calendar className="w-3.5 h-3.5 text-[#ef4444]" />
              <span className="text-xs sm:text-[13px] font-extrabold tracking-wide text-white">
                TOKYO AUCTION SEARCH
              </span>
            </div>
            <span className="hidden sm:inline-block h-3.5 w-px bg-white/25" aria-hidden="true" />
            <span className="hidden md:inline-flex items-center gap-1 text-[11px] font-medium text-blue-100 tabular-nums whitespace-nowrap">
              {jstClock.dateLabel}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#090b10]/85 border border-red-500/50 text-white text-[11px] font-bold font-mono tabular-nums whitespace-nowrap">
              <Clock className="w-3 h-3 text-[#ef4444]" />
              {jstClock.timeLabel}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#090b10]/85 border border-white/15 whitespace-nowrap">
              <Car className="w-3.5 h-3.5 text-blue-300 shrink-0" />
              {countsVerified || totalCarsInJapan > 0 ? (
                <>
                  <span className="text-xs font-extrabold font-mono tabular-nums text-[#ef4444]">
                    {totalCarsInJapan.toLocaleString()}
                  </span>
                  <span className="text-[11px] font-semibold text-white">
                    {totalCounterLabel}
                  </span>
                </>
              ) : (
                <span className="text-[11px] font-semibold text-white">Live Auction Feed</span>
              )}
            </div>
            <div
              title="Japan Export Market"
              className="w-7 h-6 rounded-md bg-white border border-white/30 inline-flex items-center justify-center shrink-0"
            >
              <svg viewBox="0 0 24 16" className="w-4 h-3" aria-label="Japan">
                <rect width="24" height="16" rx="1.5" fill="#ffffff" />
                <circle cx="12" cy="8" r="4.5" fill="#c8102e" />
              </svg>
            </div>
          </div>
        </div>
      </div>

      {/* Slim Horizontal Day & Quality Strip (Replaces Tall Left Rail) */}
      <div className="px-3 py-1.5 bg-white/90 border-b border-[#dce6f4] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() =>
              onChange({
                auctionDay: 'ALL',
                highGradeOnly: false,
                uhdPhotosOnly: false,
              })
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeDay === 'ALL' && !filters.highGradeOnly && !filters.uhdPhotosOnly
                ? 'bg-[#090b10] text-white'
                : 'bg-[#f4f6fa] text-[#1f2937] hover:bg-[#e8edf6]'
            }`}
          >
            <Globe className="w-3 h-3 shrink-0" />
            <span>All Japan</span>
          </button>

          {AUCTION_DAYS.map((day) => {
            const isSelected = activeDay === day;
            return (
              <button
                key={day}
                type="button"
                onClick={() => onChange({ auctionDay: isSelected ? 'ALL' : day })}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'bg-[#1557c0] text-white'
                    : 'text-[#374151] hover:bg-[#eff6ff] hover:text-[#090b10]'
                }`}
              >
                <span>{day}</span>
              </button>
            );
          })}

          <span className="h-3.5 w-px bg-[#dce6f4] mx-1 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={() => onChange({ highGradeOnly: !filters.highGradeOnly })}
            title="High-grade 4.5+ / 100-point inspected vehicles"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              filters.highGradeOnly
                ? 'bg-[#fef2f2] text-[#c8102e] border border-[#fecaca]'
                : 'text-[#374151] hover:bg-[#fef2f2] hover:text-[#c8102e]'
            }`}
          >
            <Award className="w-3 h-3 text-[#c8102e] shrink-0" />
            <span className="tabular-nums">Grade 4.5+</span>
          </button>

          <button
            type="button"
            onClick={() => onChange({ uhdPhotosOnly: !filters.uhdPhotosOnly })}
            title="Show vehicles with high-resolution multi-photo galleries"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              filters.uhdPhotosOnly
                ? 'bg-[#dceaff] text-[#0c3c78] border border-[#b4cff8]'
                : 'text-[#354c6b] hover:bg-[#edf4ff]'
            }`}
          >
            <Monitor className="w-3 h-3 text-[#1557c0] shrink-0" />
            <span>UHD</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            setBrandQuery('');
            setModelQuery('');
            onReset();
          }}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-[#4a6280] hover:text-[#0c3c78] hover:bg-[#edf4ff] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset</span>
        </button>
      </div>

      {/* Compact 3-Column Search Body (Sized to Fit Comfortably in Main Catalog Column) */}
      <div className="p-2.5 sm:p-3 space-y-2.5">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-stretch">
          {/* COL 1: Make (Brand) */}
          <div className="md:col-span-4 bg-white border border-[#dce6f4] rounded-xl p-2.5 flex flex-col">
            <div className="flex items-center justify-between gap-1.5 mb-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Car className="w-3.5 h-3.5 text-[#0c3c78] shrink-0" />
                <h3 className="text-xs font-extrabold text-[#0c0f16] truncate">
                  Make (Brand)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setBrandQuery('');
                  onChange({ make: 'ALL', model: 'ALL' });
                }}
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  filters.make === 'ALL'
                    ? 'bg-[#e8f1fd] text-[#0c3c78] border-[#c2d7f8]'
                    : 'bg-[#f6f9fe] text-[#4a6280] border-[#dce6f4] hover:text-[#0c3c78]'
                }`}
              >
                All Japan
              </button>
            </div>

            <div className="relative mb-1.5">
              <Search className="w-3 h-3 text-[#7a92b2] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={brandQuery}
                onChange={(e) => setBrandQuery(e.target.value)}
                placeholder="Search brand..."
                aria-label="Search car brand"
                className="w-full pl-7 pr-6 py-1.5 text-[11px] bg-[#f8fbff] border border-[#d6e3f4] rounded-lg text-[#0c0f16] placeholder:text-[#8aa0bc] focus:outline-none focus:bg-white focus:border-[#1557c0]"
              />
              {brandQuery && (
                <button
                  type="button"
                  onClick={() => setBrandQuery('')}
                  aria-label="Clear brand search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex-1 max-h-[185px] overflow-y-auto pr-0.5 space-y-0.5">
              {brandRows.length === 0 ? (
                <div className="py-6 text-center text-[11px] text-slate-400">
                  No matching brands
                </div>
              ) : (
                brandRows.map((brand) => {
                  const isSelected =
                    filters.make.toLowerCase() === brand.name.toLowerCase();
                  return (
                    <button
                      key={brand.name}
                      type="button"
                      onClick={() => {
                        setModelQuery('');
                        onChange({
                          make: isSelected ? 'ALL' : brand.name,
                          model: 'ALL',
                        });
                      }}
                      className={`w-full px-2 py-1.5 rounded-lg flex items-center justify-between gap-1.5 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#dceaff] text-[#0b3570]'
                          : 'hover:bg-[#f4f8ff] text-[#1e3554]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 border transition-colors ${
                            isSelected
                              ? 'bg-[#1557c0] border-[#1557c0] text-white'
                              : 'bg-white border-[#c3d5ec]'
                          }`}
                        >
                          {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </span>
                        <span className="w-6 h-4 inline-flex items-center justify-center shrink-0">
                          <MakeBrandLogo make={brand.name} />
                        </span>
                        <span className="text-[11px] font-extrabold uppercase tracking-tight truncate">
                          {brand.name}
                        </span>
                      </span>
                      {(countsVerified || brand.count > 0) && (
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold tabular-nums shrink-0 ${
                            isSelected
                              ? 'bg-[#c5dcfb] text-[#0c3c78]'
                              : 'bg-[#eef4fc] text-[#4a6280]'
                          }`}
                        >
                          {brand.count.toLocaleString()}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* COL 2: Model */}
          <div className="md:col-span-4 bg-white border border-[#dce6f4] rounded-xl p-2.5 flex flex-col">
            <div className="flex items-center justify-between gap-1.5 mb-2">
              <div className="flex items-center gap-1.5 min-w-0">
                {filters.make !== 'ALL' ? (
                  <MakeBrandLogo make={filters.make} />
                ) : (
                  <Car className="w-3.5 h-3.5 text-[#0c3c78] shrink-0" />
                )}
                <h3 className="text-xs font-extrabold text-[#0c0f16] truncate">
                  Model <span className="text-[#1557c0] uppercase">({activeMakeLabel})</span>
                </h3>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#e8f1fd] text-[#0c3c78] border border-[#c2d7f8] tabular-nums whitespace-nowrap shrink-0">
                {modelRows.length.toLocaleString()}
              </span>
            </div>

            <div className="relative mb-1.5">
              <Search className="w-3 h-3 text-[#7a92b2] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={modelQuery}
                onChange={(e) => setModelQuery(e.target.value)}
                placeholder="Search model..."
                aria-label="Search vehicle model"
                className="w-full pl-7 pr-6 py-1.5 text-[11px] bg-[#f8fbff] border border-[#d6e3f4] rounded-lg text-[#0c0f16] placeholder:text-[#8aa0bc] focus:outline-none focus:bg-white focus:border-[#1557c0]"
              />
              {modelQuery && (
                <button
                  type="button"
                  onClick={() => setModelQuery('')}
                  aria-label="Clear model search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex-1 max-h-[185px] overflow-y-auto pr-0.5 space-y-0.5">
              <button
                type="button"
                onClick={() => onChange({ model: 'ALL' })}
                className={`w-full px-2 py-1.5 rounded-lg flex items-center justify-between gap-1.5 text-left transition-colors cursor-pointer ${
                  filters.model === 'ALL'
                    ? 'bg-[#dceaff] text-[#0b3570]'
                    : 'hover:bg-[#f4f8ff] text-[#1e3554]'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 border transition-colors ${
                      filters.model === 'ALL'
                        ? 'bg-[#1557c0] border-[#1557c0] text-white'
                        : 'bg-white border-[#c3d5ec]'
                    }`}
                  >
                    {filters.model === 'ALL' && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </span>
                  <span className="text-[11px] font-extrabold truncate">
                    Any ({filters.make === 'ALL' ? 'All Makes' : `All ${filters.make}`})
                  </span>
                </span>
                {(countsVerified || activeMakeTotalCount > 0) && (
                  <span
                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold tabular-nums shrink-0 ${
                      filters.model === 'ALL'
                        ? 'bg-[#c5dcfb] text-[#0c3c78]'
                        : 'bg-[#eef4fc] text-[#4a6280]'
                    }`}
                  >
                    {activeMakeTotalCount.toLocaleString()}
                  </span>
                )}
              </button>

              {modelRows.length === 0 ? (
                <div className="py-5 text-center text-[11px] text-slate-400">
                  {filters.make === 'ALL'
                    ? 'Select a brand to browse models'
                    : `No models found for ${filters.make}`}
                </div>
              ) : (
                modelRows.map((mod) => {
                  const isSelected =
                    filters.model.toLowerCase() === mod.name.toLowerCase();
                  return (
                    <button
                      key={`${mod.name}-${mod.chassis || ''}`}
                      type="button"
                      onClick={() => onChange({ model: isSelected ? 'ALL' : mod.name })}
                      className={`w-full px-2 py-1.5 rounded-lg flex items-center justify-between gap-1.5 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#dceaff] text-[#0b3570]'
                          : 'hover:bg-[#f4f8ff] text-[#1e3554]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 border transition-colors ${
                            isSelected
                              ? 'bg-[#1557c0] border-[#1557c0] text-white'
                              : 'bg-white border-[#c3d5ec]'
                          }`}
                        >
                          {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </span>
                        <span className="text-[11px] truncate">
                          <span className="font-extrabold uppercase tracking-tight text-[#0c0f16]">
                            {mod.name}
                          </span>
                          {mod.chassis && (
                            <span className="ml-1 font-medium text-[#647b9c]">
                              ({mod.chassis})
                            </span>
                          )}
                        </span>
                      </span>
                      {(countsVerified || mod.count > 0) && (
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold tabular-nums shrink-0 ${
                            isSelected
                              ? 'bg-[#c5dcfb] text-[#0c3c78]'
                              : 'bg-[#eef4fc] text-[#4a6280]'
                          }`}
                        >
                          {mod.count.toLocaleString()}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* COL 3: Lot/Keyword + Quick Year & Mileage + SEARCH CTA + Advanced Toggle */}
          <div className="md:col-span-4 bg-white border border-[#dce6f4] rounded-xl p-2.5 flex flex-col justify-between gap-2.5">
            <div className="space-y-2.5">
              {/* Lot Number / Keyword */}
              <div>
                <label
                  htmlFor="tokyo-lot-number"
                  className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#0c0f16] mb-1"
                >
                  <Ticket className="w-3.5 h-3.5 text-[#0c3c78]" />
                  <span>Lot # / Chassis / Keyword</span>
                </label>
                <div className="relative">
                  <input
                    id="tokyo-lot-number"
                    type="text"
                    value={filters.searchQuery}
                    onChange={(e) => onChange({ searchQuery: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        onSearch();
                      }
                    }}
                    placeholder="e.g. 40218, ZN6, Hybrid..."
                    className="w-full px-2.5 pr-7 py-1.5 text-xs bg-[#f8fbff] border border-[#d6e3f4] rounded-lg text-[#0c0f16] placeholder:text-[#8aa0bc] focus:outline-none focus:bg-white focus:border-[#1557c0]"
                  />
                  {filters.searchQuery && (
                    <button
                      type="button"
                      onClick={() => onChange({ searchQuery: '' })}
                      aria-label="Clear keyword"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Quick Core Dropdowns: Year + Mileage */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="adv-year"
                    className="flex items-center gap-1 text-[10.5px] font-bold text-[#354c6b] mb-1"
                  >
                    <Calendar className="w-3 h-3 text-[#0c3c78] shrink-0" />
                    <span>Min Year</span>
                  </label>
                  <select
                    id="adv-year"
                    value={filters.yearMin}
                    onChange={(e) => onChange({ yearMin: e.target.value })}
                    className="w-full px-2 py-1.5 text-[11px] font-semibold bg-[#f8fbff] border border-[#d6e3f4] rounded-lg text-[#0c0f16] focus:outline-none focus:bg-white focus:border-[#1557c0] cursor-pointer"
                  >
                    {YEAR_OPTIONS.map((opt) => (
                      <option key={opt.value || 'any'} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="adv-mileage"
                    className="flex items-center gap-1 text-[10.5px] font-bold text-[#354c6b] mb-1"
                  >
                    <Gauge className="w-3 h-3 text-[#0c3c78] shrink-0" />
                    <span>Mileage</span>
                  </label>
                  <select
                    id="adv-mileage"
                    value={filters.maxMileageKm || ''}
                    onChange={(e) => onChange({ maxMileageKm: e.target.value })}
                    className="w-full px-2 py-1.5 text-[11px] font-semibold bg-[#f8fbff] border border-[#d6e3f4] rounded-lg text-[#0c0f16] focus:outline-none focus:bg-white focus:border-[#1557c0] cursor-pointer"
                  >
                    {MILEAGE_OPTIONS.map((opt) => (
                      <option key={opt.value || 'any'} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Action Buttons: Cobalt SEARCH + Advanced Filters Toggle */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={onSearch}
                className="w-full py-2.5 px-3.5 rounded-xl bg-gradient-to-r from-[#090b10] via-[#0f2f73] to-[#1557c0] hover:from-[#090b10] hover:to-[#0f3d8f] text-white font-extrabold text-xs tracking-wider uppercase flex items-center justify-between shadow-xs transition-all cursor-pointer"
              >
                <span className="w-4" aria-hidden="true" />
                <span className="inline-flex items-center gap-1.5">
                  <Search className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>
                    SEARCH
                    {typeof matchCount === 'number'
                      ? ` (${matchCount.toLocaleString()})`
                      : ''}
                  </span>
                </span>
                <ArrowRight className="w-3.5 h-3.5 stroke-[2.5]" />
              </button>

              <button
                type="button"
                onClick={() => setAdvancedOpen((v) => !v)}
                aria-expanded={advancedOpen}
                className="w-full px-2.5 py-1.5 rounded-lg border border-[#bdd4f5] bg-[#f4f8ff] hover:bg-[#e8f1fd] text-[#0c3c78] text-[11px] font-extrabold flex items-center justify-between transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <SlidersHorizontal className="w-3 h-3 text-[#1557c0]" />
                  <span>Advanced Filters</span>
                  {advancedActiveCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-[#1557c0] text-white font-mono text-[10px]">
                      {advancedActiveCount}
                    </span>
                  )}
                </span>
                {advancedOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-[#0c3c78]" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-[#0c3c78]" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible Full-Width 6-Filter Spec Drawer (Wide & Easy to Read) */}
        {advancedOpen && (
          <div className="bg-white border border-[#dce6f4] rounded-xl p-2.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {/* Price (JPY) */}
            <div>
              <label
                htmlFor="adv-price-jpy"
                className="flex items-center gap-1 text-[10.5px] font-bold text-[#354c6b] mb-1"
              >
                <Coins className="w-3 h-3 text-[#0c3c78] shrink-0" />
                <span>Price (JPY)</span>
              </label>
              <select
                id="adv-price-jpy"
                value={filters.priceJpyRange || 'ALL'}
                onChange={(e) => handlePriceJpyChange(e.target.value)}
                className="w-full px-2 py-1.5 text-[11px] font-semibold bg-[#f8fbff] border border-[#d6e3f4] rounded-lg text-[#0c0f16] focus:outline-none focus:bg-white focus:border-[#1557c0] cursor-pointer"
              >
                {PRICE_JPY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Body Type */}
            <div>
              <label
                htmlFor="adv-body-type"
                className="flex items-center gap-1 text-[10.5px] font-bold text-[#354c6b] mb-1"
              >
                <Car className="w-3 h-3 text-[#0c3c78] shrink-0" />
                <span>Body Type</span>
              </label>
              <select
                id="adv-body-type"
                value={filters.bodyType}
                onChange={(e) => onChange({ bodyType: e.target.value })}
                className="w-full px-2 py-1.5 text-[11px] font-semibold bg-[#f8fbff] border border-[#d6e3f4] rounded-lg text-[#0c0f16] focus:outline-none focus:bg-white focus:border-[#1557c0] cursor-pointer"
              >
                <option value="ALL">Any</option>
                {EXPORT_BODY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            {/* Transmission */}
            <div>
              <label
                htmlFor="adv-transmission"
                className="flex items-center gap-1 text-[10.5px] font-bold text-[#354c6b] mb-1"
              >
                <Settings2 className="w-3 h-3 text-[#0c3c78] shrink-0" />
                <span>Transmission</span>
              </label>
              <select
                id="adv-transmission"
                value={filters.transmission}
                onChange={(e) => onChange({ transmission: e.target.value })}
                className="w-full px-2 py-1.5 text-[11px] font-semibold bg-[#f8fbff] border border-[#d6e3f4] rounded-lg text-[#0c0f16] focus:outline-none focus:bg-white focus:border-[#1557c0] cursor-pointer"
              >
                {TRANSMISSION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Drive */}
            <div>
              <label
                htmlFor="adv-drive"
                className="flex items-center gap-1 text-[10.5px] font-bold text-[#354c6b] mb-1"
              >
                <Cog className="w-3 h-3 text-[#0c3c78] shrink-0" />
                <span>Drive</span>
              </label>
              <select
                id="adv-drive"
                value={filters.drivetrain || 'ALL'}
                onChange={(e) => onChange({ drivetrain: e.target.value })}
                className="w-full px-2 py-1.5 text-[11px] font-semibold bg-[#f8fbff] border border-[#d6e3f4] rounded-lg text-[#0c0f16] focus:outline-none focus:bg-white focus:border-[#1557c0] cursor-pointer"
              >
                {DRIVE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Engine (cc) */}
            <div>
              <label
                htmlFor="adv-engine"
                className="flex items-center gap-1 text-[10.5px] font-bold text-[#354c6b] mb-1"
              >
                <Cog className="w-3 h-3 text-[#0c3c78] shrink-0" />
                <span>Engine (cc)</span>
              </label>
              <select
                id="adv-engine"
                value={filters.engineCcRange || 'ALL'}
                onChange={(e) => onChange({ engineCcRange: e.target.value })}
                className="w-full px-2 py-1.5 text-[11px] font-semibold bg-[#f8fbff] border border-[#d6e3f4] rounded-lg text-[#0c0f16] focus:outline-none focus:bg-white focus:border-[#1557c0] cursor-pointer"
              >
                {ENGINE_CC_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Fuel */}
            <div>
              <label
                htmlFor="adv-fuel"
                className="flex items-center gap-1 text-[10.5px] font-bold text-[#354c6b] mb-1"
              >
                <Fuel className="w-3 h-3 text-[#0c3c78] shrink-0" />
                <span>Fuel</span>
              </label>
              <select
                id="adv-fuel"
                value={filters.fuel}
                onChange={(e) => onChange({ fuel: e.target.value })}
                className="w-full px-2 py-1.5 text-[11px] font-semibold bg-[#f8fbff] border border-[#d6e3f4] rounded-lg text-[#0c0f16] focus:outline-none focus:bg-white focus:border-[#1557c0] cursor-pointer"
              >
                {FUEL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
