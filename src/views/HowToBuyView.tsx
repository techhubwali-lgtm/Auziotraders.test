import {
  Anchor,
  ArrowRight,
  Building2,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  FileCheck2,
  Gavel,
  Globe2,
  Landmark,
  SearchCheck,
  ShieldCheck,
  Ship,
  UserPlus,
} from 'lucide-react';
import { useState } from 'react';
import aboutYokohamaLogisticsImg from '../assets/images/about_yokohama_logistics_hub_1796392090315.jpg';
import serviceExportYardImg from '../assets/images/hero_japan_export_yard_1795523967591.jpg';
import serviceWholesaleFleetImg from '../assets/images/service_dealer_wholesale_fleet_1796392090706.jpg';
import serviceExportDocsImg from '../assets/images/service_export_documentation_1796392089879.jpg';
import serviceAuctionLaneImg from '../assets/images/service_japan_auction_lane_1795523969638.jpg';
import serviceOceanShippingImg from '../assets/images/service_ocean_roro_shipping_1795523967885.jpg';
import serviceVehicleInspectionImg from '../assets/images/service_vehicle_inspection_1795523968408.jpg';
import serviceVehiclePurchasingImg from '../assets/images/service_vehicle_purchasing_1796392091048.jpg';
import serviceVehicleSourcingImg from '../assets/images/service_vehicle_sourcing_1796392087883.jpg';
import servicesHeroYokohamaImg from '../assets/images/services_yokohama_terminal_hero_1796392089468.jpg';
import { RevealOnScroll, SectionHeader } from '../components/ui/DesignSystem';
import { DEFAULT_LANDING_CONTENT } from '../data/landingDefaults';
import { EN_COPY } from '../i18n/en';
import type {
  AppView,
  CompanySettings,
  LandingPageContent,
  LandingServiceItem,
} from '../types/portal';

interface HowToBuyViewProps {
  settings: CompanySettings;
  landingContent: LandingPageContent;
  onOpenLogin: () => void;
  onOpenSourcingWizard: () => void;
  onNavigateView: (
    view: AppView,
    opts?: { sourceMode?: 'curated' | 'live_auctions'; anchor?: string }
  ) => void;
}

interface ServiceVisualMeta {
  image: string;
  alt: string;
  icon: typeof Car;
}

const SERVICE_VISUAL_CATALOG: ServiceVisualMeta[] = [
  {
    image: serviceExportYardImg,
    alt: 'Japanese used vehicles staged in an export yard ready for international dispatch',
    icon: Car,
  },
  {
    image: serviceAuctionLaneImg,
    alt: 'Live Japanese auto auction hall with inspected vehicles staged in bidding lanes',
    icon: Gavel,
  },
  {
    image: serviceVehicleSourcingImg,
    alt: 'Yokohama automotive specialist inspecting stockyard vehicles with digital auction sheets',
    icon: SearchCheck,
  },
  {
    image: serviceVehiclePurchasingImg,
    alt: 'Licensed auction buyer monitoring live Japanese bidding consoles',
    icon: Anchor,
  },
  {
    image: serviceVehicleInspectionImg,
    alt: 'Technician performing pre-export JEVIC and QISJ compliance inspection in Japan',
    icon: ShieldCheck,
  },
  {
    image: serviceOceanShippingImg,
    alt: 'Ocean-going Ro-Ro car carrier ship loading Japanese export vehicles at port',
    icon: Ship,
  },
  {
    image: serviceExportDocsImg,
    alt: 'Japanese export certificates, Bill of Lading documents, and official dispatch seal',
    icon: FileCheck2,
  },
  {
    image: serviceWholesaleFleetImg,
    alt: 'Multi-deck car carrier loading wholesale Japanese fleet vehicles at Yokohama terminal',
    icon: Building2,
  },
];

function resolveServiceVisual(svc: LandingServiceItem, idx: number): ServiceVisualMeta {
  const title = (svc.title || '').toLowerCase();
  const key = (svc.imageKey || '').toLowerCase();

  if (key === 'auction' || title.includes('auction')) return SERVICE_VISUAL_CATALOG[1];
  if (key === 'sourcing' || title.includes('sourcing')) return SERVICE_VISUAL_CATALOG[2];
  if (key === 'purchasing' || title.includes('purchasing') || title.includes('buying')) {
    return SERVICE_VISUAL_CATALOG[3];
  }
  if (key === 'inspection' || title.includes('inspection') || title.includes('compliance')) {
    return SERVICE_VISUAL_CATALOG[4];
  }
  if (key === 'shipping' || title.includes('shipping') || title.includes('freight')) {
    return SERVICE_VISUAL_CATALOG[5];
  }
  if (key === 'documentation' || title.includes('document')) {
    return SERVICE_VISUAL_CATALOG[6];
  }
  if (key === 'wholesale' || title.includes('dealer') || title.includes('wholesale')) {
    return SERVICE_VISUAL_CATALOG[7];
  }
  if (key === 'export' || key === 'yard' || title.includes('used car') || title.includes('stock')) {
    return SERVICE_VISUAL_CATALOG[0];
  }
  return SERVICE_VISUAL_CATALOG[idx % SERVICE_VISUAL_CATALOG.length];
}

const BUYING_STEPS = [
  {
    step: '01',
    shortLabel: 'Account',
    icon: UserPlus,
    title: 'Register Your Buyer or Dealer Account',
    detail:
      'Create a verified Customer or Dealer account with your consignee details, destination country, and preferred discharge port. Your Yokohama export coordinator is assigned automatically.',
  },
  {
    step: '02',
    shortLabel: 'Source',
    icon: Gavel,
    title: 'Select Stock or Submit an Auction Request',
    detail:
      'Browse available Japanese stock or live auto auctions (USS, TAA, CAA, HAA). Our team shortlists matching units and translates original Japanese inspection sheets into English.',
  },
  {
    step: '03',
    shortLabel: 'Approve Bid',
    icon: ShieldCheck,
    title: 'Approve Itemized Quote & Max Bid Ceiling',
    detail:
      'Review our transparent breakdown separating fixed charges (Export Docs, JEVIC/QISJ Inspection) from variable estimates (Auction Hammer Price, Ocean Freight) and authorize a strict Maximum Bid Ceiling.',
  },
  {
    step: '04',
    shortLabel: 'Bank TT',
    icon: Landmark,
    title: 'Remit Official Bank TT Payment (SMBC)',
    detail:
      'Once your vehicle is secured, we issue an official Proforma Invoice with Sumitomo Mitsui Banking Corporation (SMBC) SWIFT wire details for secure corporate Bank Telegraphic Transfer settlement.',
  },
  {
    step: '05',
    shortLabel: 'Inspect & Ship',
    icon: Ship,
    title: 'Pre-Export Inspection & Vessel Booking',
    detail:
      'Your vehicle enters our Yokohama, Nagoya, Kobe, or Osaka export yard for mandatory destination compliance (QISJ, JEVIC, DAFF Biosecurity, or EAA) and scheduled Ro-Ro or container loading.',
  },
  {
    step: '06',
    shortLabel: 'Documents',
    icon: FileCheck2,
    title: 'DHL Dispatch of Original Bill of Lading',
    detail:
      'Upon vessel departure, digital copies of your Bill of Lading, Export Certificate, English Translation, and Inspection Certificate appear in your portal while originals ship via DHL Express.',
  },
];

const DEFAULT_REMITTANCE_BANK = {
  bankName: 'Sumitomo Mitsui Banking Corporation (SMBC)',
  bankBranch: 'Yokohama Corporate Branch',
  accountName: 'AUZIO TRADERS CO., LTD.',
  accountNumber: '742-0918452',
  swiftCode: 'SMBCJPJT',
  bankAddress: '1-1-2 Marunouchi, Chiyoda-ku, Tokyo 100-0005, Japan',
};

function pickBankField(...values: Array<string | undefined | null>): string {
  for (const raw of values) {
    const cleaned = (raw || '').trim();
    if (cleaned && cleaned !== '—' && cleaned !== '-' && cleaned !== '0000-0000000') {
      return cleaned;
    }
  }
  return '';
}

const HERO_JUMP_ITEMS = [
  { id: 'services', label: 'Our Services' },
  { id: 'how-to-buy', label: 'How to Buy' },
  { id: 'about', label: 'About Us' },
  { id: 'faq', label: 'FAQ' },
] as const;

export function HowToBuyView({
  settings,
  landingContent,
  onOpenLogin,
  onOpenSourcingWizard,
  onNavigateView,
}: HowToBuyViewProps) {
  const [activeJumpId, setActiveJumpId] = useState<string>('services');
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [openFaqId, setOpenFaqId] = useState<string | null>(landingContent.faqs[0]?.id || null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [copiedBank, setCopiedBank] = useState(false);

  // Use CMS services when populated; fall back to full 8-service default catalog
  const displayedServices =
    landingContent.services && landingContent.services.length > 0
      ? landingContent.services
      : DEFAULT_LANDING_CONTENT.services;

  // Bind Official Remittance Bank to Company Settings + Website CMS with non-empty defaults
  const cmsBank = landingContent.remittanceBank;
  const resolvedBank = {
    bankName:
      pickBankField(settings.bankName, cmsBank?.bankName, DEFAULT_REMITTANCE_BANK.bankName) ||
      DEFAULT_REMITTANCE_BANK.bankName,
    bankBranch:
      pickBankField(settings.bankBranch, cmsBank?.bankBranch, DEFAULT_REMITTANCE_BANK.bankBranch) ||
      DEFAULT_REMITTANCE_BANK.bankBranch,
    accountName:
      pickBankField(
        settings.accountName,
        cmsBank?.accountName,
        DEFAULT_REMITTANCE_BANK.accountName
      ) || DEFAULT_REMITTANCE_BANK.accountName,
    accountNumber:
      pickBankField(
        settings.accountNumber,
        cmsBank?.accountNumber,
        DEFAULT_REMITTANCE_BANK.accountNumber
      ) || DEFAULT_REMITTANCE_BANK.accountNumber,
    swiftCode:
      pickBankField(settings.swiftCode, cmsBank?.swiftCode, DEFAULT_REMITTANCE_BANK.swiftCode) ||
      DEFAULT_REMITTANCE_BANK.swiftCode,
    bankAddress:
      pickBankField(
        settings.bankAddress,
        cmsBank?.bankAddress,
        DEFAULT_REMITTANCE_BANK.bankAddress
      ) || DEFAULT_REMITTANCE_BANK.bankAddress,
  };

  const scrollToSection = (id: string) => {
    setActiveJumpId(id);
    const target = document.getElementById(id);
    if (!target) return;
    const headerOffset = 92;
    const targetTop = target.getBoundingClientRect().top + window.scrollY - headerOffset;
    window.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  };

  const handleServiceAction = (target: LandingServiceItem['ctaTarget']) => {
    if (target === 'catalog') {
      onNavigateView('home', { sourceMode: 'curated', anchor: 'vehicle-catalog' });
    } else if (target === 'live_auctions') {
      onNavigateView('home', { sourceMode: 'live_auctions', anchor: 'vehicle-catalog' });
    } else if (target === 'sourcing') {
      onOpenSourcingWizard();
    } else if (target === 'shipping') {
      onNavigateView('home', { anchor: 'shipping-network' });
    } else if (target === 'how_to_buy') {
      scrollToSection('how-to-buy');
    } else {
      onNavigateView('home', { anchor: 'contact' });
    }
  };

  const handleCopyBankDetails = async () => {
    const summary = [
      `Bank: ${resolvedBank.bankName}`,
      `Branch: ${resolvedBank.bankBranch}`,
      `Beneficiary: ${resolvedBank.accountName}`,
      `Account No.: ${resolvedBank.accountNumber}`,
      `SWIFT / BIC: ${resolvedBank.swiftCode}`,
      `Bank Address: ${resolvedBank.bankAddress}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(summary);
      setCopiedBank(true);
      setTimeout(() => setCopiedBank(false), 2200);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const progressRatio = BUYING_STEPS.length > 1 ? activeStepIdx / (BUYING_STEPS.length - 1) : 0;

  return (
    <div className="bg-[#F7F8FA] text-[#111827]">
      {/* ===================================================================== */}
      {/* HERO SECTION WITH YOKOHAMA PORT EXPORT TERMINAL PHOTO & NAVY SCRIM    */}
      {/* ===================================================================== */}
      <section className="relative overflow-hidden bg-[#0B1426] text-white border-b border-white/10">
        {!failedImages.hero && (
          <img
            src={servicesHeroYokohamaImg}
            alt="Yokohama Port Japanese vehicle export terminal with staged cars and Ro-Ro cargo vessel at twilight"
            referrerPolicy="no-referrer"
            onError={() => setFailedImages((prev) => ({ ...prev, hero: true }))}
            className="absolute inset-0 h-full w-full object-cover object-center scale-[1.01]"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(to right, rgba(11, 20, 38, 0.92), rgba(11, 20, 38, 0.72))',
          }}
          aria-hidden="true"
        />

        <div className="relative z-10 auzio-container py-16 sm:py-24 space-y-8">
          <RevealOnScroll className="max-w-3xl space-y-4">
            <div className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#F87171]">
              Services · How to Buy · About Auzio Traders
            </div>
            <h1 className="auzio-display text-white">Services</h1>
            <p className="text-[16px] sm:text-[17px] text-[#E2E8F0] leading-relaxed max-w-2xl">
              Explore our end-to-end Japanese vehicle export services, step-by-step international
              purchasing procedure, corporate SMBC banking details, and Yokohama port
              operations—all in one place.
            </p>
          </RevealOnScroll>

          <RevealOnScroll
            delayMs={90}
            className="flex flex-wrap items-center justify-between gap-4 pt-6 border-t border-white/15"
          >
            {/* Smooth-Scroll Section Jump Bar */}
            <nav
              aria-label="Services page sections"
              className="flex flex-wrap items-center gap-2"
            >
              {HERO_JUMP_ITEMS.map((item) => {
                const isActive = activeJumpId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => scrollToSection(item.id)}
                    className={`px-4 py-2 rounded-[10px] border text-[13px] font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-all duration-200 ${
                      isActive
                        ? 'bg-[#C8102E] border-[#C8102E] text-white shadow-sm'
                        : 'bg-[#0B1B33]/75 hover:bg-white/15 border-white/20 text-white backdrop-blur-xs'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenLogin}
                className="auzio-btn auzio-btn-primary whitespace-nowrap shrink-0"
              >
                <Building2 className="w-5 h-5" strokeWidth={1.75} />
                <span>Sign In / Register Buyer Account</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onNavigateView('home', { sourceMode: 'curated', anchor: 'vehicle-catalog' })
                }
                className="auzio-btn auzio-btn-ghost whitespace-nowrap shrink-0"
              >
                <span>Browse Stock &amp; Live Auctions</span>
                <ArrowRight className="w-5 h-5" strokeWidth={1.75} />
              </button>
            </div>
          </RevealOnScroll>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 1: OUR SERVICES (8 PHOTO-HEADER CARDS + OVERLAPPING BADGES)   */}
      {/* ===================================================================== */}
      <section
        id="services"
        className="auzio-section bg-white border-b border-[#E5E7EB] scroll-mt-24"
      >
        <div className="auzio-container">
          <RevealOnScroll>
            <SectionHeader
              eyebrow="End-to-End Automotive Trade"
              title="Our Services"
              description="Comprehensive vehicle sourcing, live Japanese auction bidding, pre-shipment inspections, and global ocean freight tailored for individual buyers and dealerships."
            />
          </RevealOnScroll>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {displayedServices.map((svc, idx) => {
              const visual = resolveServiceVisual(svc, idx);
              const Icon = visual.icon;
              const imgFailed = Boolean(failedImages[svc.id]);

              return (
                <RevealOnScroll key={svc.id} delayMs={Math.min(idx * 65, 420)} className="h-full">
                  <article className="group h-full flex flex-col rounded-[16px] bg-white border border-[#E5E7EB] overflow-hidden shadow-[0_2px_8px_rgba(11,27,51,0.04)] transition-all duration-300 ease-out hover:-translate-y-1.5 hover:border-[#C8102E] hover:shadow-[0_18px_36px_-14px_rgba(11,27,51,0.18)]">
                    {/* 160px Cover Photo Header */}
                    <div className="relative h-40 w-full overflow-hidden bg-[#0B1B33] shrink-0">
                      {!imgFailed ? (
                        <img
                          src={visual.image}
                          alt={visual.alt}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [svc.id]: true }))
                          }
                          className="h-full w-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-[1.06]"
                        />
                      ) : (
                        <div className="h-full w-full bg-gradient-to-br from-[#0B1B33] via-[#13284A] to-[#1E3A66] flex items-center justify-center">
                          <Globe2 className="w-10 h-10 text-white/30" strokeWidth={1.5} />
                        </div>
                      )}
                      <div
                        className="absolute inset-0 bg-gradient-to-t from-[#0B1B33]/65 via-[#0B1B33]/10 to-transparent pointer-events-none"
                        aria-hidden="true"
                      />
                    </div>

                    {/* Overlapping Rounded Navy Icon Badge + Card Content */}
                    <div className="relative flex-1 flex flex-col justify-between px-5 pb-5 pt-0">
                      <div>
                        <div className="-mt-6 mb-4 relative z-10 w-12 h-12 rounded-xl bg-[#0B1B33] text-white border-[3px] border-white shadow-md flex items-center justify-center transition-colors duration-300 group-hover:bg-[#C8102E]">
                          <Icon className="w-5 h-5" strokeWidth={1.75} />
                        </div>
                        <h3 className="text-[17px] font-bold leading-snug text-[#0F172A] group-hover:text-[#0B1B33]">
                          {svc.title}
                        </h3>
                        <p className="text-[14px] text-[#64748B] mt-2 leading-relaxed">
                          {svc.description}
                        </p>
                      </div>

                      <div className="pt-5 mt-4 border-t border-[#F1F5F9]">
                        <button
                          type="button"
                          onClick={() => handleServiceAction(svc.ctaTarget)}
                          className="inline-flex items-center gap-2 text-[14px] font-semibold text-[#C8102E] hover:text-[#A50D26] cursor-pointer whitespace-nowrap"
                        >
                          <span>{svc.ctaLabel}</span>
                          <ArrowRight
                            className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1"
                            strokeWidth={1.75}
                          />
                        </button>
                      </div>
                    </div>
                  </article>
                </RevealOnScroll>
              );
            })}
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 2: STREAMLINED 6-STEP INTERACTIVE EXPORT TIMELINE & BANK TT   */}
      {/* ===================================================================== */}
      <section
        id="how-to-buy"
        className="relative overflow-hidden auzio-section bg-[#F7F8FA] scroll-mt-24"
      >
        {/* Subtle Maritime Route / Coordinate Blueprint Texture */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.42]"
          style={{
            backgroundImage:
              'radial-gradient(rgba(11, 27, 51, 0.08) 1px, transparent 1px), linear-gradient(to right, rgba(11, 27, 51, 0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(11, 27, 51, 0.035) 1px, transparent 1px)',
            backgroundSize: '28px 28px, 112px 112px, 112px 112px',
          }}
          aria-hidden="true"
        />

        <div className="relative z-10 auzio-container space-y-10">
          <RevealOnScroll>
            <SectionHeader
              eyebrow="International Export Procedure"
              title="How to Buy — Step-by-Step Process"
              description="A single transparent 6-stage workflow from Japanese vehicle selection and written Max Bid Ceiling authorization to SMBC Tokyo Bank TT settlement and vessel arrival."
              className="mb-8"
            />
          </RevealOnScroll>

          {/* Interactive 6-Step Animated Crimson Connector Bar */}
          <RevealOnScroll delayMs={60}>
            <div className="rounded-2xl bg-white border border-[#E2E8F0] shadow-xs px-5 py-6 sm:px-8">
              <div className="relative">
                {/* Base Track + Animated Crimson Fill Connector (Compositor-only scaleX) */}
                <div
                  className="hidden md:block absolute top-5 left-8 right-8 h-[3px] rounded-full bg-[#E2E8F0] overflow-hidden"
                  aria-hidden="true"
                >
                  <div
                    className="h-full w-full origin-left bg-gradient-to-r from-[#C8102E] to-[#DC2626] transition-transform duration-300 ease-out"
                    style={{ transform: `scaleX(${progressRatio})` }}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 relative z-10">
                  {BUYING_STEPS.map((item, idx) => {
                    const isCompletedOrActive = idx <= activeStepIdx;
                    const isCurrent = idx === activeStepIdx;
                    return (
                      <button
                        key={item.step}
                        type="button"
                        onClick={() => setActiveStepIdx(idx)}
                        onMouseEnter={() => setActiveStepIdx(idx)}
                        className="group flex flex-col items-center text-center gap-2 focus:outline-none cursor-pointer"
                      >
                        <span
                          className={`w-10 h-10 rounded-full tabular-nums text-[13px] font-bold flex items-center justify-center border-2 transition-all duration-200 ${
                            isCurrent
                              ? 'bg-[#C8102E] border-[#C8102E] text-white scale-110 shadow-[0_6px_16px_rgba(200,16,46,0.32)]'
                              : isCompletedOrActive
                                ? 'bg-[#0B1B33] border-[#C8102E] text-white'
                                : 'bg-white border-[#CBD5E1] text-[#64748B] group-hover:border-[#0B1B33] group-hover:text-[#0B1B33]'
                          }`}
                        >
                          {item.step}
                        </span>
                        <span
                          className={`text-[12px] font-semibold leading-tight transition-colors ${
                            isCurrent
                              ? 'text-[#C8102E]'
                              : isCompletedOrActive
                                ? 'text-[#0F172A]'
                                : 'text-[#64748B] group-hover:text-[#0F172A]'
                          }`}
                        >
                          {item.shortLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </RevealOnScroll>

          {/* 6 Interactive Export Timeline Cards (01 through 06) */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {BUYING_STEPS.map((item, idx) => {
              const Icon = item.icon;
              const isActive = idx === activeStepIdx;

              return (
                <RevealOnScroll key={item.step} delayMs={Math.min(idx * 65, 360)} className="h-full">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setActiveStepIdx(idx)}
                    onMouseEnter={() => setActiveStepIdx(idx)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActiveStepIdx(idx);
                      }
                    }}
                    className={`h-full flex flex-col rounded-2xl bg-white p-6 border transition-all duration-300 cursor-pointer ${
                      isActive
                        ? 'border-[#C8102E] shadow-[0_14px_30px_-14px_rgba(200,16,46,0.22)] -translate-y-1'
                        : 'border-[#E2E8F0] shadow-xs hover:border-[#0B1B33]/35 hover:-translate-y-1 hover:shadow-md'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 mb-4">
                      <div
                        className={`w-12 h-12 rounded-xl flex items-center justify-center transition-colors duration-200 ${
                          isActive
                            ? 'bg-[#C8102E] text-white'
                            : 'bg-[#0B1B33] text-white'
                        }`}
                      >
                        <Icon className="w-5 h-5" strokeWidth={1.75} />
                      </div>
                      <span
                        className={`tabular-nums text-[26px] font-bold leading-none transition-colors duration-200 ${
                          isActive ? 'text-[#C8102E]' : 'text-[#CBD5E1]'
                        }`}
                      >
                        {item.step}
                      </span>
                    </div>

                    <h3 className="text-[17px] font-bold text-[#0F172A] leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-[14px] text-[#64748B] leading-relaxed mt-2.5 flex-1">
                      {item.detail}
                    </p>
                  </div>
                </RevealOnScroll>
              );
            })}
          </div>

          {/* Official Remittance Bank (Bound to CMS / Settings) & Governance Reference */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch pt-2">
            <RevealOnScroll className="h-full">
              <div className="h-full bg-[#0B1B33] text-white rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-5 border border-white/10 shadow-sm">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#F87171]">
                      Official Remittance Bank (Bank TT Only)
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyBankDetails()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-[12px] font-semibold text-white cursor-pointer transition-colors whitespace-nowrap"
                    >
                      {copiedBank ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
                          <span>Copied Details</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Wire Info</span>
                        </>
                      )}
                    </button>
                  </div>

                  <h3 className="text-[20px] font-bold text-white leading-snug">
                    {resolvedBank.bankName}
                  </h3>

                  <dl className="divide-y divide-white/10 text-[14px] tabular-nums">
                    <div className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                      <dt className="text-[#94A3B8]">Branch</dt>
                      <dd className="font-semibold text-white sm:text-right">
                        {resolvedBank.bankBranch}
                      </dd>
                    </div>
                    <div className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                      <dt className="text-[#94A3B8]">Beneficiary</dt>
                      <dd className="font-semibold text-white sm:text-right">
                        {resolvedBank.accountName}
                      </dd>
                    </div>
                    <div className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                      <dt className="text-[#94A3B8]">Account No.</dt>
                      <dd className="font-semibold text-white sm:text-right">
                        {resolvedBank.accountNumber}
                      </dd>
                    </div>
                    <div className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                      <dt className="text-[#94A3B8]">SWIFT / BIC</dt>
                      <dd className="font-semibold text-white sm:text-right">
                        {resolvedBank.swiftCode}
                      </dd>
                    </div>
                    <div className="py-2.5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-1">
                      <dt className="text-[#94A3B8] shrink-0">Bank Address</dt>
                      <dd className="font-medium text-[#E2E8F0] sm:text-right">
                        {resolvedBank.bankAddress}
                      </dd>
                    </div>
                  </dl>
                </div>

                <p className="text-[13px] text-[#CBD5E1] pt-3 border-t border-white/10 leading-relaxed">
                  Always verify the beneficiary name matches{' '}
                  <strong className="text-white">{resolvedBank.accountName}</strong> and quote your
                  exact Proforma Invoice number on every Bank TT transfer slip.
                </p>
              </div>
            </RevealOnScroll>

            <RevealOnScroll delayMs={100} className="h-full">
              <div className="h-full rounded-2xl bg-white border border-[#E2E8F0] shadow-xs p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="auzio-eyebrow">Transparent Operations Commitment</div>
                  <h3 className="text-[20px] font-bold text-[#0F172A]">
                    Staff-Managed Trade Governance
                  </h3>
                  <ul className="space-y-3.5 text-[14px] text-[#475569] leading-relaxed">
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2
                        className="w-5 h-5 text-[#16A34A] shrink-0 mt-0.5"
                        strokeWidth={1.75}
                      />
                      <span>{EN_COPY.transparency.auctionNotice}</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2
                        className="w-5 h-5 text-[#16A34A] shrink-0 mt-0.5"
                        strokeWidth={1.75}
                      />
                      <span>{EN_COPY.transparency.vesselNotice}</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2
                        className="w-5 h-5 text-[#16A34A] shrink-0 mt-0.5"
                        strokeWidth={1.75}
                      />
                      <span>{EN_COPY.transparency.paymentNotice}</span>
                    </li>
                  </ul>
                </div>

                <div className="pt-4 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[13px] text-[#64748B]">
                    Ready to source your next vehicle directly from Japan?
                  </span>
                  <button
                    type="button"
                    onClick={onOpenSourcingWizard}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] bg-[#C8102E] hover:bg-[#A50D26] text-white text-[13px] font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Start Sourcing Request</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            </RevealOnScroll>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 3: ABOUT AUZIO TRADERS (YOKOHAMA PORT VISUAL CARD + STORY)    */}
      {/* ===================================================================== */}
      <section
        id="about"
        className="auzio-section bg-white border-y border-[#E5E7EB] scroll-mt-24"
      >
        <div className="auzio-container">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            {/* Left Visual Card: Yokohama Port Automotive Logistics Hub */}
            <RevealOnScroll className="lg:col-span-6 flex">
              <div className="w-full rounded-2xl overflow-hidden border border-[#E2E8F0] bg-[#0B1B33] text-white shadow-sm flex flex-col">
                <div className="relative h-64 sm:h-72 lg:h-80 w-full overflow-hidden bg-[#0B1B33]">
                  {!failedImages.about ? (
                    <img
                      src={aboutYokohamaLogisticsImg}
                      alt="Yokohama Daikoku Pier automotive export logistics hub overlooking Yokohama Bay Bridge with staged export vehicles"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() => setFailedImages((prev) => ({ ...prev, about: true }))}
                      className="h-full w-full object-cover object-center transition-transform duration-500 ease-out hover:scale-[1.04]"
                    />
                  ) : (
                    <div className="h-full w-full bg-gradient-to-br from-[#0B1B33] to-[#1E3A66]" />
                  )}
                  <div
                    className="absolute inset-0 bg-gradient-to-t from-[#0B1B33] via-[#0B1B33]/25 to-transparent pointer-events-none"
                    aria-hidden="true"
                  />
                  <div className="absolute bottom-4 left-6 right-6">
                    <div className="text-[12px] font-semibold uppercase tracking-[0.1em] text-[#F87171]">
                      Yokohama Export Operations · Kanagawa, Japan
                    </div>
                    <div className="text-[20px] font-bold leading-snug text-white mt-1">
                      Verified Japanese Sourcing &amp; Export Compliance
                    </div>
                  </div>
                </div>

                <div className="p-6 sm:p-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-[14px] text-[#E2E8F0] border-t border-white/10">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0" strokeWidth={2} />
                    <span>Licensed Yokohama Operations</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0" strokeWidth={2} />
                    <span>Written Max Bid Protection</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0" strokeWidth={2} />
                    <span>SMBC Corporate Bank TT</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0" strokeWidth={2} />
                    <span>JEVIC, QISJ, EAA &amp; DAFF</span>
                  </div>
                </div>
              </div>
            </RevealOnScroll>

            {/* Right Column: About Narrative */}
            <RevealOnScroll delayMs={110} className="lg:col-span-6 flex flex-col justify-center">
              <div className="space-y-5">
                <div className="auzio-eyebrow">About Auzio Traders</div>
                <h2 className="auzio-h2 text-[#0F172A] text-[26px] sm:text-[32px] leading-tight">
                  {landingContent.aboutHeadline ||
                    'Built in Japan for Transparent Global Automotive Trade'}
                </h2>
                <p className="text-[16px] text-[#475569] leading-relaxed">
                  {landingContent.aboutIntro}
                </p>
                <p className="text-[16px] text-[#475569] leading-relaxed">
                  {landingContent.aboutMission}
                </p>
                <p className="text-[16px] text-[#475569] leading-relaxed">
                  {landingContent.aboutTransparency}
                </p>

                <div className="pt-4 border-t border-[#E2E8F0] grid grid-cols-3 gap-4">
                  <div>
                    <div className="text-[22px] font-bold text-[#0F172A] tabular-nums">130+</div>
                    <div className="text-[12px] text-[#64748B] mt-0.5">Japanese Auction Lanes</div>
                  </div>
                  <div>
                    <div className="text-[22px] font-bold text-[#0F172A] tabular-nums">4 Ports</div>
                    <div className="text-[12px] text-[#64748B] mt-0.5">
                      Yokohama, Nagoya, Kobe, Osaka
                    </div>
                  </div>
                  <div>
                    <div className="text-[22px] font-bold text-[#C8102E] tabular-nums">100%</div>
                    <div className="text-[12px] text-[#64748B] mt-0.5">
                      Translated Inspection Sheets
                    </div>
                  </div>
                </div>
              </div>
            </RevealOnScroll>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* SECTION 4: FREQUENTLY ASKED QUESTIONS (STAGGERED SCROLL REVEAL)       */}
      {/* ===================================================================== */}
      <section id="faq" className="auzio-section bg-[#F7F8FA] scroll-mt-24">
        <div className="auzio-container max-w-[920px]">
          <RevealOnScroll>
            <SectionHeader
              eyebrow="Export Clarity"
              title="Frequently Asked Questions"
              description="Direct answers on purchasing, Bank TT payments, FOB vs. CIF pricing, inspections, and live Japanese car auctions."
            />
          </RevealOnScroll>

          <div className="space-y-3">
            {landingContent.faqs.map((faq, idx) => {
              const isOpen = openFaqId === faq.id;
              return (
                <RevealOnScroll key={faq.id} delayMs={Math.min(idx * 55, 320)}>
                  <div
                    className={`rounded-2xl border bg-white overflow-hidden transition-colors duration-200 ${
                      isOpen
                        ? 'border-[#C8102E]/45 shadow-sm'
                        : 'border-[#E2E8F0] hover:border-[#CBD5E1]'
                    }`}
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                      className="w-full px-6 py-5 text-left flex items-center justify-between gap-4 hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                    >
                      <span className="text-[16px] font-semibold text-[#0F172A]">
                        {faq.question}
                      </span>
                      <ChevronDown
                        className={`w-5 h-5 text-[#64748B] shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-[#C8102E]' : ''
                        }`}
                        strokeWidth={1.75}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-6 pb-5 pt-1 text-[14px] text-[#475569] leading-relaxed border-t border-[#F1F5F9]">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                </RevealOnScroll>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
