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
} from 'lucide-react';
import { useMemo, useState } from 'react';
import heroYokohamaTwilightImg from '../assets/images/hero_yokohama_twilight_1796381433807.jpg';
import contactYokohamaOfficeImg from '../assets/images/contact_yokohama_office_1796381433401.jpg';
import { InteractiveWorldMap } from '../components/InteractiveWorldMap';
import { SearchableSelect, type SearchableOption } from '../components/SearchableSelect';
import { RevealOnScroll, StatusBadge } from '../components/ui/DesignSystem';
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

export function LandingView({
  vehicles,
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
    <div className="bg-[#F8FAFC] text-[#0F172A]">
      {/* Optional Admin CMS Promotional Banner */}
      {landingContent.promoBannerEnabled && landingContent.promoBannerText && (
        <div className="bg-[#DC2626] text-white">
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
          SECTION 1: COMPACT TOP HERO BANNER + 36PX TRUST BAR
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
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-50"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(to right, rgba(11, 20, 38, 0.94), rgba(11, 20, 38, 0.78))',
          }}
        />

        {/* Compact Horizontal Header Block (max-h-[210px], py-6 sm:py-7) */}
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-7 max-h-[210px] flex flex-col justify-center">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white leading-snug">
                Japanese Used Car Exports — Direct Stock, Live Auctions &amp; JP Dealers
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 line-clamp-1">
                Verified Japanese auction sheets, exact JPY pricing, and global Ro-Ro &amp; container shipping from Yokohama.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  document
                    .getElementById('shipping-network')
                    ?.scrollIntoView({ behavior: 'smooth' })
                }
                title="Change destination port"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-medium text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Anchor className="w-3.5 h-3.5 text-[#F87171] shrink-0" strokeWidth={2} />
                <span>Yokohama &rarr; {activePort.name}</span>
              </button>

              <button
                type="button"
                onClick={onOpenSourcingWizard}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Request a Vehicle</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
              </button>

              {isAuthenticated ? (
                <button
                  type="button"
                  onClick={onOpenDashboard}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-white hover:bg-slate-100 text-[#0F172A] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <LayoutDashboard className="w-3.5 h-3.5 text-[#0F172A] shrink-0" strokeWidth={2} />
                  <span>Open My Dashboard</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenLogin('login')}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5 text-[#F87171] shrink-0" strokeWidth={2} />
                  <span>Dealer / Staff Login</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Slim 36px Single-Line Trust Strip */}
        <div className="relative border-t border-white/10 bg-[#0F172A]/95">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-9 flex items-center justify-between gap-6 overflow-x-auto text-xs text-slate-300 whitespace-nowrap">
            <span className="inline-flex items-center gap-1.5 shrink-0">
              <Anchor className="w-3.5 h-3.5 text-[#DC2626] shrink-0" strokeWidth={2} />
              <span>Yokohama Export</span>
            </span>
            <span className="hidden sm:inline text-white/20" aria-hidden="true">|</span>
            <span className="inline-flex items-center gap-1.5 shrink-0">
              <FileCheck2 className="w-3.5 h-3.5 text-[#DC2626] shrink-0" strokeWidth={2} />
              <span>Itemized JPY Quotes</span>
            </span>
            <span className="hidden sm:inline text-white/20" aria-hidden="true">|</span>
            <span className="inline-flex items-center gap-1.5 shrink-0">
              <Ship className="w-3.5 h-3.5 text-[#DC2626] shrink-0" strokeWidth={2} />
              <span>RoRo &amp; Container</span>
            </span>
            <span className="hidden sm:inline text-white/20" aria-hidden="true">|</span>
            <span className="inline-flex items-center gap-1.5 shrink-0">
              <ShieldCheck className="w-3.5 h-3.5 text-[#DC2626] shrink-0" strokeWidth={2} />
              <span>JEVIC Inspection</span>
            </span>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 2: IMMEDIATELY ABOVE-THE-FOLD VEHICLE STOREFRONT
      ====================================================================== */}
      <section
        id="vehicle-catalog"
        className="relative pt-5 pb-8 bg-white border-b border-slate-200 scroll-mt-20"
      >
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
          SECTION 3: WHY CHOOSE AUZIO TRADERS?
      ====================================================================== */}
      <section className="relative overflow-hidden py-8 bg-[#F8FAFC] border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[#0F172A]">Why Choose Auzio Traders?</h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Verifiable Japanese inspection records, transparent JPY terms, and Yokohama export logistics.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigateView('how_to_buy', { anchor: 'services' })}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Our Services &amp; How to Buy</span>
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
              <button
                type="button"
                onClick={() => onNavigateView('how_to_buy', { anchor: 'about' })}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>About Auzio Traders</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {WHY_CHOOSE_ITEMS.map((item, idx) => {
              const Icon = WHY_ICONS[idx % WHY_ICONS.length];
              return (
                <RevealOnScroll key={item.id} delayMs={idx * 45} className="h-full">
                  <div className="bg-white border border-slate-200 rounded-xl shadow-xs hover:border-slate-300 transition-colors h-full p-4 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2.5 mb-2">
                        <div className="w-8 h-8 rounded-lg bg-slate-50 border border-slate-200 text-[#0F172A] flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" strokeWidth={1.75} />
                        </div>
                        <h3 className="text-sm font-semibold text-[#0F172A]">{item.title}</h3>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{item.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigateView('how_to_buy', { anchor: 'services' })}
                      className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#DC2626] hover:text-[#B91C1C] cursor-pointer"
                    >
                      <span>Explore Service</span>
                      <ArrowRight className="w-3.5 h-3.5" strokeWidth={2} />
                    </button>
                  </div>
                </RevealOnScroll>
              );
            })}
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 4: GLOBAL SHIPPING NETWORK
      ====================================================================== */}
      <section id="shipping-network" className="py-8 bg-white border-b border-slate-200 scroll-mt-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-[#0F172A]">Global Shipping Network</h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Select any destination country and UN/LOCODE shipping port to check Ro-Ro and container schedules from Japan.
            </p>
          </div>

          <InteractiveWorldMap
            selectedPortId={selectedPortId}
            onSelectDestination={(cCode, pId) => {
              onCountryChange(cCode);
              onPortChange(pId);
            }}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Destination Country & Port Rate Lookup Card */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-xs p-5 space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
                <Globe2 className="w-4 h-4 text-[#DC2626]" strokeWidth={2} />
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
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl shadow-xs p-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] mb-3">
                <Anchor className="w-4 h-4 text-[#DC2626]" strokeWidth={2} />
                <span>Japanese Departure Ports</span>
              </div>
              <div className="divide-y divide-slate-200">
                {JAPAN_EXPORT_PORTS.map((jp) => (
                  <div key={jp.code} className="py-2.5 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-[#0F172A]">{jp.name}</div>
                      <div className="text-xs text-slate-500 mt-0.5">{jp.note}</div>
                    </div>
                    <span className="tabular-nums text-[11px] font-semibold text-slate-700 bg-slate-50 border border-slate-200 px-2 py-0.5 rounded-md shrink-0">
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
          SECTION 5: CUSTOMER TESTIMONIALS (Firestore-Backed, Zero Fake Data)
      ====================================================================== */}
      <section
        id="testimonials"
        className="py-8 bg-[#F8FAFC] border-b border-slate-200 scroll-mt-20"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-[#0F172A]">Customer Testimonials</h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Authentic delivery reviews from verified Auzio Traders international vehicle buyers.
              </p>
            </div>
            {approvedTestimonials.length > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setTestimonialIdx((prev) =>
                      prev === 0 ? approvedTestimonials.length - 1 : prev - 1
                    )
                  }
                  aria-label="Previous testimonial"
                  className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" strokeWidth={2} />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTestimonialIdx((prev) => (prev + 1) % approvedTestimonials.length)
                  }
                  aria-label="Next testimonial"
                  className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" strokeWidth={2} />
                </button>
              </div>
            )}
          </div>

          {approvedTestimonials.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 text-center max-w-2xl mx-auto space-y-3">
              <div className="w-10 h-10 rounded-lg bg-[#0F172A] text-white flex items-center justify-center mx-auto">
                <Award className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <h3 className="text-base font-semibold text-[#0F172A]">
                Verified Customer Reviews — Published Directly from Real Deliveries
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Auzio Traders only publishes genuine, verified buyer reviews. Approved delivery
                testimonials appear automatically here.
              </p>
              <button
                type="button"
                onClick={() =>
                  scrollToContactWithSubject(
                    'Verified Customer Review Submission',
                    'Hello Auzio Traders team, I recently imported a vehicle through Auzio Traders and would like to submit my verified review.'
                  )
                }
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold cursor-pointer"
              >
                <span>Share Your Delivery Experience</span>
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={2} />
              </button>
            </div>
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
          SECTION 6: CONTACT US & SHIPPING QUOTE DESK
      ====================================================================== */}
      <section
        id="contact"
        className="relative overflow-hidden py-8 bg-white border-b border-slate-200 scroll-mt-20"
      >
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Yokohama Office Visual Banner + Verified Contact Channels */}
            <div className="lg:col-span-5 space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-[#0F172A]">
                  Contact {settings.companyName || 'Auzio Traders'}
                </h2>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                  Need a custom shipping quotation, dealer volume pricing, or auction sheet
                  translation? Reach our Yokohama export desk directly.
                </p>
              </div>

              {/* Yokohama Port Operations Visual Banner */}
              <div className="relative rounded-xl overflow-hidden border border-slate-200 shadow-xs bg-[#0F172A]">
                  <img
                    src={contactYokohamaOfficeImg}
                    alt="Auzio Traders Yokohama Port Export Operations Office overlooking Yokohama Bay"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full aspect-[16/9] object-cover object-center"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0F172A]/90 via-[#0F172A]/30 to-transparent"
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
                    <div className="text-right text-[12px] font-mono text-slate-300 shrink-0">
                      JPYOK
                    </div>
                  </div>
              </div>

              {(resolvedAddress || resolvedPhone || resolvedWhatsapp || resolvedEmail) && (
                <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5 space-y-3">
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
              )}
            </div>

            {/* Right: Real Validated Inquiry Form */}
            <div className="lg:col-span-7">
              <div className="bg-white border border-slate-200 rounded-xl shadow-xs p-5 sm:p-6">
                <h3 className="text-base font-semibold text-[#0F172A]">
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
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION 7: COMPACT FINAL CALL-TO-ACTION BANNER
      ====================================================================== */}
      <section className="relative bg-[#0B1426] text-white overflow-hidden">
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F87171]">
              <Compass className="w-3.5 h-3.5" strokeWidth={2} />
              <span>Global Vehicle Export From Japan</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-white mt-1">
              Your Next Vehicle Is Waiting in Japan.
            </h2>
            <p className="text-sm text-slate-300 mt-0.5">
              Explore verified yard stock, live Japanese auctions, and direct JP dealer listings with Auzio Traders.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => jumpToCatalog('curated')}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Explore Vehicles</span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={2} />
            </button>
            <button
              type="button"
              onClick={() => scrollToContactWithSubject('Speak With Export Team')}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Contact Our Team
            </button>
            <button
              type="button"
              onClick={() => onNavigateView('how_to_buy')}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Services &amp; How to Buy
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
