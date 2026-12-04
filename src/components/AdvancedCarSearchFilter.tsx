import {
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  EXPORT_BODY_TYPES,
  EXPORT_MAKES,
  PRICE_TIERS,
  type CatalogFilterState,
} from '../utils/catalogFilterUtils';
import type { CatalogSourceMode, CurrencyCode } from '../types/portal';

interface AdvancedCarSearchFilterProps {
  filters: CatalogFilterState;
  sourceMode: CatalogSourceMode;
  currency: CurrencyCode;
  makeCounts: Record<string, number>;
  availableModels: { name: string; count?: number }[];
  countsVerified?: boolean;
  onChange: (patch: Partial<CatalogFilterState>) => void;
  onReset: () => void;
  onSearchSubmit?: () => void;
}

const YEAR_OPTIONS = Array.from({ length: 2026 - 1995 + 1 }, (_, i) => 2026 - i);

const MILEAGE_OPTIONS = [
  { value: '', label: 'Any Mileage' },
  { value: '20000', label: 'Under 20,000 km' },
  { value: '40000', label: 'Under 40,000 km' },
  { value: '60000', label: 'Under 60,000 km' },
  { value: '80000', label: 'Under 80,000 km' },
  { value: '100000', label: 'Under 100,000 km' },
  { value: '150000', label: 'Under 150,000 km' },
];

const FUEL_OPTIONS = ['Petrol', 'Hybrid', 'Diesel', 'Plug-in Hybrid', 'Electric'];
const TRANSMISSION_OPTIONS = ['Automatic', 'CVT', 'Manual'];
const DRIVETRAIN_OPTIONS = ['2WD', '4WD', 'AWD'];
const ENGINE_CC_OPTIONS = [
  { value: 'ALL', label: 'Any Engine CC' },
  { value: 'under_1000', label: 'Under 1,000 cc' },
  { value: '1000_1500', label: '1,000 – 1,500 cc' },
  { value: '1500_2000', label: '1,500 – 2,000 cc' },
  { value: '2000_3000', label: '2,000 – 3,000 cc' },
  { value: 'over_3000', label: 'Over 3,000 cc' },
];
const COLOR_OPTIONS = [
  { value: 'ALL', label: 'Any Color' },
  { value: 'white', label: 'White / Pearl' },
  { value: 'black', label: 'Black' },
  { value: 'silver', label: 'Silver' },
  { value: 'gray', label: 'Gray / Gunmetal' },
  { value: 'blue', label: 'Blue / Navy' },
  { value: 'red', label: 'Red / Wine' },
  { value: 'green', label: 'Green / Olive' },
  { value: 'brown', label: 'Brown / Gold / Beige' },
];
const JAPAN_PORTS = ['Yokohama', 'Nagoya', 'Kobe', 'Osaka', 'Hakata'];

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
  makeCounts,
  availableModels,
  countsVerified = true,
  onChange,
  onReset,
  onSearchSubmit,
}: AdvancedCarSearchFilterProps) {
  const [expanded, setExpanded] = useState(false);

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

  const activeMoreCount = useMemo(() => {
    let count = 0;
    if (filters.bodyType !== 'ALL') count++;
    if (filters.maxMileageKm) count++;
    if (filters.fuel !== 'ALL') count++;
    if (filters.transmission !== 'ALL') count++;
    if (filters.drivetrain && filters.drivetrain !== 'ALL') count++;
    if (filters.engineCcRange && filters.engineCcRange !== 'ALL') count++;
    if (filters.steering !== 'ALL') count++;
    if (filters.color && filters.color !== 'ALL') count++;
    if (filters.highGradeOnly) count++;
    if (filters.uhdPhotosOnly) count++;
    if (filters.originPort !== 'ALL') count++;
    if (filters.priceRange !== 'ALL') count++;
    return count;
  }, [filters]);

  const hasAnyActiveFilter = useMemo(() => {
    return Boolean(
      filters.searchQuery.trim() ||
        filters.make !== 'ALL' ||
        filters.model !== 'ALL' ||
        filters.yearMin ||
        filters.yearMax ||
        filters.priceMin ||
        filters.priceMax ||
        filters.todaysOfferOnly ||
        filters.listingType !== 'ALL' ||
        activeMoreCount > 0
    );
  }, [filters, activeMoreCount]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearchSubmit?.();
  };

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="Advanced car search filter"
      className="bg-white border border-[#E5E7EB] rounded-xl p-4 shadow-xs space-y-3.5"
    >
      {/* Top Row: Keyword, Make, Model, Year Range, Price Range */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
        {/* Keyword / Stock / Chassis / Lot */}
        <div className="sm:col-span-2 lg:col-span-3">
          <label
            htmlFor="adv-search-keyword"
            className="block text-[12px] font-semibold text-[#111827] mb-1"
          >
            Keyword / Chassis / Lot #
          </label>
          <div className="relative">
            <Search
              className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.75}
            />
            <input
              id="adv-search-keyword"
              type="text"
              value={filters.searchQuery}
              onChange={(e) => onChange({ searchQuery: e.target.value })}
              placeholder="e.g. Alphard, AAHH40W, Hybrid..."
              className="w-full h-10 pl-9 pr-8 text-[13px] bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] placeholder:text-[#6B7280] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20 transition-colors"
            />
            {filters.searchQuery && (
              <button
                type="button"
                aria-label="Clear keyword"
                onClick={() => onChange({ searchQuery: '' })}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-[#111827] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>
        </div>

        {/* Make */}
        <div className="lg:col-span-2">
          <label
            htmlFor="adv-search-make"
            className="block text-[12px] font-semibold text-[#111827] mb-1"
          >
            Make
          </label>
          <select
            id="adv-search-make"
            value={filters.make}
            onChange={(e) => onChange({ make: e.target.value, model: 'ALL' })}
            className="w-full h-10 px-3 text-[13px] bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20 cursor-pointer transition-colors"
          >
            <option value="ALL">All Makes</option>
            {sortedMakes.map(([mk, cnt]) => (
              <option key={mk} value={mk}>
                {mk}
                {countsVerified || cnt > 0 ? ` (${cnt.toLocaleString()})` : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Model */}
        <div className="lg:col-span-2">
          <label
            htmlFor="adv-search-model"
            className="block text-[12px] font-semibold text-[#111827] mb-1"
          >
            Model
          </label>
          <select
            id="adv-search-model"
            value={filters.model}
            onChange={(e) => onChange({ model: e.target.value })}
            disabled={availableModels.length === 0 && filters.model === 'ALL'}
            className="w-full h-10 px-3 text-[13px] bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20 disabled:bg-[#F7F8FA] disabled:text-[#6B7280] cursor-pointer transition-colors"
          >
            <option value="ALL">
              {filters.make === 'ALL' && availableModels.length === 0
                ? 'Select Make'
                : 'All Models'}
            </option>
            {availableModels.map((m) => (
              <option key={m.name} value={m.name}>
                {m.name}
                {typeof m.count === 'number' && m.count > 0 ? ` (${m.count.toLocaleString()})` : ''}
              </option>
            ))}
          </select>
        </div>

        {/* Year Range */}
        <div className="lg:col-span-2">
          <span className="block text-[12px] font-semibold text-[#111827] mb-1">
            Year Range
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            <select
              aria-label="Minimum year"
              value={filters.yearMin}
              onChange={(e) => onChange({ yearMin: e.target.value })}
              className="w-full h-10 px-2 text-[13px] tabular-nums bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20 cursor-pointer"
            >
              <option value="">From</option>
              {YEAR_OPTIONS.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
            <select
              aria-label="Maximum year"
              value={filters.yearMax}
              onChange={(e) => onChange({ yearMax: e.target.value })}
              className="w-full h-10 px-2 text-[13px] tabular-nums bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20 cursor-pointer"
            >
              <option value="">To</option>
              {YEAR_OPTIONS.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Price Range (Active Display Currency) */}
        <div className="sm:col-span-2 lg:col-span-3">
          <span className="block text-[12px] font-semibold text-[#111827] mb-1">
            Price Range ({currency})
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="number"
              min={0}
              step={500}
              aria-label={`Minimum price in ${currency}`}
              value={filters.priceMin || ''}
              onChange={(e) =>
                onChange({
                  priceMin: e.target.value,
                  priceRange: e.target.value ? 'ALL' : filters.priceRange,
                })
              }
              placeholder={`Min ${sym}`}
              className="w-full h-10 px-2.5 text-[13px] tabular-nums bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] placeholder:text-[#6B7280] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20"
            />
            <input
              type="number"
              min={0}
              step={500}
              aria-label={`Maximum price in ${currency}`}
              value={filters.priceMax || ''}
              onChange={(e) =>
                onChange({
                  priceMax: e.target.value,
                  priceRange: e.target.value ? 'ALL' : filters.priceRange,
                })
              }
              placeholder={`Max ${sym}`}
              className="w-full h-10 px-2.5 text-[13px] tabular-nums bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] placeholder:text-[#6B7280] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20"
            />
          </div>
        </div>
      </div>

      {/* Action Bar: More Filters Toggle + Reset + Search */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#E5E7EB]">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className={`inline-flex items-center gap-2 h-9 px-3.5 text-[13px] font-semibold rounded-[10px] border transition-colors cursor-pointer whitespace-nowrap ${
              expanded || activeMoreCount > 0
                ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                : 'bg-white text-[#111827] border-[#E5E7EB] hover:border-[#0B1B33]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            <span>More Filters</span>
            {activeMoreCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#C8102E] text-white text-[11px] font-semibold tabular-nums">
                {activeMoreCount}
              </span>
            )}
            {expanded ? (
              <ChevronUp className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            ) : (
              <ChevronDown className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            )}
          </button>

          {hasAnyActiveFilter && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-[13px] font-semibold text-[#6B7280] hover:text-[#C8102E] bg-[#F7F8FA] hover:bg-red-50 border border-[#E5E7EB] rounded-[10px] transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              <span>Reset All</span>
            </button>
          )}
        </div>

        <button
          type="submit"
          className="inline-flex items-center justify-center gap-2 h-9 px-5 text-[13px] font-semibold text-white bg-[#C8102E] hover:bg-[#A50D26] active:scale-[0.98] rounded-[10px] transition-all cursor-pointer whitespace-nowrap"
        >
          <Search className="w-4 h-4 shrink-0" strokeWidth={1.75} />
          <span>Search Cars</span>
        </button>
      </div>

      {/* Collapsible Detailed Specs Drawer */}
      {expanded && (
        <div className="pt-3.5 border-t border-[#E5E7EB] space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Body Type */}
            <div>
              <label
                htmlFor="adv-filter-body"
                className="block text-[12px] font-semibold text-[#111827] mb-1"
              >
                Body Type
              </label>
              <select
                id="adv-filter-body"
                value={filters.bodyType}
                onChange={(e) => onChange({ bodyType: e.target.value })}
                className="w-full h-10 px-3 text-[13px] bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20 cursor-pointer"
              >
                <option value="ALL">All Body Types</option>
                {EXPORT_BODY_TYPES.map((bt) => (
                  <option key={bt} value={bt}>
                    {bt}
                  </option>
                ))}
              </select>
            </div>

            {/* Max Mileage */}
            <div>
              <label
                htmlFor="adv-filter-mileage"
                className="block text-[12px] font-semibold text-[#111827] mb-1"
              >
                Max Mileage
              </label>
              <select
                id="adv-filter-mileage"
                value={filters.maxMileageKm || ''}
                onChange={(e) => onChange({ maxMileageKm: e.target.value })}
                className="w-full h-10 px-3 text-[13px] tabular-nums bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20 cursor-pointer"
              >
                {MILEAGE_OPTIONS.map((opt) => (
                  <option key={opt.value || 'any'} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Fuel Type */}
            <div>
              <label
                htmlFor="adv-filter-fuel"
                className="block text-[12px] font-semibold text-[#111827] mb-1"
              >
                Fuel Type
              </label>
              <select
                id="adv-filter-fuel"
                value={filters.fuel}
                onChange={(e) => onChange({ fuel: e.target.value })}
                className="w-full h-10 px-3 text-[13px] bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20 cursor-pointer"
              >
                <option value="ALL">All Fuel Types</option>
                {FUEL_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>

            {/* Transmission */}
            <div>
              <label
                htmlFor="adv-filter-trans"
                className="block text-[12px] font-semibold text-[#111827] mb-1"
              >
                Transmission
              </label>
              <select
                id="adv-filter-trans"
                value={filters.transmission}
                onChange={(e) => onChange({ transmission: e.target.value })}
                className="w-full h-10 px-3 text-[13px] bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20 cursor-pointer"
              >
                <option value="ALL">All Transmissions</option>
                {TRANSMISSION_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            {/* Drivetrain */}
            <div>
              <label
                htmlFor="adv-filter-drive"
                className="block text-[12px] font-semibold text-[#111827] mb-1"
              >
                Drivetrain
              </label>
              <select
                id="adv-filter-drive"
                value={filters.drivetrain || 'ALL'}
                onChange={(e) => onChange({ drivetrain: e.target.value })}
                className="w-full h-10 px-3 text-[13px] bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20 cursor-pointer"
              >
                <option value="ALL">All Drivetrains</option>
                {DRIVETRAIN_OPTIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            {/* Engine CC */}
            <div>
              <label
                htmlFor="adv-filter-cc"
                className="block text-[12px] font-semibold text-[#111827] mb-1"
              >
                Engine Size (CC)
              </label>
              <select
                id="adv-filter-cc"
                value={filters.engineCcRange || 'ALL'}
                onChange={(e) => onChange({ engineCcRange: e.target.value })}
                className="w-full h-10 px-3 text-[13px] bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20 cursor-pointer"
              >
                {ENGINE_CC_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Steering */}
            <div>
              <label
                htmlFor="adv-filter-steering"
                className="block text-[12px] font-semibold text-[#111827] mb-1"
              >
                Steering
              </label>
              <select
                id="adv-filter-steering"
                value={filters.steering}
                onChange={(e) =>
                  onChange({ steering: e.target.value as 'ALL' | 'RHD' | 'LHD' })
                }
                className="w-full h-10 px-3 text-[13px] bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20 cursor-pointer"
              >
                <option value="ALL">All (RHD &amp; LHD)</option>
                <option value="RHD">Right-Hand Drive (RHD)</option>
                <option value="LHD">Left-Hand Drive (LHD)</option>
              </select>
            </div>

            {/* Exterior Color */}
            <div>
              <label
                htmlFor="adv-filter-color"
                className="block text-[12px] font-semibold text-[#111827] mb-1"
              >
                Exterior Color
              </label>
              <select
                id="adv-filter-color"
                value={filters.color || 'ALL'}
                onChange={(e) => onChange({ color: e.target.value })}
                className="w-full h-10 px-3 text-[13px] bg-white border border-[#E5E7EB] rounded-[10px] text-[#111827] focus:outline-none focus:border-[#C8102E] focus:ring-2 focus:ring-[#C8102E]/20 cursor-pointer"
              >
                {COLOR_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Secondary Options Row: FOB Price Tier + Origin Port + Condition Checkboxes */}
          <div className="pt-3 border-t border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-2">
                <label
                  htmlFor="adv-filter-tier"
                  className="text-[12px] font-semibold text-[#6B7280] whitespace-nowrap"
                >
                  FOB Price Tier:
                </label>
                <select
                  id="adv-filter-tier"
                  value={filters.priceRange}
                  onChange={(e) =>
                    onChange({
                      priceRange: e.target.value,
                      priceMin: e.target.value !== 'ALL' ? '' : filters.priceMin,
                      priceMax: e.target.value !== 'ALL' ? '' : filters.priceMax,
                    })
                  }
                  className="h-9 px-2.5 text-[12px] bg-[#F7F8FA] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#C8102E] cursor-pointer"
                >
                  <option value="ALL">Any FOB Tier</option>
                  {PRICE_TIERS.map((tier) => (
                    <option key={tier.id} value={tier.id}>
                      {tier.label}
                    </option>
                  ))}
                </select>
              </div>

              {(sourceMode === 'curated' || sourceMode === 'live_auctions') && (
                <div className="inline-flex items-center gap-2">
                  <label
                    htmlFor="adv-filter-port"
                    className="text-[12px] font-semibold text-[#6B7280] whitespace-nowrap"
                  >
                    Japan Port:
                  </label>
                  <select
                    id="adv-filter-port"
                    value={filters.originPort}
                    onChange={(e) => onChange({ originPort: e.target.value })}
                    className="h-9 px-2.5 text-[12px] bg-[#F7F8FA] border border-[#E5E7EB] rounded-lg text-[#111827] focus:outline-none focus:border-[#C8102E] cursor-pointer"
                  >
                    <option value="ALL">All Japan Ports</option>
                    {JAPAN_PORTS.map((port) => (
                      <option key={port} value={port}>
                        {port}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-[13px] text-[#111827]">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={filters.highGradeOnly}
                  onChange={(e) => onChange({ highGradeOnly: e.target.checked })}
                  className="w-4 h-4 rounded accent-[#C8102E] cursor-pointer"
                />
                <span className="font-medium">Grade 4.5+ / Low Mileage</span>
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(filters.uhdPhotosOnly)}
                  onChange={(e) => onChange({ uhdPhotosOnly: e.target.checked })}
                  className="w-4 h-4 rounded accent-[#C8102E] cursor-pointer"
                />
                <span className="font-medium">Multi-Photo Gallery</span>
              </label>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
