import {
  Loader2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useMemo } from 'react';
import {
  EXPORT_BODY_TYPES,
  EXPORT_MAKES,
  type AuctionMinGradeFilter,
  type CatalogFilterState,
  type CatalogSortKey,
} from '../utils/catalogFilterUtils';
import type { CatalogSourceMode, CurrencyCode } from '../types/portal';

interface AdvancedCarSearchFilterProps {
  filters: CatalogFilterState;
  sourceMode: CatalogSourceMode;
  currency: CurrencyCode;
  sortBy: CatalogSortKey;
  makeCounts: Record<string, number>;
  availableModels: { name: string; count?: number }[];
  countsVerified?: boolean;
  isSearchingLive?: boolean;
  onChange: (patch: Partial<CatalogFilterState>) => void;
  onSortChange: (sort: CatalogSortKey) => void;
  onReset: () => void;
  onSearchSubmit?: () => void;
}

const YEAR_OPTIONS = Array.from({ length: 2026 - 1995 + 1 }, (_, i) => 2026 - i);

const PRIMARY_BODY_TYPES = [
  'SUV',
  'Sedan',
  'Pickup',
  'Van',
  'Hatchback',
  'Coupe',
  'Truck',
];

const ALL_BODY_TYPES = [
  ...PRIMARY_BODY_TYPES,
  ...EXPORT_BODY_TYPES.filter((b) => !PRIMARY_BODY_TYPES.includes(b)),
];

const GRADE_OPTIONS: { value: AuctionMinGradeFilter; label: string }[] = [
  { value: 'ALL', label: 'All Grades' },
  { value: '5', label: 'Grade 5 / S' },
  { value: '4.5', label: 'Grade 4.5+' },
  { value: '4', label: 'Grade 4+' },
  { value: '3.5', label: 'Grade 3.5+' },
];

const MILEAGE_OPTIONS = [
  { value: '', label: 'Any Mileage' },
  { value: '20000', label: 'Under 20,000 km' },
  { value: '40000', label: 'Under 40,000 km' },
  { value: '60000', label: 'Under 60,000 km' },
  { value: '80000', label: 'Under 80,000 km' },
  { value: '100000', label: 'Under 100,000 km' },
  { value: '150000', label: 'Under 150,000 km' },
];

const FUEL_OPTIONS = ['Hybrid', 'Petrol', 'Diesel', 'Electric', 'Plug-in Hybrid'];
const TRANSMISSION_OPTIONS = ['Automatic', 'Manual', 'CVT'];

const CURRENCY_SYMBOL: Record<string, string> = {
  GBP: '£',
  USD: '$',
  EUR: '€',
  JPY: '¥',
  AUD: 'A$',
  NZD: 'NZ$',
  CAD: 'C$',
  AED: 'AED ',
  ZAR: 'R',
  KES: 'KSh ',
  PKR: 'Rs ',
};

export function AdvancedCarSearchFilter({
  filters,
  sourceMode,
  currency,
  sortBy,
  makeCounts,
  availableModels,
  countsVerified = true,
  isSearchingLive = false,
  onChange,
  onSortChange,
  onReset,
  onSearchSubmit,
}: AdvancedCarSearchFilterProps) {
  const sym = CURRENCY_SYMBOL[currency] || `${currency} `;

  // Merge standard EXPORT_MAKES with any extra makes present in the active dataset
  const sortedMakes = useMemo(() => {
    const map = new Map<string, number>();
    for (const mk of EXPORT_MAKES) {
      map.set(mk, 0);
    }
    for (const [mk, cnt] of Object.entries(makeCounts)) {
      if (!mk.trim()) continue;
      const existingKey = Array.from(map.keys()).find(
        (k) => k.toLowerCase() === mk.toLowerCase()
      );
      if (existingKey) {
        map.set(existingKey, cnt);
      } else if (cnt > 0) {
        map.set(mk, cnt);
      }
    }
    return Array.from(map.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0]);
    });
  }, [makeCounts]);

  const effectiveGrade: AuctionMinGradeFilter =
    filters.minGrade && filters.minGrade !== 'ALL'
      ? filters.minGrade
      : filters.highGradeOnly
        ? '4.5'
        : 'ALL';

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.searchQuery.trim()) count++;
    if (filters.make !== 'ALL') count++;
    if (filters.model !== 'ALL' && filters.model.trim()) count++;
    if (filters.bodyType !== 'ALL') count++;
    if (effectiveGrade !== 'ALL') count++;
    if (filters.fuel !== 'ALL') count++;
    if (filters.transmission !== 'ALL') count++;
    if (filters.yearMin || filters.yearMax) count++;
    if (filters.maxMileageKm) count++;
    if (filters.priceMin || filters.priceMax || filters.priceRange !== 'ALL') count++;
    if (filters.todaysOfferOnly) count++;
    if (filters.listingType !== 'ALL') count++;
    if (filters.originPort !== 'ALL') count++;
    if (filters.steering !== 'ALL') count++;
    if (filters.drivetrain && filters.drivetrain !== 'ALL') count++;
    if (filters.color && filters.color !== 'ALL') count++;
    return count;
  }, [filters, effectiveGrade]);

  const handleGradeChange = (nextGrade: AuctionMinGradeFilter) => {
    onChange({
      minGrade: nextGrade,
      highGradeOnly: nextGrade === '4.5' || nextGrade === '5',
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearchSubmit?.();
  };

  const sourceSubtitle =
    sourceMode === 'jp_direct_dealers'
      ? `Querying Japan Direct Stock Network with estimated landed pricing in ${currency}`
      : sourceMode === 'dealer_stock'
        ? `Filtering Goo-net & CarSensor portal stock with estimated landed pricing in ${currency}`
        : sourceMode === 'live_auctions'
          ? `Filtering live Japanese auction lanes with CIF estimates in ${currency}`
          : `Filter by make, model, grade, drivetrain specs & landed budget in ${currency}`;

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="Advanced car search filter"
      className="bg-white border border-[#E5E7EB] rounded-2xl p-4 sm:p-5 shadow-xs space-y-4"
    >
      {/* Header Row: Title + Active Count + Sort Selector + Reset */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E7EB]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#0B1B33] text-white flex items-center justify-center shrink-0">
            <SlidersHorizontal className="w-4 h-4" strokeWidth={1.75} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-[14px] font-bold text-[#0F172A] tracking-tight">
                Advanced Search Filter
              </h3>
              {activeFilterCount > 0 && (
                <span className="tabular-nums text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FEF2F2] text-[#C8102E] border border-[#FECACA]">
                  {activeFilterCount} active
                </span>
              )}
            </div>
            <p className="text-[12px] text-[#64748B] truncate">
              {sourceSubtitle}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label htmlFor="adv-sort-select" className="sr-only">
            Sort vehicles
          </label>
          <select
            id="adv-sort-select"
            aria-label="Sort vehicles"
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value as CatalogSortKey)}
            className="h-9 px-3 text-[12.5px] font-semibold bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#C8102E] cursor-pointer"
          >
            <option value="featured">Sort: Featured</option>
            <option value="fob_asc">Price: Low to High</option>
            <option value="fob_desc">Price: High to Low</option>
            <option value="year_desc">Year: Newest First</option>
            <option value="mileage_asc">Mileage: Lowest First</option>
          </select>

          <button
            type="button"
            onClick={onReset}
            disabled={activeFilterCount === 0 && sortBy === 'featured'}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-[12.5px] font-semibold text-[#475569] hover:text-[#0F172A] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E2E8F0] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Row 1: Keyword / Chassis / Lot #, Make, Model, Body Type, Auction / Condition Grade */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
        {/* 1. Keyword / Chassis / Lot # */}
        <div className="sm:col-span-2 lg:col-span-3">
          <label
            htmlFor="adv-search-keyword"
            className="block text-[11.5px] font-semibold text-[#334155] mb-1"
          >
            Keyword / Chassis / Lot #
          </label>
          <div className="relative">
            <Search
              className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.75}
            />
            <input
              id="adv-search-keyword"
              type="text"
              value={filters.searchQuery}
              onChange={(e) => onChange({ searchQuery: e.target.value })}
              placeholder="Prado, HiAce, Alphard..."
              className="w-full h-10 pl-9 pr-8 text-[13px] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 transition-colors"
            />
            {filters.searchQuery && (
              <button
                type="button"
                aria-label="Clear keyword"
                onClick={() => onChange({ searchQuery: '' })}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>
        </div>

        {/* 2. All Makes (English / JP) */}
        <div className="lg:col-span-3">
          <label
            htmlFor="adv-search-make"
            className="block text-[11.5px] font-semibold text-[#334155] mb-1"
          >
            Make (English / JP)
          </label>
          <select
            id="adv-search-make"
            value={filters.make}
            onChange={(e) => onChange({ make: e.target.value, model: 'ALL' })}
            className="w-full h-10 px-3 text-[13px] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 cursor-pointer transition-colors"
          >
            <option value="ALL">All Makes (English / JP)</option>
            {sortedMakes.map(([mk, cnt]) => (
              <option key={mk} value={mk}>
                {mk}
                {countsVerified || cnt > 0 ? ` (${cnt.toLocaleString()})` : ''}
              </option>
            ))}
          </select>
        </div>

        {/* 3. Model (dynamically filtered by Make, or free-text when list is empty) */}
        <div className="lg:col-span-2">
          <label
            htmlFor="adv-search-model"
            className="block text-[11.5px] font-semibold text-[#334155] mb-1"
          >
            Model
          </label>
          {availableModels.length > 0 ? (
            <select
              id="adv-search-model"
              value={filters.model}
              onChange={(e) => onChange({ model: e.target.value })}
              className="w-full h-10 px-3 text-[13px] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 cursor-pointer transition-colors"
            >
              <option value="ALL">
                {filters.make === 'ALL' ? 'All Models' : `All ${filters.make} Models`}
              </option>
              {availableModels.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.name}
                  {typeof m.count === 'number' && m.count > 0
                    ? ` (${m.count.toLocaleString()})`
                    : ''}
                </option>
              ))}
            </select>
          ) : (
            <input
              id="adv-search-model"
              type="text"
              value={filters.model === 'ALL' ? '' : filters.model}
              onChange={(e) => onChange({ model: e.target.value.trim() || 'ALL' })}
              placeholder="Any Model..."
              className="w-full h-10 px-3 text-[13px] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 transition-colors"
            />
          )}
        </div>

        {/* 4. All Body Types */}
        <div className="lg:col-span-2">
          <label
            htmlFor="adv-search-body"
            className="block text-[11.5px] font-semibold text-[#334155] mb-1"
          >
            Body Type
          </label>
          <select
            id="adv-search-body"
            value={filters.bodyType}
            onChange={(e) => onChange({ bodyType: e.target.value })}
            className="w-full h-10 px-3 text-[13px] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 cursor-pointer transition-colors"
          >
            <option value="ALL">All Body Types</option>
            {ALL_BODY_TYPES.map((body) => (
              <option key={body} value={body}>
                {body}
              </option>
            ))}
          </select>
        </div>

        {/* 5. Auction / Condition Grade */}
        <div className="lg:col-span-2">
          <label
            htmlFor="adv-search-grade"
            className="block text-[11.5px] font-semibold text-[#334155] mb-1"
          >
            Auction / Condition Grade
          </label>
          <select
            id="adv-search-grade"
            value={effectiveGrade}
            onChange={(e) => handleGradeChange(e.target.value as AuctionMinGradeFilter)}
            className="w-full h-10 px-3 text-[13px] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 cursor-pointer transition-colors"
          >
            {GRADE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Row 2: Fuel, Transmission, Min-Max Year, Max Mileage, Price Range, Search Full Japan Stock CTA */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1.05fr)_minmax(0,1.25fr)_auto] gap-3 items-end">
        {/* 1. All Fuel Types */}
        <div>
          <label
            htmlFor="adv-search-fuel"
            className="block text-[11.5px] font-semibold text-[#334155] mb-1"
          >
            Fuel Type
          </label>
          <select
            id="adv-search-fuel"
            value={filters.fuel}
            onChange={(e) => onChange({ fuel: e.target.value })}
            className="w-full h-10 px-2.5 text-[13px] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 cursor-pointer transition-colors"
          >
            <option value="ALL">All Fuel Types</option>
            {FUEL_OPTIONS.map((fuel) => (
              <option key={fuel} value={fuel}>
                {fuel}
              </option>
            ))}
          </select>
        </div>

        {/* 2. All Transmissions */}
        <div>
          <label
            htmlFor="adv-search-trans"
            className="block text-[11.5px] font-semibold text-[#334155] mb-1"
          >
            Transmission
          </label>
          <select
            id="adv-search-trans"
            value={filters.transmission}
            onChange={(e) => onChange({ transmission: e.target.value })}
            className="w-full h-10 px-2.5 text-[13px] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 cursor-pointer transition-colors"
          >
            <option value="ALL">All Transmissions</option>
            {TRANSMISSION_OPTIONS.map((trans) => (
              <option key={trans} value={trans}>
                {trans}
              </option>
            ))}
          </select>
        </div>

        {/* 3. Min Year – Max Year */}
        <div>
          <span className="block text-[11.5px] font-semibold text-[#334155] mb-1">
            Year Range
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            <select
              aria-label="Minimum year"
              value={filters.yearMin}
              onChange={(e) => onChange({ yearMin: e.target.value })}
              className="w-full h-10 px-2 text-[12.5px] tabular-nums bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#C8102E] cursor-pointer"
            >
              <option value="">Min Year</option>
              {YEAR_OPTIONS.map((yr) => (
                <option key={yr} value={String(yr)}>
                  {yr}
                </option>
              ))}
            </select>
            <select
              aria-label="Maximum year"
              value={filters.yearMax}
              onChange={(e) => onChange({ yearMax: e.target.value })}
              className="w-full h-10 px-2 text-[12.5px] tabular-nums bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#C8102E] cursor-pointer"
            >
              <option value="">Max Year</option>
              {YEAR_OPTIONS.map((yr) => (
                <option key={yr} value={String(yr)}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 4. Max Mileage (km) */}
        <div>
          <label
            htmlFor="adv-search-mileage"
            className="block text-[11.5px] font-semibold text-[#334155] mb-1"
          >
            Max Mileage (km)
          </label>
          <select
            id="adv-search-mileage"
            value={filters.maxMileageKm || ''}
            onChange={(e) => onChange({ maxMileageKm: e.target.value })}
            className="w-full h-10 px-2.5 text-[12.5px] tabular-nums bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:bg-white focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/15 cursor-pointer transition-colors"
          >
            {MILEAGE_OPTIONS.map((opt) => (
              <option key={opt.value || 'any'} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* 5. Price Range (Min – Max in selected currency) */}
        <div>
          <span className="block text-[11.5px] font-semibold text-[#334155] mb-1">
            Price Range ({currency})
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="number"
              min={0}
              step={500}
              aria-label={`Minimum price in ${currency}`}
              value={filters.priceMin || ''}
              onChange={(e) => onChange({ priceMin: e.target.value, priceRange: 'ALL' })}
              placeholder={`Min ${sym}`}
              className="w-full h-10 px-2.5 text-[12.5px] tabular-nums bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:outline-none focus:border-[#C8102E]"
            />
            <input
              type="number"
              min={0}
              step={500}
              aria-label={`Maximum price in ${currency}`}
              value={filters.priceMax || ''}
              onChange={(e) => onChange({ priceMax: e.target.value, priceRange: 'ALL' })}
              placeholder={`Max ${sym}`}
              className="w-full h-10 px-2.5 text-[12.5px] tabular-nums bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:outline-none focus:border-[#C8102E]"
            />
          </div>
        </div>

        {/* 6. Prominent Crimson Search Full Japan Stock CTA */}
        <div className="sm:col-span-2 md:col-span-3 xl:col-span-1">
          <button
            type="submit"
            disabled={isSearchingLive}
            className="w-full h-10 px-4 bg-[#C8102E] hover:bg-[#A30D25] active:bg-[#8B0B1F] text-white text-[13px] font-bold rounded-lg shadow-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-65"
          >
            {isSearchingLive ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" strokeWidth={2} />
            ) : (
              <Search className="w-4 h-4 shrink-0" strokeWidth={2} />
            )}
            <span>Search Full Japan Stock</span>
          </button>
        </div>
      </div>
    </form>
  );
}
