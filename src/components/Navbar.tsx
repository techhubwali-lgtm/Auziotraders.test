import {
  Clock,
  LayoutDashboard,
  LogIn,
  LogOut,
  Mail,
  Menu,
  Phone,
  RefreshCw,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { buildDynamicCurrencyList } from '../data/currencies';
import { OFFICIAL_LOGO_URL } from '../data/landingDefaults';
import { isStaffRole } from '../data/permissions';
import { WORLD_COUNTRIES, getWorldCountryByCode } from '../data/worldCountriesPorts';
import type {
  AppView,
  CurrencyCode,
  LandingPageContent,
  LiveExchangeRateState,
  UserProfile,
  UserRole,
} from '../types/portal';
import { SearchableSelect, type SearchableOption } from './SearchableSelect';

interface NavbarProps {
  activeView: AppView;
  currency: CurrencyCode;
  selectedCountryCode: string;
  selectedPortId: string;
  liveFx: LiveExchangeRateState;
  landingContent: LandingPageContent;
  isAuthenticated: boolean;
  userRole: UserRole;
  userProfile: UserProfile | null;
  onNavigateView: (
    view: AppView,
    opts?: { sourceMode?: 'curated' | 'live_auctions'; anchor?: string }
  ) => void;
  onCurrencyChange: (code: CurrencyCode) => void;
  onCountryChange: (countryCode: string) => void;
  onPortChange: (portId: string) => void;
  onRefreshFx: () => void;
  onOpenLogin: (mode?: 'login' | 'signup') => void;
  onSignOut: () => void;
}

function formatFxTimestamp(iso: string | null): string {
  if (!iso) return 'Unavailable (USD base)';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    });
  } catch {
    return iso;
  }
}

export function Navbar({
  activeView,
  currency,
  selectedCountryCode,
  selectedPortId,
  liveFx,
  landingContent,
  isAuthenticated,
  userRole,
  userProfile,
  onNavigateView,
  onCurrencyChange,
  onCountryChange,
  onPortChange,
  onRefreshFx,
  onOpenLogin,
  onSignOut,
}: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [jstClock, setJstClock] = useState(() => {
    try {
      const now = new Date();
      const dateStr = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Tokyo',
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(now);
      const timeStr = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Tokyo',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(now);
      return { dateStr, timeStr };
    } catch {
      return { dateStr: 'Tokyo', timeStr: 'JST' };
    }
  });

  useEffect(() => {
    const timer = window.setInterval(() => {
      try {
        const now = new Date();
        const dateStr = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Tokyo',
          weekday: 'short',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }).format(now);
        const timeStr = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Tokyo',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(now);
        setJstClock({ dateStr, timeStr });
      } catch {
        // Ignore Intl error
      }
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const selectedCountry = useMemo(
    () => getWorldCountryByCode(selectedCountryCode),
    [selectedCountryCode]
  );

  const currencyOptions = useMemo<SearchableOption[]>(() => {
    const dynamicCurrencies = buildDynamicCurrencyList(liveFx.rates);
    return dynamicCurrencies.map((c) => {
      const rate = liveFx.rates[c.code];
      const hasRate = c.code === 'USD' || (typeof rate === 'number' && rate > 0);
      return {
        value: c.code,
        label: `${c.flag} ${c.code} (${c.symbol})`,
        sublabel: hasRate
          ? `${c.name}${c.code !== 'USD' && rate ? ` · 1 USD = ${rate.toFixed(rate >= 100 ? 1 : 2)} ${c.code}` : ''}`
          : `${c.name} · Live FX unavailable (shows USD)`,
        badge: c.popular ? 'Popular' : undefined,
        badgeTone: 'neutral',
        searchText: `${c.code} ${c.name} ${c.symbol}`,
      };
    });
  }, [liveFx.rates]);

  const countryOptions = useMemo<SearchableOption[]>(() => {
    return WORLD_COUNTRIES.map((c) => ({
      value: c.code,
      label: c.name,
      sublabel: `${c.region} · ${c.ports.length} port${c.ports.length === 1 ? '' : 's'}`,
      badge: c.supportedShipping ? 'Instant CIF' : 'Custom Quote',
      badgeTone: c.supportedShipping ? 'verified' : 'neutral',
      searchText: `${c.name} ${c.code} ${c.region}`,
    }));
  }, []);

  const portOptions = useMemo<SearchableOption[]>(() => {
    return selectedCountry.ports.map((p) => ({
      value: p.id,
      label: `${p.name}`,
      sublabel: `UN/LOCODE: ${p.unLocode}${p.corridorNote ? ` · ${p.corridorNote}` : ''}`,
      badge: p.rateAvailable ? 'Published Tariff' : 'Quote Required',
      badgeTone: p.rateAvailable ? 'verified' : 'neutral',
      searchText: `${p.name} ${p.unLocode} ${p.countryName}`,
    }));
  }, [selectedCountry]);

  const isStaffUser = isAuthenticated && isStaffRole(userRole);

  const dashboardView: AppView = isStaffUser ? 'staff_console' : 'customer_portal';

  const fxFooterNote = liveFx.ok ? (
    <div className="space-y-1">
      <div>
        Updated: <span className="font-mono text-slate-700">{formatFxTimestamp(liveFx.updatedAt)}</span>
        {liveFx.stale ? ' · Saved cache' : ''}
      </div>
      <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
        <span>{liveFx.supportedCount || Object.keys(liveFx.rates || {}).length} currencies · 24h cached</span>
        <a
          href="https://www.exchangerate-api.com"
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-[#c8102e] transition-colors"
        >
          Rates By Exchange Rate API
        </a>
      </div>
    </div>
  ) : (
    liveFx.error || liveFx.message || 'Live FX unavailable — showing saved USD prices.'
  );

  const navLinks: Array<{
    id: string;
    label: string;
    active: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'home',
      label: 'Home',
      active: activeView === 'home' || activeView === 'catalog',
      onClick: () => onNavigateView('home'),
    },
    {
      id: 'guide-services-about',
      label: 'Services',
      active: activeView === 'how_to_buy',
      onClick: () => onNavigateView('how_to_buy'),
    },
    {
      id: 'track',
      label: 'Track',
      active: activeView === 'track' || activeView === 'vessel_tracking',
      onClick: () => onNavigateView('track'),
    },
    {
      id: 'contact',
      label: 'Contact Us',
      active: false,
      onClick: () => onNavigateView('home', { anchor: 'contact' }),
    },
  ];

  return (
    <header className="sticky top-0 z-50 no-print shadow-md">
      {/* Top Utility Bar: Carbon Black with Crimson Red Accents */}
      <div className="bg-[#090b10] text-slate-200 border-b border-red-600/35">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          {/* Contact Information */}
          <div className="hidden md:flex items-center gap-4 text-slate-300">
            <a
              href={`tel:${landingContent.contactPhone.replace(/\s+/g, '')}`}
              className="inline-flex items-center gap-1.5 hover:text-red-400 transition-colors whitespace-nowrap"
            >
              <Phone className="w-3.5 h-3.5 text-[#dc2626]" />
              <span className="font-mono text-[11px]">{landingContent.contactPhone}</span>
            </a>
            <a
              href={`mailto:${landingContent.contactEmail}`}
              className="inline-flex items-center gap-1.5 hover:text-red-400 transition-colors whitespace-nowrap"
            >
              <Mail className="w-3.5 h-3.5 text-[#dc2626]" />
              <span>{landingContent.contactEmail}</span>
            </a>
          </div>

          {/* Global Currency, Country & Destination Port Selectors */}
          <div className="flex items-center gap-2 flex-wrap w-full md:w-auto justify-between md:justify-end">
            <div className="flex items-center gap-1.5 flex-wrap">
              <SearchableSelect
                ariaLabel="Select global currency"
                value={currency}
                options={currencyOptions}
                onChange={onCurrencyChange}
                searchPlaceholder="Search currency, code, symbol..."
                variant="dark"
                align="right"
                compact
                footerNote={fxFooterNote}
              />

              <SearchableSelect
                ariaLabel="Select destination country"
                value={selectedCountryCode}
                options={countryOptions}
                onChange={onCountryChange}
                searchPlaceholder="Search all countries..."
                variant="dark"
                align="right"
                triggerPrefix="To:"
                compact
              />

              <SearchableSelect
                ariaLabel="Select destination shipping port"
                value={selectedPortId}
                options={portOptions}
                onChange={onPortChange}
                searchPlaceholder="Search UN/LOCODE or port..."
                variant="dark"
                align="right"
                triggerPrefix="Port:"
                compact
              />

              <button
                type="button"
                onClick={onRefreshFx}
                title={
                  liveFx.ok
                    ? `Exchange rates updated ${formatFxTimestamp(liveFx.updatedAt)}. Click to refresh.`
                    : 'Refresh live exchange rates'
                }
                aria-label="Refresh live exchange rates"
                className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md border border-white/15 bg-[#121621] text-slate-300 hover:text-red-400 hover:border-red-500/50 transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${liveFx.loading ? 'animate-spin' : ''}`} />
                {liveFx.ok && liveFx.updatedAt && (
                  <span className="hidden xl:inline text-[10px] font-mono text-slate-400">
                    FX {formatFxTimestamp(liveFx.updatedAt)}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Navigation Bar — Carbon Black & Royal Blue with Crimson Red Accent */}
      <div className="bg-gradient-to-r from-[#090b10] via-[#0d1c3a] to-[#123d8a] text-white border-b-2 border-[#c8102e]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-[68px] flex items-center justify-between gap-4">
          {/* Official Brand Logo */}
          <button
            type="button"
            onClick={() => onNavigateView('home')}
            aria-label="Auzio Traders Home"
            className="flex items-center gap-3 shrink-0 cursor-pointer group focus:outline-none"
          >
            <span className="h-11 sm:h-12 w-[108px] sm:w-[120px] rounded-xl bg-white px-2 flex items-center justify-center overflow-hidden shadow-sm ring-1 ring-white/25 group-hover:ring-red-500/80 transition-all">
              <img
                src={OFFICIAL_LOGO_URL}
                alt="Auzio Traders official logo"
                className="w-[100px] sm:w-[112px] max-w-none h-auto object-contain transition-transform group-hover:scale-[1.03]"
              />
            </span>
            <div className="hidden sm:block text-left leading-tight">
              <div className="text-sm font-extrabold tracking-tight text-white">
                <span className="text-[#ef4444]">AUZIO</span> TRADERS
              </div>
              <div className="text-[10px] font-medium text-blue-200/85 tracking-wide uppercase">
                Japan Auto Export
              </div>
            </div>
          </button>

          {/* Desktop Primary Navigation (Clean Single-Line Links with Royal Blue Active State) */}
          <nav aria-label="Main navigation" className="hidden lg:flex items-center gap-1.5">
            {navLinks.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`px-3.5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  item.active
                    ? 'bg-[#1557c0] text-white shadow-sm ring-1 ring-blue-300/35'
                    : 'text-slate-200 hover:text-white hover:bg-white/10'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Live Japan Time (JST) Indicator */}
          <div className="hidden xl:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#090b10]/85 border border-blue-400/30 text-[11px] shrink-0">
            <Clock className="w-3.5 h-3.5 text-[#ef4444] shrink-0" />
            <div className="leading-tight">
              <div className="text-[9.5px] font-medium text-blue-200/80">Japan Time (JST)</div>
              <div className="font-semibold text-white tabular-nums whitespace-nowrap">
                {jstClock.dateStr}{' '}
                <span className="text-red-400 font-mono font-bold">{jstClock.timeStr}</span>
              </div>
            </div>
          </div>

          {/* Single Universal Login CTA (or authenticated Dashboard + Sign Out) */}
          <div className="flex items-center gap-2 shrink-0">
            {isAuthenticated ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigateView(dashboardView)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    activeView === dashboardView
                      ? 'bg-[#c8102e] text-white shadow-xs'
                      : 'bg-white text-[#090b10] hover:bg-blue-50'
                  }`}
                >
                  <LayoutDashboard className="w-3.5 h-3.5" />
                  <span>{userProfile?.displayName?.split(' ')[0] || 'Dashboard'}</span>
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  title="Sign out"
                  aria-label="Sign out"
                  className="p-2 rounded-xl border border-white/20 bg-white/10 text-slate-200 hover:text-white hover:bg-[#c8102e] hover:border-red-400/60 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenLogin('login')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white hover:bg-white/15 border border-white/25 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <LogIn className="w-4 h-4 text-blue-300" />
                  <span>Login</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLogin('signup')}
                  className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-gradient-to-r from-[#c8102e] to-[#dc2626] hover:from-[#a30d25] hover:to-[#b91c1c] text-white whitespace-nowrap shrink-0 transition-colors shadow-xs cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Sign Up</span>
                </button>
              </div>
            )}

            {/* Mobile & Tablet Hamburger Trigger */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="lg:hidden p-2 rounded-xl border border-white/20 bg-white/10 text-white hover:bg-white/20 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile / Tablet Responsive Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-white border-b border-[#dce6f4] shadow-xl">
          <div className="max-w-7xl mx-auto px-4 py-4 space-y-1">
            {navLinks.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.onClick();
                  setMobileMenuOpen(false);
                }}
                className={`w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                  item.active
                    ? 'bg-[#e8f0fe] text-[#0c3c78]'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                }`}
              >
                {item.label}
              </button>
            ))}

            {!isAuthenticated && (
              <div className="pt-3 mt-2 border-t border-slate-100 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onOpenLogin('login');
                    setMobileMenuOpen(false);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-300 text-slate-900 font-semibold text-sm cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Login</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenLogin('signup');
                    setMobileMenuOpen(false);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#c8102e] hover:bg-[#a30d25] text-white font-bold text-sm cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Sign Up</span>
                </button>
              </div>
            )}

            <div className="pt-3 mt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 px-2">
              <a
                href={`tel:${landingContent.contactPhone.replace(/\s+/g, '')}`}
                className="inline-flex items-center gap-1.5 hover:text-[#c8102e]"
              >
                <Phone className="w-3.5 h-3.5 text-[#c8102e]" />
                <span className="font-mono">{landingContent.contactPhone}</span>
              </a>
              <a
                href={`mailto:${landingContent.contactEmail}`}
                className="inline-flex items-center gap-1.5 hover:text-[#c8102e]"
              >
                <Mail className="w-3.5 h-3.5 text-[#c8102e]" />
                <span>{landingContent.contactEmail}</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
