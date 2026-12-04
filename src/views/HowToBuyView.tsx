import {
  Anchor,
  ArrowRight,
  Building2,
  Car,
  CheckCircle2,
  ChevronDown,
  FileCheck2,
  Gavel,
  Globe2,
  Landmark,
  ShieldCheck,
  Ship,
  UserPlus,
} from 'lucide-react';
import { useState } from 'react';
import { RevealOnScroll, SectionHeader } from '../components/ui/DesignSystem';
import { PROCESS_STEPS } from '../data/landingDefaults';
import { EN_COPY } from '../i18n/en';
import type { AppView, CompanySettings, LandingPageContent } from '../types/portal';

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

const SERVICE_ICONS = [
  Car,
  Gavel,
  Globe2,
  Anchor,
  ShieldCheck,
  Ship,
  FileCheck2,
  Building2,
];

const BUYING_STEPS = [
  {
    step: '01',
    icon: UserPlus,
    title: 'Register Your Buyer or Dealer Account',
    detail:
      'Create a verified Customer or Dealer account with your consignee details, destination country, and preferred discharge port. Your Yokohama export coordinator is assigned automatically.',
  },
  {
    step: '02',
    icon: Gavel,
    title: 'Select Stock or Submit an Auction Sourcing Request',
    detail:
      'Browse available Japanese stock or live Japanese auto auctions (USS, TAA, CAA, HAA). Our team shortlists matching units and translates original Japanese inspection sheets into English.',
  },
  {
    step: '03',
    icon: ShieldCheck,
    title: 'Approve Itemized Quotation & Maximum Bid Ceiling',
    detail:
      'Review our transparent cost breakdown separating fixed charges (Export Docs, JEVIC/QISJ Inspection) from variable estimates (Auction Hammer Price, Ocean Freight) and authorize a strict Maximum Bid Ceiling.',
  },
  {
    step: '04',
    icon: Landmark,
    title: 'Remit Official Bank TT Payment (SMBC Tokyo)',
    detail:
      'Once your vehicle is secured, we issue an official Proforma Invoice with Sumitomo Mitsui Banking Corporation (SMBC) Tokyo SWIFT wire details for secure Bank Telegraphic Transfer settlement.',
  },
  {
    step: '05',
    icon: Ship,
    title: 'Pre-Export Inspection & Vessel Booking',
    detail:
      'Your vehicle enters our Yokohama, Nagoya, Kobe, or Osaka export yard for mandatory destination compliance (QISJ, JEVIC, DAFF Biosecurity, or EAA) and scheduled Ro-Ro or container loading.',
  },
  {
    step: '06',
    icon: FileCheck2,
    title: 'DHL Dispatch of Original Bill of Lading & Clearance',
    detail:
      'Upon vessel departure, digital copies of your Bill of Lading, Export Certificate, English Translation, and Inspection Certificate are uploaded to your portal while originals ship via DHL Express.',
  },
];

export function HowToBuyView({
  settings,
  landingContent,
  onOpenLogin,
  onOpenSourcingWizard,
  onNavigateView,
}: HowToBuyViewProps) {
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [openFaqId, setOpenFaqId] = useState<string | null>(landingContent.faqs[0]?.id || null);

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleServiceAction = (
    target: LandingPageContent['services'][number]['ctaTarget']
  ) => {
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

  return (
    <div className="bg-[#F7F8FA] text-[#111827]">
      {/* Unified Navy Patterned Hero */}
      <section className="auzio-navy-pattern text-white border-b border-white/10">
        <div className="auzio-container py-14 sm:py-20 space-y-6">
          <div className="max-w-3xl space-y-3">
            <div className="auzio-eyebrow text-[#C8102E]">
              Services · How to Buy · About Auzio Traders
            </div>
            <h1 className="auzio-h1 text-white">Services</h1>
            <p className="text-[16px] text-[#CBD5E1] leading-relaxed">
              Explore our end-to-end Japanese vehicle export services, step-by-step international
              purchasing procedure, corporate banking details, and company background—all in one
              place.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => scrollToSection('services')}
                className="px-4 py-2 rounded-[10px] bg-[#13284A] hover:bg-white/15 border border-white/15 text-[13px] font-semibold text-white cursor-pointer transition-colors"
              >
                Our Services
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('how-to-buy')}
                className="px-4 py-2 rounded-[10px] bg-[#13284A] hover:bg-white/15 border border-white/15 text-[13px] font-semibold text-white cursor-pointer transition-colors"
              >
                How to Buy
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('about')}
                className="px-4 py-2 rounded-[10px] bg-[#13284A] hover:bg-white/15 border border-white/15 text-[13px] font-semibold text-white cursor-pointer transition-colors"
              >
                About Us
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('faq')}
                className="px-4 py-2 rounded-[10px] bg-[#13284A] hover:bg-white/15 border border-white/15 text-[13px] font-semibold text-white cursor-pointer transition-colors"
              >
                FAQ
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenLogin}
                className="auzio-btn auzio-btn-primary"
              >
                <Building2 className="w-5 h-5" strokeWidth={1.75} />
                <span>Sign In / Register Buyer Account</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onNavigateView('home', { sourceMode: 'curated', anchor: 'vehicle-catalog' })
                }
                className="auzio-btn auzio-btn-ghost"
              >
                <span>Browse Stock &amp; Live Auctions</span>
                <ArrowRight className="w-5 h-5" strokeWidth={1.75} />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 1: OUR SERVICES (Icon-Led Cards, Zero Broken Screenshots) */}
      <section id="services" className="auzio-section bg-white border-b border-[#E5E7EB] scroll-mt-24">
        <RevealOnScroll className="auzio-container">
          <SectionHeader
            eyebrow="End-to-End Automotive Trade"
            title="Our Services"
            description="Comprehensive vehicle sourcing, live Japanese auction bidding, pre-shipment inspections, and global ocean freight tailored for individual buyers and dealerships."
          />

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {landingContent.services.map((svc, idx) => {
              const Icon = SERVICE_ICONS[idx % SERVICE_ICONS.length];
              return (
                <div
                  key={svc.id}
                  className="auzio-card-web auzio-card-hover flex flex-col justify-between gap-5"
                >
                  <div className="space-y-4">
                    <div className="w-12 h-12 rounded-xl bg-[#0B1B33] text-white flex items-center justify-center">
                      <Icon className="w-5 h-5" strokeWidth={1.75} />
                    </div>
                    <div>
                      <h3 className="auzio-h3 text-[#111827]">{svc.title}</h3>
                      <p className="text-[14px] text-[#6B7280] mt-2 leading-relaxed">
                        {svc.description}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleServiceAction(svc.ctaTarget)}
                    className="inline-flex items-center gap-2 text-[14px] font-semibold text-[#C8102E] hover:text-[#A50D26] cursor-pointer self-start"
                  >
                    <span>{svc.ctaLabel}</span>
                    <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              );
            })}
          </div>
        </RevealOnScroll>
      </section>

      {/* SECTION 2: HOW TO BUY (5-Step Dark Band + 6-Step Detailed Guide + Bank TT) */}
      <section id="how-to-buy" className="auzio-section bg-[#F7F8FA] scroll-mt-24">
        <RevealOnScroll className="auzio-container space-y-12">
          <SectionHeader
            eyebrow="International Export Procedure"
            title="How to Buy — Step-by-Step Process"
            description="A transparent workflow from Japanese vehicle selection and written Max Bid Ceiling authorization to SMBC Tokyo Bank TT settlement and vessel arrival."
          />

          {/* Interactive 5-Step Dark Band with Connecting Line & Red Numbered Squares */}
          <div className="auzio-navy-pattern text-white rounded-2xl p-6 sm:p-8 border border-white/10">
            <div className="relative">
              <div
                className="hidden lg:block absolute top-8 left-12 right-12 h-0.5 bg-white/15"
                aria-hidden="true"
              >
                <div
                  className="h-full bg-[#C8102E] transition-all duration-300"
                  style={{ width: `${(activeStepIdx / (PROCESS_STEPS.length - 1)) * 100}%` }}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 relative z-10">
                {PROCESS_STEPS.map((item, idx) => {
                  const isActive = idx === activeStepIdx;
                  return (
                    <button
                      key={item.step}
                      type="button"
                      onClick={() => setActiveStepIdx(idx)}
                      onMouseEnter={() => setActiveStepIdx(idx)}
                      className={`text-left p-5 rounded-2xl border transition-all cursor-pointer ${
                        isActive
                          ? 'bg-[#13284A] border-[#C8102E]'
                          : 'bg-[#13284A]/60 border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-[10px] bg-[#C8102E] text-white tabular-nums text-[13px] font-bold flex items-center justify-center mb-4">
                        {item.step}
                      </div>
                      <h3 className="text-[16px] font-semibold text-white">{item.title}</h3>
                      <p className="text-[13px] text-[#CBD5E1] mt-2 leading-relaxed">
                        {item.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Detailed 6-Stage Trade Execution Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {BUYING_STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="auzio-card-web auzio-card-hover space-y-4 flex flex-col"
                >
                  <div className="flex items-center justify-between">
                    <div className="w-12 h-12 rounded-xl bg-[#0B1B33] text-white flex items-center justify-center">
                      <Icon className="w-5 h-5" strokeWidth={1.75} />
                    </div>
                    <span className="tabular-nums text-[24px] font-bold text-[#E5E7EB]">
                      {item.step}
                    </span>
                  </div>
                  <h3 className="auzio-h3 text-[#111827]">{item.title}</h3>
                  <p className="text-[14px] text-[#6B7280] leading-relaxed flex-1">
                    {item.detail}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Official Banking & Honest Workflow Reference */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-[#0B1B33] text-white rounded-2xl p-6 sm:p-8 space-y-4 border border-white/10">
              <div className="auzio-eyebrow text-[#C8102E]">
                Official Remittance Bank (Bank TT Only)
              </div>
              <h3 className="auzio-h3 text-white">{settings.bankName}</h3>
              <div className="space-y-2 text-[14px] text-[#CBD5E1] tabular-nums">
                <div>Branch: {settings.bankBranch}</div>
                <div>Beneficiary: {settings.accountName}</div>
                <div>Account No.: {settings.accountNumber}</div>
                <div>SWIFT / BIC: {settings.swiftCode}</div>
                <div>Bank Address: {settings.bankAddress}</div>
              </div>
              <p className="text-[13px] text-[#CBD5E1] pt-3 border-t border-white/10">
                Always verify the beneficiary name matches {settings.accountName} and quote your
                exact Proforma Invoice number on every Bank TT transfer slip.
              </p>
            </div>

            <div className="auzio-card-web space-y-4">
              <div className="auzio-eyebrow">Transparent Operations Commitment</div>
              <h3 className="auzio-h3 text-[#111827]">Staff-Managed Trade Governance</h3>
              <ul className="space-y-3 text-[14px] text-[#6B7280] leading-relaxed list-disc pl-5">
                <li>{EN_COPY.transparency.auctionNotice}</li>
                <li>{EN_COPY.transparency.vesselNotice}</li>
                <li>{EN_COPY.transparency.paymentNotice}</li>
              </ul>
            </div>
          </div>
        </RevealOnScroll>
      </section>

      {/* SECTION 3: ABOUT AUZIO TRADERS */}
      <section id="about" className="auzio-section bg-white border-y border-[#E5E7EB] scroll-mt-24">
        <RevealOnScroll className="auzio-container">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-5">
              <div className="auzio-navy-pattern rounded-2xl p-8 text-white border border-white/10 space-y-6">
                <div className="w-12 h-12 rounded-xl bg-[#C8102E] text-white flex items-center justify-center">
                  <ShieldCheck className="w-6 h-6" strokeWidth={1.75} />
                </div>
                <div className="space-y-2">
                  <div className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#CBD5E1]">
                    Yokohama Export Operations
                  </div>
                  <div className="text-[24px] font-bold leading-snug text-white">
                    Verified Japanese Sourcing &amp; Export Compliance
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 pt-2 border-t border-white/10 text-[14px] text-[#CBD5E1]">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" strokeWidth={1.75} />
                    <span>Licensed Yokohama Export Operations</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" strokeWidth={1.75} />
                    <span>Written Max Bid Ceiling Protection</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" strokeWidth={1.75} />
                    <span>SMBC Corporate Bank TT Settlement</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" strokeWidth={1.75} />
                    <span>JEVIC, QISJ, EAA, MPI &amp; DAFF Support</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-4">
              <div className="auzio-eyebrow">About Auzio Traders</div>
              <h2 className="auzio-h2 text-[#111827]">{landingContent.aboutHeadline}</h2>
              <p className="text-[16px] text-[#6B7280] leading-relaxed">
                {landingContent.aboutIntro}
              </p>
              <p className="text-[16px] text-[#6B7280] leading-relaxed">
                {landingContent.aboutMission}
              </p>
              <p className="text-[16px] text-[#6B7280] leading-relaxed">
                {landingContent.aboutTransparency}
              </p>
            </div>
          </div>
        </RevealOnScroll>
      </section>

      {/* SECTION 4: FREQUENTLY ASKED QUESTIONS */}
      <section id="faq" className="auzio-section bg-[#F7F8FA] scroll-mt-24">
        <RevealOnScroll className="auzio-container max-w-[900px]">
          <SectionHeader
            eyebrow="Export Clarity"
            title="Frequently Asked Questions"
            description="Direct answers on purchasing, Bank TT payments, FOB vs. CIF pricing, inspections, and live Japanese car auctions."
          />

          <div className="divide-y divide-[#E5E7EB] border border-[#E5E7EB] rounded-2xl overflow-hidden bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
            {landingContent.faqs.map((faq) => {
              const isOpen = openFaqId === faq.id;
              return (
                <div key={faq.id}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                    className="w-full px-6 py-5 text-left flex items-center justify-between gap-4 hover:bg-[#F9FAFB] transition-colors cursor-pointer"
                  >
                    <span className="text-[16px] font-semibold text-[#111827]">
                      {faq.question}
                    </span>
                    <ChevronDown
                      className={`w-5 h-5 text-[#6B7280] shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-[#C8102E]' : ''
                      }`}
                      strokeWidth={1.75}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-6 pb-5 text-[14px] text-[#6B7280] leading-relaxed">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </RevealOnScroll>
      </section>
    </div>
  );
}
