import {
  LayoutDashboard,
  LogIn,
  LogOut,
  Mail,
  Menu,
  Phone,
  UserPlus,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { buildDynamicCurrencyList } from '../data/currencies';
import { OFFICIAL_LOGO_URL } from '../data/landingDefaults';
import { isStaffRole } from '../data/permissions';
import { WORLD_COUNTRIES, getWorldCountryByCode } from '../data/worldCountriesPorts';
import type {
  AppView,
  CompanySettings,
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
  settings: CompanySettings;
  landingContent: LandingPageContent;
  isAuthenticated: boolean;
  userRole: UserRole;
  userProfile: UserProfile | null;
  onNavigateView: (
    view: AppView,
    opts?: { sourceMode?: 'curated' | 'live_auctions' | 'dealer_stock' | 'jp_direct_dealers'; anchor?: string }
  ) => void;
  onCurrencyChange: (code: CurrencyCode) => void;
  onCountryChange: (countryCode: string) => void;
  onPortChange: (portId: string) => void;
  onOpenLogin: (mode?: 'login' | 'signup') => void;
  onSignOut: () => void;
}

const PRIORITY_CURRENCIES = ['GBP', 'USD', 'JPY', 'PKR', 'KES'];

export function Navbar({
  activeView,
  currency,
  selectedCountryCode,
  selectedPortId,
  liveFx,
  settings,
  landingContent,
  isAuthenticated,
  userRole,
  userProfile,
  onNavigateView,
  onCurrencyChange,
  onCountryChange,
  onPortChange,
  onOpenLogin,
  onSignOut,
}: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const selectedCountry = useMemo(
    () => getWorldCountryByCode(selectedCountryCode),
    [selectedCountryCode]
  );

  const currencyOptions = useMemo<SearchableOption[]>(() => {
    const dynamicCurrencies = buildDynamicCurrencyList(liveFx.rates);
    const ordered = [...dynamicCurrencies].sort((a, b) => {
      const ia = PRIORITY_CURRENCIES.indexOf(a.code);
      const ib = PRIORITY_CURRENCIES.indexOf(b.code);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.code.localeCompare(b.code);
    });
    return ordered.map((c) => {
      const rate = liveFx.rates[c.code];
      const hasRate = c.code === 'USD' || (typeof rate === 'number' && rate > 0);
      return {
        value: c.code,
        label: `${c.code} (${c.symbol})`,
        sublabel: hasRate
          ? `${c.name}${c.code !== 'USD' && rate ? ` · 1 USD = ${rate.toFixed(rate >= 100 ? 1 : 2)} ${c.code}` : ''}`
          : `${c.name} · Live rate loading`,
        badge: PRIORITY_CURRENCIES.includes(c.code) ? 'Primary' : undefined,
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
      badge: c.supportedShipping ? 'Tariff Ready' : 'Custom Quote',
      badgeTone: c.supportedShipping ? 'verified' : 'neutral',
      searchText: `${c.name} ${c.code} ${c.region}`,
    }));
  }, []);

  const portOptions = useMemo<SearchableOption[]>(() => {
    return selectedCountry.ports.map((p) => ({
      value: p.id,
      label: p.name,
      sublabel: `${p.unLocode}${p.corridorNote ? ` · ${p.corridorNote}` : ''}`,
      badge: p.rateAvailable ? 'Published' : 'Quote',
      badgeTone: p.rateAvailable ? 'verified' : 'neutral',
      searchText: `${p.name} ${p.unLocode} ${p.countryName}`,
    }));
  }, [selectedCountry]);

  const isStaffUser = isAuthenticated && isStaffRole(userRole);
  const dashboardView: AppView = isStaffUser ? 'staff_console' : 'customer_portal';

  const companyName = settings.companyName || 'Auzio Traders';
  const contactPhone = settings.supportPhone || landingContent.contactPhone || '';
  const contactEmail = settings.supportEmail || landingContent.contactEmail || '';
  const logoSrc = settings.logoUrl || OFFICIAL_LOGO_URL;

  const navLinks: Array<{
    id: string;
    label: string;
    active: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'home',
      label: 'Home',
      active: activeView === 'home',
      onClick: () => onNavigateView('home'),
    },
    {
      id: 'stock',
      label: 'Stock',
      active: activeView === 'catalog',
      onClick: () => onNavigateView('home', { sourceMode: 'curated', anchor: 'vehicle-catalog' }),
    },
    {
      id: 'auctions',
      label: 'Auctions',
      active: false,
      onClick: () =>
        onNavigateView('home', { sourceMode: 'live_auctions', anchor: 'vehicle-catalog' }),
    },
    {
      id: 'how-it-works',
      label: 'How It Works',
      active: activeView === 'how_to_buy',
      onClick: () => onNavigateView('how_to_buy'),
    },
    {
      id: 'shipping',
      label: 'Shipping',
      active: activeView === 'shipping',
      onClick: () => onNavigateView('shipping'),
    },
    {
      id: 'track',
      label: 'Track',
      active: activeView === 'track' || activeView === 'vessel_tracking',
      onClick: () => onNavigateView('track'),
    },
    {
      id: 'contact',
      label: 'Contact',
      active: false,
      onClick: () => onNavigateView('home', { anchor: 'contact' }),
    },
  ];

  return (
    <header className="sticky top-0 z-50 no-print bg-[#0B1B33] text-white border-b-2 border-[#C8102E] shadow-sm">
      {/* Compact Utility Bar */}
      <div className="bg-[#081326] border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="hidden md:flex items-center gap-4 text-slate-300">
            {contactPhone && (
              <a
                href={`tel:${contactPhone.replace(/\s+/g, '')}`}
                className="inline-flex items-center gap-1.5 hover:text-white transition-colors whitespace-nowrap"
              >
                <Phone className="w-3.5 h-3.5 text-[#C8102E]" />
                <span className="tabular-nums">{contactPhone}</span>
              </a>
            )}
            {contactEmail && (
              <a
                href={`mailto:${contactEmail}`}
                className="inline-flex items-center gap-1.5 hover:text-white transition-colors whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5 text-[#C8102E]" />
                <span>{contactEmail}</span>
              </a>
            )}
          </div>

          {/* Currency, Country & Port Selectors */}
          <div className="flex items-center gap-1.5 flex-wrap w-full md:w-auto justify-end">
            <SearchableSelect
              ariaLabel="Select display currency"
              value={currency}
              options={currencyOptions}
              onChange={onCurrencyChange}
              searchPlaceholder="Search currency (GBP, USD, JPY)..."
              variant="dark"
              align="right"
              compact
            />

            <SearchableSelect
              ariaLabel="Select destination country"
              value={selectedCountryCode}
              options={countryOptions}
              onChange={onCountryChange}
              searchPlaceholder="Search destination country..."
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
              searchPlaceholder="Search port or UN/LOCODE..."
              variant="dark"
              align="right"
              triggerPrefix="Port:"
              compact
            />
          </div>
        </div>
      </div>

      {/* Main Navy Navigation Row */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        {/* Uncut Brand Logo */}
        <button
          type="button"
          onClick={() => onNavigateView('home')}
          aria-label={`${companyName} Home`}
          className="flex items-center gap-3 shrink-0 cursor-pointer focus:outline-none"
        >
          <span className="h-11 px-2.5 rounded-lg bg-white flex items-center justify-center shrink-0">
            <img
              src={logoSrc}
              alt={`${companyName} logo`}
              className="h-9 w-auto object-contain"
            />
          </span>
          <div className="hidden sm:block text-left leading-tight">
            <div className="text-sm font-bold tracking-tight text-white">
              {companyName}
            </div>
            <div className="text-xs text-slate-300">
              Japan Auto Export
            </div>
          </div>
        </button>

        {/* Desktop Nav Links */}
        <nav aria-label="Main navigation" className="hidden lg:flex items-center gap-1">
          {navLinks.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className={`px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                item.active
                  ? 'bg-white/15 text-white font-semibold'
                  : 'text-slate-200 hover:text-white hover:bg-white/10'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Auth / Portal Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {isAuthenticated ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigateView(dashboardView)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  activeView === dashboardView
                    ? 'bg-[#C8102E] text-white'
                    : 'bg-white text-[#0B1B33] hover:bg-slate-100'
                }`}
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                <span>
                  {isStaffUser
                    ? 'Staff Console'
                    : userProfile?.displayName?.split(' ')[0] || 'My Portal'}
                </span>
              </button>
              <button
                type="button"
                onClick={onSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="p-2 rounded-lg border border-white/20 bg-white/5 text-slate-200 hover:text-white hover:bg-[#C8102E] hover:border-[#C8102E] transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenLogin('login')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium text-white hover:bg-white/10 border border-white/20 whitespace-nowrap transition-colors cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>Login</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenLogin('signup')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-[#C8102E] hover:bg-[#A60D26] text-white whitespace-nowrap transition-colors cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>Sign Up</span>
              </button>
            </div>
          )}

          {/* Mobile Menu Trigger */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            className="lg:hidden p-2 rounded-lg border border-white/20 bg-white/10 text-white hover:bg-white/20 cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-white text-[#111827] border-b border-[#E5E7EB] shadow-lg">
          <div className="max-w-7xl mx-auto px-4 py-4 space-y-1">
            {navLinks.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.onClick();
                  setMobileMenuOpen(false);
                }}
                className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  item.active
                    ? 'bg-[#F7F8FA] text-[#C8102E] font-semibold'
                    : 'text-[#111827] hover:bg-[#F7F8FA]'
                }`}
              >
                {item.label}
              </button>
            ))}

            {!isAuthenticated && (
              <div className="pt-3 mt-2 border-t border-[#E5E7EB] grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onOpenLogin('login');
                    setMobileMenuOpen(false);
                  }}
                  className="auzio-btn-secondary w-full"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenLogin('signup');
                    setMobileMenuOpen(false);
                  }}
                  className="auzio-btn-primary w-full"
                >
                  Sign Up
                </button>
              </div>
            )}

            {(contactPhone || contactEmail) && (
              <div className="pt-3 mt-3 border-t border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280] px-1">
                {contactPhone && (
                  <a
                    href={`tel:${contactPhone.replace(/\s+/g, '')}`}
                    className="inline-flex items-center gap-1.5 hover:text-[#C8102E]"
                  >
                    <Phone className="w-3.5 h-3.5 text-[#C8102E]" />
                    <span className="tabular-nums">{contactPhone}</span>
                  </a>
                )}
                {contactEmail && (
                  <a
                    href={`mailto:${contactEmail}`}
                    className="inline-flex items-center gap-1.5 hover:text-[#C8102E]"
                  >
                    <Mail className="w-3.5 h-3.5 text-[#C8102E]" />
                    <span>{contactEmail}</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
