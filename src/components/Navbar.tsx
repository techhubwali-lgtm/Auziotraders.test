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
import { useEffect, useMemo, useState } from 'react';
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
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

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
      id: 'services',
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
      label: 'Contact',
      active: false,
      onClick: () => onNavigateView('home', { anchor: 'contact' }),
    },
  ];

  return (
    <header
      className={`sticky top-0 z-50 no-print bg-[#0B1B33] text-white border-b border-white/10 transition-shadow duration-200 ${
        scrolled ? 'shadow-lg shadow-[#0B1B33]/25' : ''
      }`}
    >
      {/* Top Utility Bar (Navy-2) */}
      <div className="bg-[#13284A] border-b border-white/10">
        <div className="auzio-container py-2 flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <div className="hidden md:flex items-center gap-5 text-[#CBD5E1]">
            {contactPhone && (
              <a
                href={`tel:${contactPhone.replace(/\s+/g, '')}`}
                className="inline-flex items-center gap-2 hover:text-white transition-colors whitespace-nowrap"
              >
                <Phone className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                <span className="tabular-nums">{contactPhone}</span>
              </a>
            )}
            {contactEmail && (
              <a
                href={`mailto:${contactEmail}`}
                className="inline-flex items-center gap-2 hover:text-white transition-colors whitespace-nowrap"
              >
                <Mail className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                <span>{contactEmail}</span>
              </a>
            )}
          </div>

          {/* Currency, Country & Port Selectors */}
          <div className="flex items-center gap-2 flex-wrap w-full md:w-auto justify-end">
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

      {/* Main Navy Header Row (shrinks subtly on scroll) */}
      <div
        className={`auzio-container flex items-center justify-between gap-4 transition-[height] duration-200 ${
          scrolled ? 'h-16' : 'h-[72px]'
        }`}
      >
        {/* Crisp 40px High Brand Logo */}
        <button
          type="button"
          onClick={() => onNavigateView('home')}
          aria-label={`${companyName} Home`}
          className="flex items-center gap-3 shrink-0 cursor-pointer focus:outline-none"
        >
          <span className="h-11 px-2.5 rounded-[10px] bg-white flex items-center justify-center shrink-0">
            <img
              src={logoSrc}
              alt={`${companyName} logo`}
              className="h-10 w-auto object-contain"
            />
          </span>
          <div className="hidden sm:block text-left leading-tight">
            <div className="text-[15px] font-bold tracking-tight text-white">
              {companyName}
            </div>
            <div className="text-[12px] text-[#CBD5E1]">Japan Auto Export</div>
          </div>
        </button>

        {/* Centered Desktop Navigation (4 Links: Home, Services, Track, Contact) */}
        <nav aria-label="Main navigation" className="hidden lg:flex items-center gap-1">
          {navLinks.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className={`relative px-4 py-2 rounded-[10px] text-[14px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                item.active
                  ? 'text-white bg-[#13284A]'
                  : 'text-[#CBD5E1] hover:text-white hover:bg-white/10'
              }`}
            >
              {item.label}
              {item.active && (
                <span className="absolute inset-x-4 -bottom-0.5 h-[2px] rounded-full bg-[#C8102E]" />
              )}
            </button>
          ))}
        </nav>

        {/* Right Side: Login / Dashboard Ghost Button + Staff Console (Staff Only) */}
        <div className="flex items-center gap-2 shrink-0">
          {isAuthenticated ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigateView(dashboardView)}
                className={`auzio-btn auzio-btn-admin ${
                  activeView === dashboardView ? 'auzio-btn-primary' : 'auzio-btn-ghost'
                }`}
              >
                <LayoutDashboard className="w-4 h-4" strokeWidth={1.75} />
                <span>
                  {isStaffUser
                    ? 'Staff Console'
                    : userProfile?.displayName?.split(' ')[0] || 'My Dashboard'}
                </span>
              </button>
              <button
                type="button"
                onClick={onSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="w-10 h-10 rounded-[10px] border border-white/25 text-[#CBD5E1] hover:text-white hover:bg-[#C8102E] hover:border-[#C8102E] flex items-center justify-center transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenLogin('login')}
                className="auzio-btn auzio-btn-admin auzio-btn-ghost"
              >
                <LogIn className="w-4 h-4" strokeWidth={1.75} />
                <span>Login</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenLogin('signup')}
                className="hidden sm:inline-flex auzio-btn auzio-btn-admin auzio-btn-primary"
              >
                <UserPlus className="w-4 h-4" strokeWidth={1.75} />
                <span>Sign Up</span>
              </button>
            </div>
          )}

          {/* Mobile Hamburger Menu Trigger */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileMenuOpen}
            className="lg:hidden w-10 h-10 rounded-[10px] border border-white/25 bg-[#13284A] text-white hover:bg-white/15 flex items-center justify-center cursor-pointer"
          >
            <Menu className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Full-Height Navy Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-[#0B1B33]/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="auzio-drawer-in relative w-full max-w-[320px] h-full bg-[#0B1B33] text-white border-l border-white/10 shadow-2xl flex flex-col justify-between p-6 overflow-y-auto">
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/10">
                <span className="h-10 px-2 rounded-[10px] bg-white inline-flex items-center justify-center">
                  <img
                    src={logoSrc}
                    alt={`${companyName} logo`}
                    className="h-8 w-auto object-contain"
                  />
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="w-10 h-10 rounded-[10px] border border-white/20 text-[#CBD5E1] hover:text-white hover:bg-white/10 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-5 h-5" strokeWidth={1.75} />
                </button>
              </div>

              <nav className="space-y-1.5" aria-label="Mobile navigation">
                {navLinks.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      item.onClick();
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full text-left px-4 py-3 rounded-[10px] text-[16px] font-semibold transition-colors cursor-pointer flex items-center justify-between ${
                      item.active
                        ? 'bg-[#13284A] text-white border-l-[3px] border-[#C8102E]'
                        : 'text-[#CBD5E1] hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span>{item.label}</span>
                  </button>
                ))}
              </nav>

              {!isAuthenticated ? (
                <div className="pt-4 border-t border-white/10 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      onOpenLogin('login');
                      setMobileMenuOpen(false);
                    }}
                    className="auzio-btn auzio-btn-ghost w-full"
                  >
                    <LogIn className="w-4 h-4" strokeWidth={1.75} />
                    <span>Login</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenLogin('signup');
                      setMobileMenuOpen(false);
                    }}
                    className="auzio-btn auzio-btn-primary w-full"
                  >
                    <UserPlus className="w-4 h-4" strokeWidth={1.75} />
                    <span>Sign Up</span>
                  </button>
                </div>
              ) : (
                <div className="pt-4 border-t border-white/10 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      onNavigateView(dashboardView);
                      setMobileMenuOpen(false);
                    }}
                    className="auzio-btn auzio-btn-primary w-full"
                  >
                    <LayoutDashboard className="w-4 h-4" strokeWidth={1.75} />
                    <span>{isStaffUser ? 'Staff Console' : 'My Dashboard'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSignOut();
                      setMobileMenuOpen(false);
                    }}
                    className="auzio-btn auzio-btn-ghost w-full"
                  >
                    <LogOut className="w-4 h-4" strokeWidth={1.75} />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>

            {(contactPhone || contactEmail) && (
              <div className="pt-6 mt-6 border-t border-white/10 space-y-2.5 text-[13px] text-[#CBD5E1]">
                {contactPhone && (
                  <a
                    href={`tel:${contactPhone.replace(/\s+/g, '')}`}
                    className="flex items-center gap-2.5 hover:text-white"
                  >
                    <Phone className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                    <span className="tabular-nums">{contactPhone}</span>
                  </a>
                )}
                {contactEmail && (
                  <a
                    href={`mailto:${contactEmail}`}
                    className="flex items-center gap-2.5 hover:text-white"
                  >
                    <Mail className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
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
