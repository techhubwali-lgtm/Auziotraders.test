import {
  Anchor,
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  FileCheck2,
  Gavel,
  Globe2,
  Headphones,
  LayoutDashboard,
  LogIn,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Radar,
  Send,
  ShieldCheck,
  Ship,
  Star,
  UserPlus,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import heroYokohamaTwilightImg from '../assets/images/hero_yokohama_twilight_1796381433807.jpg';
import contactYokohamaOfficeImg from '../assets/images/contact_yokohama_office_1796381433401.jpg';
import { InteractiveWorldMap } from '../components/InteractiveWorldMap';
import { SearchableSelect, type SearchableOption } from '../components/SearchableSelect';
import { RevealOnScroll, SectionHeader, StatusBadge } from '../components/ui/DesignSystem';
import { WHY_CHOOSE_ITEMS } from '../data/landingDefaults';
import { formatMoney, getPortById } from '../data/ports';
import { WORLD_COUNTRIES, getWorldCountryByCode } from '../data/worldCountriesPorts';
import { isValidEmail, isValidIntlPhone } from '../utils/formatters';
import type {
  AppView,
  CatalogSourceMode,
  CifBreakdown,
  CompanySettings,
  CurrencyCode,
  CustomerTestimonial,
  ExportOrder,
  LandingPageContent,
  LiveExchangeRateState,
  UserProfile,
  Vehicle,
} from '../types/portal';
import { CatalogView } from './CatalogView';

interface LandingViewProps {
  vehicles: Vehicle[];
  orders?: ExportOrder[];
  currency: CurrencyCode;
  liveFx: LiveExchangeRateState;
  settings: CompanySettings;
  selectedCountryCode: string;
  selectedPortId: string;
  catalogSourceMode: CatalogSourceMode;
  landingContent: LandingPageContent;
  testimonials: CustomerTestimonial[];
  compareIds: string[];
  savedVehicleIds?: string[];
  canImportToFirestore: boolean;
  isAuthenticated: boolean;
  userProfile: UserProfile | null;
  onOpenLogin: (mode?: 'login' | 'signup') => void;
  onOpenDashboard: () => void;
  onCountryChange: (countryCode: string) => void;
  onPortChange: (portId: string) => void;
  onSourceModeChange: (mode: CatalogSourceMode) => void;
  onToggleSavedVehicle?: (vehicleId: string) => void;
  onDealerInquirySubmitted?: (code: string) => void;
  onNavigateView: (
    view: AppView,
    opts?: { sourceMode?: CatalogSourceMode; anchor?: string }
  ) => void;
  onSelectVehicle: (vehicle: Vehicle) => void;
  onOpenProforma: (params: { vehicle: Vehicle; cif: CifBreakdown }) => void;
  onStartBidRequest: (vehicle: Vehicle) => void;
  onRequestShippingQuote: (vehicle: Vehicle) => void;
  onOpenSourcingWizard: () => void;
  onOpenWorkflowStatus: () => void;
  onToggleCompare: (vehicleId: string) => void;
  onImportLiveLot: (vehicle: Vehicle) => void;
  onRegisterLiveVehicles: (items: Vehicle[]) => void;
  onSubmitGeneralInquiry: (input: {
    buyerName: string;
    buyerEmail: string;
    buyerPhone: string;
    buyerCountry: string;
    destinationPortId: string;
    destinationPortName: string;
    subject: string;
    message: string;
  }) => Promise<string>;
}

const WHY_ICONS = [Gavel, ShieldCheck, FileCheck2, Ship, Headphones, Radar];

const JAPAN_EXPORT_PORTS = [
  { name: 'Yokohama', code: 'JPYOK', note: 'Headquarters & main East/Southern Africa & Oceania Ro-Ro hub' },
  { name: 'Nagoya', code: 'JPNGO', note: 'Major Toyota & commercial fleet loading terminal' },
  { name: 'Kobe', code: 'JPUKB', note: 'Kansai auction corridor & container consolidation' },
  { name: 'Osaka', code: 'JPOSA', note: 'Scheduled Asia, Middle East & Caribbean sailings' },
  { name: 'Hakata', code: 'JPHKT', note: 'Kyushu rapid export dispatch terminal' },
];

function AnimatedCounter({
  target,
  suffix,
  displayText,
  active,
}: {
  target: number | null;
  suffix: string;
  displayText?: string;
  active: boolean;
}) {
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    if (target === null) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!active || prefersReduced) {
      setCurrent(target);
      return;
    }

    let frameId = 0;
    const duration = 1200;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setCurrent(Math.round(target * eased));
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      }
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [target, active]);

  if (target === null) {
    return <span>{displayText || 'Direct'}</span>;
  }
  return (
    <span className="tabular-nums">
      {current.toLocaleString('en-US')}
      {suffix}
    </span>
  );
}

export function LandingView({
  vehicles,
  orders = [],
  currency,
  liveFx,
  settings,
  selectedCountryCode,
  selectedPortId,
  catalogSourceMode,
  landingContent,
  testimonials,
  compareIds,
  savedVehicleIds = [],
  canImportToFirestore,
  isAuthenticated,
  userProfile,
  onOpenLogin,
  onOpenDashboard,
  onCountryChange,
  onPortChange,
  onSourceModeChange,
  onToggleSavedVehicle,
  onDealerInquirySubmitted,
  onNavigateView,
  onSelectVehicle,
  onOpenProforma,
  onStartBidRequest,
  onRequestShippingQuote,
  onOpenSourcingWizard,
  onOpenWorkflowStatus,
  onToggleCompare,
  onImportLiveLot,
  onRegisterLiveVehicles,
  onSubmitGeneralInquiry,
}: LandingViewProps) {
  // Animated stats intersection observer
  const statsRef = useRef<HTMLDivElement>(null);
  const [statsVisible, setStatsVisible] = useState(false);

  useEffect(() => {
    const el = statsRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setStatsVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setStatsVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.25 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Testimonials carousel index
  const [testimonialIdx, setTestimonialIdx] = useState(0);

  // Contact / Shipping Quote form
  const activeCountry = useMemo(
    () => getWorldCountryByCode(selectedCountryCode),
    [selectedCountryCode]
  );
  const activePort = useMemo(() => getPortById(selectedPortId), [selectedPortId]);

  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactSubject, setContactSubject] = useState('Vehicle / Shipping Quote Request');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactTrackingCode, setContactTrackingCode] = useState('');
  const [contactError, setContactError] = useState('');
  const [contactFieldErrors, setContactFieldErrors] = useState<{
    email?: string;
    phone?: string;
  }>({});

  // Real statistics computed strictly from live Firestore data (zero fake defaults)
  const realStats = useMemo(() => {
    const exportedCount = orders.filter((o) =>
      ['shipped', 'arrived_port', 'completed'].includes(o.milestone)
    ).length;
    const countriesCount = new Set(
      orders.map((o) => o.destinationCountry).filter((c): c is string => Boolean(c && c.trim()))
    ).size;
    const stockCount = vehicles.filter((v) => v.status !== 'archived').length;
    return { exportedCount, countriesCount, stockCount };
  }, [orders, vehicles]);

  // Single source of company contact details (Settings > Company Profile first)
  const resolvedAddress = (settings.officeAddress || landingContent.contactAddress || '').trim();
  const resolvedPhone = (settings.phone || landingContent.contactPhone || '').trim();
  const resolvedWhatsapp = (
    settings.whatsappNumber ||
    settings.whatsappPhone ||
    landingContent.contactWhatsapp ||
    ''
  ).trim();
  const resolvedEmail = (settings.supportEmail || landingContent.contactEmail || '').trim();

  // Prefer the high-resolution Yokohama twilight Ro-Ro port photo unless an admin uploaded a custom remote/data CMS image
  const heroBackdropUrl =
    landingContent.heroImageUrl &&
    (landingContent.heroImageUrl.startsWith('http://') ||
      landingContent.heroImageUrl.startsWith('https://') ||
      landingContent.heroImageUrl.startsWith('data:'))
      ? landingContent.heroImageUrl
      : heroYokohamaTwilightImg;

  const fmt = (usd: number) => formatMoney(usd, currency, liveFx.rates);

  const countryOptions = useMemo<SearchableOption[]>(
    () =>
      WORLD_COUNTRIES.map((c) => ({
        value: c.code,
        label: c.name,
        sublabel: `${c.region} · ${c.ports.length} UN/LOCODE port${c.ports.length === 1 ? '' : 's'}`,
        badge: c.supportedShipping ? 'Published Tariff' : 'Custom Quote',
        badgeTone: c.supportedShipping ? 'verified' : 'neutral',
        searchText: `${c.name} ${c.code} ${c.region}`,
      })),
    []
  );

  const portOptions = useMemo<SearchableOption[]>(
    () =>
      activeCountry.ports.map((p) => ({
        value: p.id,
        label: `${p.name} (${p.unLocode})`,
        sublabel: p.corridorNote || `${p.countryName} · UN/LOCODE ${p.unLocode}`,
        badge: p.rateAvailable ? 'Instant CIF' : 'Quote Required',
        badgeTone: p.rateAvailable ? 'verified' : 'neutral',
        searchText: `${p.name} ${p.unLocode} ${p.countryName}`,
      })),
    [activeCountry]
  );

  const jumpToCatalog = (mode: 'curated' | 'live_auctions') => {
    onSourceModeChange(mode);
    const el = document.getElementById('vehicle-catalog');
    el?.scrollIntoView({ behavior: 'smooth' });
  };

  const scrollToContactWithSubject = (subject: string, prefillMsg?: string) => {
    setContactSubject(subject);
    if (prefillMsg) setContactMessage(prefillMsg);
    const el = document.getElementById('contact');
    el?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fieldErrs: { email?: string; phone?: string } = {};
    if (!isValidEmail(contactEmail)) {
      fieldErrs.email = 'Please enter a valid email address.';
    }
    if (contactPhone.trim() && !isValidIntlPhone(contactPhone)) {
      fieldErrs.phone = 'Use international format with country code (e.g. +44 7700 900000).';
    }
    setContactFieldErrors(fieldErrs);
    if (Object.keys(fieldErrs).length > 0) return;
    if (!contactName.trim() || !contactMessage.trim()) return;

    setContactSubmitting(true);
    setContactError('');
    try {
      const code = await onSubmitGeneralInquiry({
        buyerName: contactName.trim(),
        buyerEmail: contactEmail.trim(),
        buyerPhone: contactPhone.trim(),
        buyerCountry: activeCountry.name,
        destinationPortId: activePort.id,
        destinationPortName: `${activePort.name}, ${activePort.country}${activePort.unLocode ? ` (${activePort.unLocode})` : ''}`,
        subject: contactSubject,
        message: contactMessage.trim(),
      });
      setContactTrackingCode(code);
      setContactName('');
      setContactEmail('');
      setContactPhone('');
      setContactMessage('');
    } catch {
      setContactError(
        'We could not submit your inquiry right now. Please try again shortly.'
      );
    } finally {
      setContactSubmitting(false);
    }
  };

  const approvedTestimonials = useMemo(
    () => testimonials.filter((t) => t.approved),
    [testimonials]
  );

  return (
    <div className="bg-[#F7F8FA] text-[#111827]">
      {/* Optional Admin CMS Promotional Banner */}
      {landingContent.promoBannerEnabled && landingContent.promoBannerText && (
        <div className="bg-[#C8102E] text-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-center gap-3 text-xs font-semibold text-center">
            <span>{landingContent.promoBannerText}</span>
            {landingContent.promoBannerCtaLabel && (
              <button
                type="button"
                onClick={() => jumpToCatalog('live_auctions')}
                className="underline font-bold hover:text-red-100 cursor-pointer"
              >
                {landingContent.promoBannerCtaLabel} &rarr;
              </button>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          SECTION 1: HERO SECTION (Yokohama Twilight Ro-Ro Port + Glass Corridor)
      ====================================================================== */}
      <section className="relative bg-[#0B1426] text-white overflow-hidden">
        <img
          src={heroBackdropUrl}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(to right, rgba(11, 20, 38, 0.92), rgba(11, 20, 38, 0.72))',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B1426]/75 via-transparent to-[#0B1426]/25"
        />

        {/* Main Hero Content */}
        <div className="relative auzio-container pt-8 pb-8 sm:pt-12 sm:pb-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* Left Column: Display Copy & Equal-Height CTA Row */}
            <div className="lg:col-span-7 space-y-5">
              <div className="inline-flex items-center gap-3 auzio-eyebrow text-[#F87171]">
                <span className="w-8 h-px bg-[#C8102E] shrink-0" aria-hidden="true" />
                <span>{landingContent.heroSecondaryHeadline}</span>
              </div>

              <h1 className="auzio-display text-white [text-wrap:balance] max-w-2xl">
                {landingContent.heroHeadline}
              </h1>

              <p className="text-[16px] text-[#E2E8F0] leading-relaxed max-w-xl">
                {landingContent.heroDescription}
              </p>

              {/* Three Equal-Height 44px CTA Buttons */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => jumpToCatalog('curated')}
                  className="auzio-btn auzio-btn-primary whitespace-nowrap shrink-0"
                >
                  <span>Browse Stock</span>
                  <ArrowRight className="w-5 h-5" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => jumpToCatalog('live_auctions')}
                  className="auzio-btn auzio-btn-ghost whitespace-nowrap shrink-0"
                >
                  <Gavel className="w-5 h-5 text-[#F87171]" strokeWidth={1.75} />
                  <span>Live Auctions</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenSourcingWizard}
                  className="auzio-btn auzio-btn-ghost whitespace-nowrap shrink-0"
                >
                  <span>Request a Vehicle</span>
                  <ArrowRight className="w-5 h-5" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            {/* Right Column: Active Export Corridor Glassmorphism Card */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl bg-[#0B1426]/68 backdrop-blur-md border border-white/15 p-6 shadow-[0_18px_44px_rgba(0,0,0,0.42)] space-y-5">
                <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
                  <div>
                    <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#CBD5E1]">
                      Active Export Corridor
                    </div>
                    <div className="auzio-h3 text-white mt-0.5">
                      Japan &rarr; {activePort.name}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      document
                        .getElementById('shipping-network')
                        ?.scrollIntoView({ behavior: 'smooth' })
                    }
                    className="text-[13px] font-semibold text-[#F87171] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Change Port
                  </button>
                </div>

                {/* Animated Maritime Route-Line Visualizer */}
                <div className="rounded-xl bg-[#0B1B33]/75 border border-white/10 px-3.5 py-3">
                  <div className="flex items-center justify-between text-[11px] font-semibold tracking-wide text-[#CBD5E1] mb-1">
                    <span className="inline-flex items-center gap-1.5 text-white">
                      <Anchor className="w-3.5 h-3.5 text-[#F87171]" strokeWidth={1.75} />
                      <span>Yokohama (JPYOK)</span>
                    </span>
                    <span className="tabular-nums text-[#CBD5E1]">
                      {activePort.transitDaysMin > 0 && activePort.transitDaysMax > 0
                        ? `${activePort.transitDaysMin}–${activePort.transitDaysMax}d sea`
                        : 'Ro-Ro / Container'}
                    </span>
                    <span className="text-white truncate max-w-[42%] text-right">
                      {activePort.name}
                      {activePort.unLocode ? ` (${activePort.unLocode})` : ''}
                    </span>
                  </div>
                  <svg
                    viewBox="0 0 320 34"
                    className="w-full h-8 overflow-visible"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id="auzioCorridorStroke" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="#C8102E" />
                        <stop offset="55%" stopColor="#F87171" />
                        <stop offset="100%" stopColor="#FFFFFF" />
                      </linearGradient>
                    </defs>
                    {/* Subtle base shipping lane arc */}
                    <path
                      id="auzioHeroCorridorPath"
                      d="M 16 24 Q 160 2 304 24"
                      fill="none"
                      stroke="rgba(255,255,255,0.16)"
                      strokeWidth="1.5"
                    />
                    {/* Animated flowing dashed maritime lane */}
                    <path
                      d="M 16 24 Q 160 2 304 24"
                      fill="none"
                      stroke="url(#auzioCorridorStroke)"
                      strokeWidth="2"
                      strokeLinecap="round"
                      className="auzio-route-flow"
                    />
                    {/* Moving vessel transit marker */}
                    <circle r="3" fill="#FFFFFF">
                      <animateMotion
                        dur="4.2s"
                        repeatCount="indefinite"
                        path="M 16 24 Q 160 2 304 24"
                      />
                    </circle>
                    {/* Departure Hub Pulse (Yokohama) */}
                    <circle
                      cx="16"
                      cy="24"
                      r="5"
                      fill="none"
                      stroke="#C8102E"
                      strokeWidth="1.5"
                      className="auzio-corridor-pulse"
                    />
                    <circle cx="16" cy="24" r="3.5" fill="#C8102E" />
                    {/* Arrival Port Pulse */}
                    <circle
                      cx="304"
                      cy="24"
                      r="5"
                      fill="none"
                      stroke="#F87171"
                      strokeWidth="1.5"
                      className="auzio-corridor-pulse"
                    />
                    <circle cx="304" cy="24" r="3.5" fill="#FFFFFF" stroke="#C8102E" strokeWidth="1.5" />
                  </svg>
                </div>

                <dl className="grid grid-cols-2 gap-x-5 gap-y-4 text-[13px]">
                  <div>
                    <dt className="text-[#CBD5E1]">Departure Hubs</dt>
                    <dd className="font-semibold text-white mt-1">Yokohama · Nagoya · Kobe</dd>
                  </div>
                  <div>
                    <dt className="text-[#CBD5E1]">Destination Country</dt>
                    <dd className="font-semibold text-white mt-1 truncate">{activeCountry.name}</dd>
                  </div>
                  <div>
                    <dt className="text-[#CBD5E1]">Pricing Basis</dt>
                    <dd className="font-semibold text-[#F87171] mt-1 tabular-nums">
                      FOB &amp; Live CIF ({currency})
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#CBD5E1]">Pre-Export Checks</dt>
                    <dd className="font-semibold text-white mt-1">JEVIC · QISJ · Auction Sheet</dd>
                  </div>
                </dl>

                {/* Account Login & Sign Up / Active Dashboard Access */}
                <div className="pt-4 border-t border-white/10">
                  {isAuthenticated ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-[13px]">
                        <span className="text-[#CBD5E1]">Signed in as</span>
                        <span className="font-semibold text-white truncate max-w-[60%]">
                          {userProfile?.displayName || 'Member'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={onOpenDashboard}
                        className="w-full auzio-btn auzio-btn-secondary h-10 text-[14px]"
                      >
                        <LayoutDashboard className="w-5 h-5" strokeWidth={1.75} />
                        <span>Open My Dashboard</span>
                        <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="text-[13px] text-[#CBD5E1]">
                        Buyer, Dealer, or Team Portal Access
                      </div>
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenLogin('login')}
                          className="auzio-btn auzio-btn-ghost h-10 text-[13px]"
                        >
                          <LogIn className="w-4 h-4 text-[#F87171]" strokeWidth={1.75} />
                          <span>Login</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenLogin('signup')}
                          className="auzio-btn auzio-btn-secondary h-10 text-[13px]"
                        >
                          <UserPlus className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
                          <span>Sign Up</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 4-Item Claims Strip with Icons & Thin Dividers */}
        <div className="relative border-t border-white/10 bg-[#0B1426]/85 backdrop-blur-sm">
          <div className="auzio-container py-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-0 sm:divide-x sm:divide-white/15 text-[13px] text-[#CBD5E1]">
              <div className="flex items-center gap-2 sm:px-4 first:sm:pl-0">
                <Anchor className="w-4 h-4 text-[#C8102E] shrink-0" strokeWidth={1.75} />
                <span>Yokohama Export Coordination</span>
              </div>
              <div className="flex items-center gap-2 sm:px-4">
                <FileCheck2 className="w-4 h-4 text-[#C8102E] shrink-0" strokeWidth={1.75} />
                <span>Itemized FOB &amp; CIF Proforma Invoices</span>
              </div>
              <div className="flex items-center gap-2 sm:px-4">
                <Ship className="w-4 h-4 text-[#C8102E] shrink-0" strokeWidth={1.75} />
                <span>UK &amp; Worldwide Ro-Ro / Container Shipping</span>
              </div>
              <div className="flex items-center gap-2 sm:px-4">
                <ShieldCheck className="w-4 h-4 text-[#C8102E] shrink-0" strokeWidth={1.75} />
                <span>Verified Pre-Export Documentation</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 2: VERIFIED REAL STATISTICS STRIP (Hidden when zero real exports)
      ====================================================================== */}
      {realStats.exportedCount > 0 && (
        <section ref={statsRef} className="bg-white border-b border-[#E5E7EB]">
          <div className="auzio-container py-8">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div className="auzio-card-web p-6">
                <div className="auzio-h1 text-[#111827] tabular-nums">
                  <AnimatedCounter
                    target={realStats.exportedCount}
                    suffix=""
                    active={statsVisible}
                  />
                </div>
                <div className="mt-2">
                  <div className="text-[16px] font-semibold text-[#0B1B33]">Vehicles Exported</div>
                  <div className="text-[13px] text-[#6B7280] mt-0.5">Shipped &amp; completed orders</div>
                </div>
              </div>
              <div className="auzio-card-web p-6">
                <div className="auzio-h1 text-[#111827] tabular-nums">
                  <AnimatedCounter
                    target={realStats.countriesCount}
                    suffix=""
                    active={statsVisible}
                  />
                </div>
                <div className="mt-2">
                  <div className="text-[16px] font-semibold text-[#0B1B33]">Destination Countries</div>
                  <div className="text-[13px] text-[#6B7280] mt-0.5">Active export corridors</div>
                </div>
              </div>
              <div className="auzio-card-web p-6">
                <div className="auzio-h1 text-[#111827] tabular-nums">
                  <AnimatedCounter
                    target={realStats.stockCount}
                    suffix=""
                    active={statsVisible}
                  />
                </div>
                <div className="mt-2">
                  <div className="text-[16px] font-semibold text-[#0B1B33]">Vehicles Available</div>
                  <div className="text-[13px] text-[#6B7280] mt-0.5">Active inventory ready for export</div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* =====================================================================
          SECTION 3: UNIFIED BROWSE STOCK & LIVE JAPANESE AUCTIONS STOREFRONT
      ====================================================================== */}
      <section
        id="vehicle-catalog"
        className="relative py-12 sm:py-16 bg-[#F7F8FA] border-b border-[#E5E7EB] scroll-mt-24"
      >
        <RevealOnScroll className="auzio-container mb-8">
          <SectionHeader
            eyebrow="Direct Japan Export Inventory & Auction Access"
            title="Browse Stock & Live Japanese Auctions"
            description={`Switch between available export stock, live Japanese auctions, and JP direct dealers with real-time CIF estimates to ${activePort.name}, ${activePort.country}.`}
          />
        </RevealOnScroll>

        <CatalogView
          embedded
          vehicles={vehicles}
          currency={currency}
          selectedPortId={selectedPortId}
          settings={settings}
          liveFxRates={liveFx.rates}
          jpyFxRates={liveFx.jpyRates}
          isAuthenticated={isAuthenticated}
          userProfile={userProfile}
          externalSourceMode={catalogSourceMode}
          compareIds={compareIds}
          savedVehicleIds={savedVehicleIds}
          canImportToFirestore={canImportToFirestore}
          onOpenLogin={onOpenLogin}
          onSourceModeChange={onSourceModeChange}
          onDealerInquirySubmitted={onDealerInquirySubmitted}
          onRegisterLiveVehicles={onRegisterLiveVehicles}
          onImportLiveLot={onImportLiveLot}
          onToggleCompare={onToggleCompare}
          onToggleSavedVehicle={onToggleSavedVehicle}
          onSelectVehicle={onSelectVehicle}
          onOpenProforma={onOpenProforma}
          onStartBidRequest={onStartBidRequest}
          onRequestShippingQuote={onRequestShippingQuote}
          onOpenSourcingWizard={onOpenSourcingWizard}
          onOpenWorkflowStatus={onOpenWorkflowStatus}
          onNavigateShipping={() => {
            document.getElementById('shipping-network')?.scrollIntoView({ behavior: 'smooth' });
          }}
        />
      </section>

      {/* =====================================================================
          SECTION 4: WHY CHOOSE AUZIO TRADERS?
      ====================================================================== */}
      <section className="relative overflow-hidden auzio-section auzio-blueprint-bg border-b border-[#E5E7EB]">
        {/* Subtle Yokohama port architectural blueprint compass & coordinate overlay */}
        <svg
          aria-hidden="true"
          viewBox="0 0 640 640"
          className="pointer-events-none absolute -right-24 -top-16 w-[540px] h-[540px] text-[#0B1B33] opacity-[0.045]"
        >
          <circle cx="320" cy="320" r="290" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="6 8" />
          <circle cx="320" cy="320" r="210" fill="none" stroke="currentColor" strokeWidth="1" />
          <circle cx="320" cy="320" r="120" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="3 6" />
          <line x1="320" y1="16" x2="320" y2="624" stroke="currentColor" strokeWidth="1" />
          <line x1="16" y1="320" x2="624" y2="320" stroke="currentColor" strokeWidth="1" />
          <path d="M 96 520 Q 320 260 560 120" fill="none" stroke="#C8102E" strokeWidth="1.5" strokeDasharray="5 7" />
          <circle cx="320" cy="320" r="5" fill="currentColor" />
        </svg>

        <div className="relative auzio-container">
          <RevealOnScroll>
            <SectionHeader
              eyebrow="Direct Japan Export Coordination"
              title="Why Choose Auzio Traders?"
              description="Every purchase is backed by verifiable Japanese inspection records, transparent commercial terms, and dedicated Yokohama export logistics."
              action={
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigateView('how_to_buy', { anchor: 'services' })}
                    className="auzio-btn auzio-btn-primary"
                  >
                    <span>Our Services &amp; How to Buy</span>
                    <ArrowRight className="w-5 h-5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateView('how_to_buy', { anchor: 'about' })}
                    className="auzio-btn auzio-btn-secondary"
                  >
                    <span>About Auzio Traders</span>
                  </button>
                </div>
              }
            />
          </RevealOnScroll>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {WHY_CHOOSE_ITEMS.map((item, idx) => {
              const Icon = WHY_ICONS[idx % WHY_ICONS.length];
              return (
                <RevealOnScroll key={item.id} delayMs={idx * 75} className="h-full">
                  <div className="auzio-card-web auzio-service-card h-full p-6 flex flex-col justify-between">
                    <div>
                      <div className="w-12 h-12 rounded-xl bg-[#0B1B33] text-white flex items-center justify-center mb-5">
                        <Icon className="w-5 h-5" strokeWidth={1.75} />
                      </div>
                      <h3 className="auzio-h3 text-[#111827]">{item.title}</h3>
                      <p className="text-[14px] text-[#6B7280] mt-2 leading-relaxed">{item.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigateView('how_to_buy', { anchor: 'services' })}
                      className="mt-5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#C8102E] hover:text-[#A50D26] cursor-pointer"
                    >
                      <span>Explore Service</span>
                      <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                    </button>
                  </div>
                </RevealOnScroll>
              );
            })}
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 5: GLOBAL SHIPPING NETWORK
      ====================================================================== */}
      <section id="shipping-network" className="auzio-section bg-[#F7F8FA] scroll-mt-24">
        <div className="auzio-container space-y-8">
          <RevealOnScroll>
            <SectionHeader
              eyebrow="Worldwide Maritime Logistics"
              title="Global Shipping Network"
              description="Select any country and UN/LOCODE shipping port below to view verified Ro-Ro and container rates from Japan or request a custom freight quote."
            />
          </RevealOnScroll>

          <RevealOnScroll delayMs={80}>
            <InteractiveWorldMap
              selectedPortId={selectedPortId}
              onSelectDestination={(cCode, pId) => {
                onCountryChange(cCode);
                onPortChange(pId);
              }}
            />
          </RevealOnScroll>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Destination Country & Port Rate Lookup Card */}
            <div className="lg:col-span-7 auzio-card-web p-6 space-y-5">
              <div className="flex items-center gap-2.5 auzio-h3 text-[#111827]">
                <Globe2 className="w-5 h-5 text-[#C8102E]" strokeWidth={1.75} />
                <span>Check Destination Port Availability &amp; Rates</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[13px] font-semibold text-[#111827] mb-1.5">
                    Destination Country / Territory
                  </label>
                  <SearchableSelect
                    ariaLabel="Shipping network country selector"
                    value={selectedCountryCode}
                    options={countryOptions}
                    onChange={onCountryChange}
                    searchPlaceholder="Search all 195+ countries..."
                  />
                </div>
                <div>
                  <label className="block text-[13px] font-semibold text-[#111827] mb-1.5">
                    Destination Port (UN/LOCODE)
                  </label>
                  <SearchableSelect
                    ariaLabel="Shipping network port selector"
                    value={selectedPortId}
                    options={portOptions}
                    onChange={onPortChange}
                    searchPlaceholder="Filter port name or UN/LOCODE..."
                  />
                </div>
              </div>

              {activePort.rateAvailable !== false && activePort.roroRatePerM3Usd > 0 ? (
                <div className="rounded-xl bg-[#F7F8FA] border border-[#E5E7EB] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[16px] font-semibold text-[#111827]">
                        {activePort.name}, {activePort.country}
                        {activePort.unLocode && (
                          <span className="ml-2 tabular-nums text-[13px] text-[#6B7280] font-normal">
                            [{activePort.unLocode}]
                          </span>
                        )}
                      </div>
                      <div className="text-[13px] text-[#6B7280] mt-0.5">{activePort.corridorNote}</div>
                    </div>
                    <StatusBadge tone="green" label="Supported Destination" />
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-[#E5E7EB] text-[13px]">
                    <div>
                      <div className="text-[#6B7280]">Ro-Ro Tariff</div>
                      <div className="font-semibold text-[#111827] mt-0.5 tabular-nums">
                        {fmt(activePort.roroRatePerM3Usd)} / m³
                      </div>
                    </div>
                    <div>
                      <div className="text-[#6B7280]">20ft Container</div>
                      <div className="font-semibold text-[#111827] mt-0.5 tabular-nums">
                        {fmt(activePort.container20ftUsd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#6B7280]">Inspection</div>
                      <div className="font-semibold text-[#111827] mt-0.5 tabular-nums">
                        {fmt(activePort.inspectionFeeUsd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#6B7280]">Est. Sea Transit</div>
                      <div className="font-semibold text-[#111827] mt-0.5 tabular-nums">
                        {activePort.transitDaysMin}–{activePort.transitDaysMax} days
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="text-[14px] font-semibold text-[#111827]">
                      Custom Shipping Quote Required — {activePort.name}, {activePort.country}
                      {activePort.unLocode ? ` (${activePort.unLocode})` : ''}
                    </div>
                    <p className="text-[13px] text-[#6B7280] mt-1">
                      Published online Ro-Ro/container rates are not yet listed for this destination
                      port. Request an exact carrier tariff from our Yokohama logistics desk.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      scrollToContactWithSubject(
                        `Shipping Quote: ${activePort.name}, ${activePort.country} (${activePort.unLocode || ''})`,
                        `Hello Auzio Traders logistics team, please provide an exact ocean freight quotation (Ro-Ro and Container) from Japan to ${activePort.name}, ${activePort.country} (UN/LOCODE: ${activePort.unLocode || 'N/A'}).`
                      )
                    }
                    className="auzio-btn auzio-btn-primary shrink-0"
                  >
                    Request Shipping Quote
                  </button>
                </div>
              )}
            </div>

            {/* Japanese Departure Ports */}
            <div className="lg:col-span-5 auzio-card-web p-6">
              <div className="flex items-center gap-2.5 auzio-h3 text-[#111827] mb-4">
                <Anchor className="w-5 h-5 text-[#C8102E]" strokeWidth={1.75} />
                <span>Japanese Departure Ports</span>
              </div>
              <div className="divide-y divide-[#E5E7EB]">
                {JAPAN_EXPORT_PORTS.map((jp) => (
                  <div key={jp.code} className="py-3 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[14px] font-semibold text-[#111827]">{jp.name}</div>
                      <div className="text-[13px] text-[#6B7280] mt-0.5">{jp.note}</div>
                    </div>
                    <span className="tabular-nums text-[12px] font-semibold text-[#0B1B33] bg-[#F7F8FA] border border-[#E5E7EB] px-2.5 py-0.5 rounded-full shrink-0">
                      {jp.code}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 6: CUSTOMER TESTIMONIALS (Firestore-Backed, Zero Fake Data)
      ====================================================================== */}
      <section
        id="testimonials"
        className="auzio-section bg-white border-y border-[#E5E7EB] scroll-mt-24"
      >
        <div className="auzio-container">
          <RevealOnScroll>
            <SectionHeader
            eyebrow="Verified Buyer Feedback"
            title="Customer Testimonials"
            description="Authentic delivery reviews from verified Auzio Traders international vehicle buyers."
            action={
              approvedTestimonials.length > 1 ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setTestimonialIdx((prev) =>
                        prev === 0 ? approvedTestimonials.length - 1 : prev - 1
                      )
                    }
                    aria-label="Previous testimonial"
                    className="w-10 h-10 rounded-[10px] border border-[#E5E7EB] bg-white hover:bg-[#F7F8FA] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setTestimonialIdx((prev) => (prev + 1) % approvedTestimonials.length)
                    }
                    aria-label="Next testimonial"
                    className="w-10 h-10 rounded-[10px] border border-[#E5E7EB] bg-white hover:bg-[#F7F8FA] flex items-center justify-center cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" strokeWidth={1.75} />
                  </button>
                </div>
              ) : undefined
            }
          />
          </RevealOnScroll>

          {approvedTestimonials.length === 0 ? (
            <RevealOnScroll delayMs={80}>
            <div className="auzio-card-web bg-[#F7F8FA] p-8 sm:p-10 text-center max-w-3xl mx-auto space-y-4">
              <div className="w-12 h-12 rounded-xl bg-[#0B1B33] text-white flex items-center justify-center mx-auto">
                <Award className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <h3 className="auzio-h3 text-[#111827]">
                Verified Customer Reviews — Published Directly from Real Deliveries
              </h3>
              <p className="text-[14px] text-[#6B7280] leading-relaxed">
                Auzio Traders only publishes genuine, verified customer reviews. Once approved by
                our export management team, buyer testimonials—complete with country, vehicle
                purchased, and star rating—appear automatically here.
              </p>
              <button
                type="button"
                onClick={() =>
                  scrollToContactWithSubject(
                    'Verified Customer Review Submission',
                    'Hello Auzio Traders team, I recently imported a vehicle through Auzio Traders and would like to submit my verified review.'
                  )
                }
                className="auzio-btn auzio-btn-primary"
              >
                <span>Share Your Delivery Experience</span>
                <ArrowRight className="w-5 h-5" strokeWidth={1.75} />
              </button>
            </div>
            </RevealOnScroll>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {approvedTestimonials
                .slice(testimonialIdx, testimonialIdx + 3)
                .concat(
                  approvedTestimonials.length > 3 &&
                    testimonialIdx + 3 > approvedTestimonials.length
                    ? approvedTestimonials.slice(
                        0,
                        (testimonialIdx + 3) % approvedTestimonials.length
                      )
                    : []
                )
                .slice(0, Math.min(3, approvedTestimonials.length))
                .map((rev, idx) => (
                  <RevealOnScroll key={rev.id} delayMs={idx * 80} className="h-full">
                    <div className="auzio-card-web auzio-card-hover h-full p-6 flex flex-col justify-between">
                    <div className="space-y-3">
                      <div className="flex items-center gap-1 text-[#C8102E]">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            className={`w-4 h-4 ${i < rev.rating ? 'fill-[#C8102E]' : 'text-[#E5E7EB]'}`}
                            strokeWidth={1.75}
                          />
                        ))}
                      </div>
                      <p className="text-[14px] text-[#111827] leading-relaxed">
                        &ldquo;{rev.reviewText}&rdquo;
                      </p>
                    </div>

                    <div className="mt-5 pt-4 border-t border-[#E5E7EB] flex items-center gap-3">
                      {rev.photoUrl ? (
                        <img
                          src={rev.photoUrl}
                          alt={rev.customerName}
                          loading="lazy"
                          className="w-10 h-10 rounded-full object-cover border border-[#E5E7EB]"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-[#0B1B33] text-white font-semibold text-[14px] flex items-center justify-center">
                          {rev.customerName.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-[14px] font-semibold text-[#111827] flex items-center gap-1.5">
                          <span className="truncate">{rev.customerName}</span>
                          {rev.verified && (
                            <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" strokeWidth={1.75} />
                          )}
                        </div>
                        <div className="text-[13px] text-[#6B7280] truncate">
                          {rev.country} · {rev.vehiclePurchased}
                        </div>
                      </div>
                    </div>
                    </div>
                  </RevealOnScroll>
                ))}
            </div>
          )}
        </div>
      </section>

      {/* =====================================================================
          SECTION 7: CONTACT US & SHIPPING QUOTE DESK
      ====================================================================== */}
      <section
        id="contact"
        className="relative overflow-hidden auzio-section auzio-maritime-contact-bg scroll-mt-24"
      >
        {/* Subtle dark-tinted maritime shipping route backdrop */}
        <svg
          aria-hidden="true"
          viewBox="0 0 1200 520"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full text-[#0B1B33] opacity-[0.06]"
        >
          <path d="M -40 420 Q 340 160 720 260 T 1240 110" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="6 8" />
          <path d="M -20 300 Q 410 440 810 190 T 1240 280" fill="none" stroke="#C8102E" strokeWidth="1.25" strokeDasharray="4 8" />
          <path d="M 140 520 Q 520 260 980 340" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="3 7" />
          <circle cx="720" cy="260" r="4" fill="currentColor" />
          <circle cx="810" cy="190" r="4" fill="#C8102E" />
          <circle cx="340" cy="240" r="3" fill="currentColor" />
        </svg>

        <div className="relative auzio-container">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10">
            {/* Left: Yokohama Office Visual Banner + Verified Contact Channels */}
            <div className="lg:col-span-5 space-y-6">
              <RevealOnScroll>
                <div>
                  <div className="auzio-eyebrow">Direct Japan Export Desk</div>
                  <h2 className="auzio-h2 text-[#111827] mt-1.5">
                    Contact {settings.companyName || 'Auzio Traders'}
                  </h2>
                  <p className="text-[16px] text-[#4B5563] mt-2 leading-relaxed">
                    Need a custom shipping quotation, dealer volume pricing, or auction sheet
                    translation? Reach our export specialists directly.
                  </p>
                </div>
              </RevealOnScroll>

              {/* Yokohama Port Operations Visual Banner */}
              <RevealOnScroll delayMs={80}>
                <div className="relative rounded-2xl overflow-hidden border border-[#0B1B33]/15 shadow-[0_12px_28px_-10px_rgba(11,27,51,0.22)] bg-[#0B1426]">
                  <img
                    src={contactYokohamaOfficeImg}
                    alt="Auzio Traders Yokohama Port Export Operations Office overlooking Yokohama Bay"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full aspect-[16/9] object-cover object-center"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B1426]/92 via-[#0B1426]/35 to-transparent"
                  />
                  <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 flex items-end justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#F87171]">
                        Japan Headquarters
                      </div>
                      <div className="text-[15px] font-semibold text-white mt-0.5">
                        Yokohama Port Operations Desk
                      </div>
                    </div>
                    <div className="text-right text-[11px] font-medium text-[#CBD5E1] tabular-nums shrink-0">
                      <div>JPYOK Terminal</div>
                      <div>35.44° N, 139.64° E</div>
                    </div>
                  </div>
                </div>
              </RevealOnScroll>

              {(resolvedAddress || resolvedPhone || resolvedWhatsapp || resolvedEmail) && (
                <RevealOnScroll delayMs={140}>
                  <div className="auzio-card-web p-6 space-y-4">
                    {resolvedAddress && (
                      <div className="flex items-start gap-3">
                        <MapPin className="w-5 h-5 text-[#C8102E] shrink-0 mt-0.5" strokeWidth={1.75} />
                        <div>
                          <div className="text-[14px] font-semibold text-[#111827]">Office &amp; Export Desk</div>
                          <div className="text-[13px] text-[#6B7280] mt-0.5 leading-relaxed">
                            {resolvedAddress}
                          </div>
                        </div>
                      </div>
                    )}
                    {resolvedPhone && (
                      <div className="flex items-start gap-3">
                        <Phone className="w-5 h-5 text-[#0B1B33] shrink-0 mt-0.5" strokeWidth={1.75} />
                        <div>
                          <div className="text-[14px] font-semibold text-[#111827]">Telephone</div>
                          <a
                            href={`tel:${resolvedPhone.replace(/\s+/g, '')}`}
                            className="text-[#C8102E] hover:text-[#A50D26] font-medium tabular-nums text-[14px]"
                          >
                            {resolvedPhone}
                          </a>
                        </div>
                      </div>
                    )}
                    {resolvedWhatsapp && (
                      <div className="flex items-start gap-3">
                        <MessageCircle className="w-5 h-5 text-[#16A34A] shrink-0 mt-0.5" strokeWidth={1.75} />
                        <div>
                          <div className="text-[14px] font-semibold text-[#111827]">WhatsApp Direct</div>
                          <a
                            href={`https://wa.me/${resolvedWhatsapp.replace(/[^\d]/g, '')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#16A34A] hover:underline font-medium tabular-nums text-[14px]"
                          >
                            {resolvedWhatsapp}
                          </a>
                        </div>
                      </div>
                    )}
                    {resolvedEmail && (
                      <div className="flex items-start gap-3">
                        <Mail className="w-5 h-5 text-[#0B1B33] shrink-0 mt-0.5" strokeWidth={1.75} />
                        <div>
                          <div className="text-[14px] font-semibold text-[#111827]">Export Sales Email</div>
                          <a
                            href={`mailto:${resolvedEmail}`}
                            className="text-[#C8102E] hover:text-[#A50D26] font-medium text-[14px]"
                          >
                            {resolvedEmail}
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                </RevealOnScroll>
              )}
            </div>

            {/* Right: Real Validated Inquiry Form */}
            <RevealOnScroll delayMs={160} className="lg:col-span-7">
              <div className="auzio-card-web p-6 sm:p-8 shadow-[0_12px_30px_-14px_rgba(11,27,51,0.14)]">
                <h3 className="auzio-h3 text-[#111827]">
                  Send an Export or Shipping Quote Inquiry
                </h3>
                <p className="text-[13px] text-[#6B7280] mt-1">
                  Destination pre-filled:{' '}
                  <strong className="text-[#111827]">
                    {activePort.name}, {activeCountry.name}
                  </strong>
                  . Every inquiry generates an official tracking reference.
                </p>

                {contactTrackingCode && (
                  <div className="mt-4 p-4 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] text-[13px] text-[#166534] space-y-1">
                    <div className="font-semibold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-[#16A34A]" strokeWidth={1.75} />
                      Inquiry Received — Reference:{' '}
                      <span className="tabular-nums font-bold">{contactTrackingCode}</span>
                    </div>
                    <p>
                      Our export desk has logged your inquiry and will respond shortly. You can
                      check status anytime via Track Order.
                    </p>
                  </div>
                )}

                {contactError && (
                  <div className="mt-4 p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[13px] text-[#DC2626]">
                    {contactError}
                  </div>
                )}

                <form onSubmit={handleContactSubmit} className="mt-6 space-y-4" noValidate>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[13px] font-semibold text-[#111827] mb-1.5">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        placeholder="Your name or dealership"
                        className="auzio-input"
                      />
                    </div>
                    <div>
                      <label className="block text-[13px] font-semibold text-[#111827] mb-1.5">
                        Email Address *
                      </label>
                      <input
                        type="email"
                        required
                        value={contactEmail}
                        onChange={(e) => {
                          setContactEmail(e.target.value);
                          if (contactFieldErrors.email) {
                            setContactFieldErrors((prev) => ({ ...prev, email: undefined }));
                          }
                        }}
                        placeholder="name@company.com"
                        className={`auzio-input ${contactFieldErrors.email ? 'border-[#DC2626]' : ''}`}
                      />
                      {contactFieldErrors.email && (
                        <p className="text-[13px] text-[#DC2626] mt-1">{contactFieldErrors.email}</p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[13px] font-semibold text-[#111827] mb-1.5">
                        WhatsApp / Phone Number
                      </label>
                      <input
                        type="tel"
                        value={contactPhone}
                        onChange={(e) => {
                          setContactPhone(e.target.value);
                          if (contactFieldErrors.phone) {
                            setContactFieldErrors((prev) => ({ ...prev, phone: undefined }));
                          }
                        }}
                        placeholder="+44 7700 900000"
                        className={`auzio-input tabular-nums ${contactFieldErrors.phone ? 'border-[#DC2626]' : ''}`}
                      />
                      {contactFieldErrors.phone && (
                        <p className="text-[13px] text-[#DC2626] mt-1">{contactFieldErrors.phone}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-[13px] font-semibold text-[#111827] mb-1.5">
                        Inquiry Topic
                      </label>
                      <input
                        type="text"
                        value={contactSubject}
                        onChange={(e) => setContactSubject(e.target.value)}
                        className="auzio-input"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[13px] font-semibold text-[#111827] mb-1.5">
                      Message &amp; Vehicle Requirements *
                    </label>
                    <textarea
                      required
                      rows={4}
                      value={contactMessage}
                      onChange={(e) => setContactMessage(e.target.value)}
                      placeholder="Tell us the vehicle make/model, target year, budget, or destination port shipping quote you need..."
                      className="auzio-input h-auto py-3"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={contactSubmitting}
                    className="auzio-btn auzio-btn-primary"
                  >
                    <Send className="w-5 h-5" strokeWidth={1.75} />
                    <span>{contactSubmitting ? 'Submitting Inquiry...' : 'Submit Inquiry'}</span>
                  </button>
                </form>
              </div>
            </RevealOnScroll>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 8: FINAL CALL-TO-ACTION BANNER (Navy Pattern, No Stock Photo)
      ====================================================================== */}
      <section className="relative auzio-navy-pattern text-white overflow-hidden">
        <RevealOnScroll className="relative auzio-container py-16 sm:py-24 text-center space-y-5">
          <div className="inline-flex items-center gap-2 auzio-eyebrow text-[#F87171]">
            <Compass className="w-4 h-4" strokeWidth={1.75} />
            <span>Global Vehicle Export From Japan</span>
          </div>
          <h2 className="auzio-h1 text-white max-w-2xl mx-auto">
            Your Next Vehicle Is Waiting in Japan.
          </h2>
          <p className="text-[16px] text-[#CBD5E1] max-w-2xl mx-auto leading-relaxed">
            Explore verified Japanese used vehicles, access live car auctions, and experience a
            reliable international vehicle export service with Auzio Traders.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => jumpToCatalog('curated')}
              className="auzio-btn auzio-btn-primary"
            >
              <span>Explore Vehicles</span>
              <ArrowRight className="w-5 h-5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => scrollToContactWithSubject('Speak With Export Team')}
              className="auzio-btn auzio-btn-ghost"
            >
              Contact Our Team
            </button>
            <button
              type="button"
              onClick={() => onNavigateView('how_to_buy')}
              className="auzio-btn auzio-btn-ghost"
            >
              Services &amp; How to Buy
            </button>
          </div>
        </RevealOnScroll>
      </section>
    </div>
  );
}
