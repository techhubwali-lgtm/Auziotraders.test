import {
  Facebook,
  Instagram,
  Linkedin,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Youtube,
} from 'lucide-react';
import { OFFICIAL_LOGO_URL } from '../data/landingDefaults';
import type { AppView, CompanySettings, LandingPageContent } from '../types/portal';
import type { LegalPolicyType } from './LegalPolicyModal';

interface FooterProps {
  settings: CompanySettings;
  landingContent: LandingPageContent;
  onNavigateView: (
    view: AppView,
    opts?: { sourceMode?: 'curated' | 'live_auctions' | 'dealer_stock' | 'jp_direct_dealers'; anchor?: string }
  ) => void;
  onOpenPolicy: (policy: LegalPolicyType) => void;
}

export function Footer({
  settings,
  landingContent,
  onNavigateView,
  onOpenPolicy,
}: FooterProps) {
  const year = new Date().getFullYear();

  const companyName = settings.companyName || 'Auzio Traders';
  const legalName = settings.legalName || companyName;
  const address = settings.officeAddress || landingContent.contactAddress || '';
  const phone = settings.supportPhone || landingContent.contactPhone || '';
  const whatsapp = settings.whatsappNumber || landingContent.contactWhatsapp || '';
  const email = settings.supportEmail || landingContent.contactEmail || '';
  const sanitizedWa = whatsapp.replace(/[^\d]/g, '');
  const logoSrc = settings.logoUrl || OFFICIAL_LOGO_URL;

  return (
    <footer className="bg-[#0B1B33] text-slate-300 border-t-2 border-[#C8102E] no-print">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
          {/* Column 1: Company Info & Uncut Logo */}
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => onNavigateView('home')}
              className="flex items-center gap-3 text-left cursor-pointer"
            >
              <span className="h-12 px-2.5 rounded-lg bg-white flex items-center justify-center shrink-0">
                <img
                  src={logoSrc}
                  alt={`${companyName} logo`}
                  className="h-10 w-auto object-contain"
                />
              </span>
              <div>
                <div className="text-base font-bold text-white">{companyName}</div>
                <div className="text-xs text-slate-300">Japan Vehicle Export</div>
              </div>
            </button>
            <p className="text-xs text-slate-300 leading-relaxed">
              Japanese used vehicle sourcing, pre-export inspection coordination, and Ro-Ro &amp;
              container shipping to UK and international ports.
            </p>
            {(settings.companyRegistrationNumber || settings.licenseNumber) && (
              <div className="text-xs text-slate-400 space-y-0.5">
                {settings.companyRegistrationNumber && (
                  <div>Company Reg: {settings.companyRegistrationNumber}</div>
                )}
                {settings.licenseNumber && <div>Dealer Licence: {settings.licenseNumber}</div>}
              </div>
            )}
            <div className="flex items-center gap-2 pt-1">
              {landingContent.socialLinks?.facebook && (
                <a
                  href={landingContent.socialLinks.facebook}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${companyName} on Facebook`}
                  className="w-8 h-8 rounded-lg bg-white/10 hover:bg-[#C8102E] text-slate-200 hover:text-white flex items-center justify-center transition-colors"
                >
                  <Facebook className="w-4 h-4" />
                </a>
              )}
              {landingContent.socialLinks?.instagram && (
                <a
                  href={landingContent.socialLinks.instagram}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${companyName} on Instagram`}
                  className="w-8 h-8 rounded-lg bg-white/10 hover:bg-[#C8102E] text-slate-200 hover:text-white flex items-center justify-center transition-colors"
                >
                  <Instagram className="w-4 h-4" />
                </a>
              )}
              {landingContent.socialLinks?.youtube && (
                <a
                  href={landingContent.socialLinks.youtube}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${companyName} on YouTube`}
                  className="w-8 h-8 rounded-lg bg-white/10 hover:bg-[#C8102E] text-slate-200 hover:text-white flex items-center justify-center transition-colors"
                >
                  <Youtube className="w-4 h-4" />
                </a>
              )}
              {landingContent.socialLinks?.linkedin && (
                <a
                  href={landingContent.socialLinks.linkedin}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${companyName} on LinkedIn`}
                  className="w-8 h-8 rounded-lg bg-white/10 hover:bg-[#C8102E] text-slate-200 hover:text-white flex items-center justify-center transition-colors"
                >
                  <Linkedin className="w-4 h-4" />
                </a>
              )}
            </div>
          </div>

          {/* Column 2: Quick Links */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white mb-4">
              Quick Links
            </h3>
            <ul className="space-y-2 text-xs">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateView('home')}
                  className="text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  Home
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() =>
                    onNavigateView('home', { sourceMode: 'curated', anchor: 'vehicle-catalog' })
                  }
                  className="text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  Available Stock
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() =>
                    onNavigateView('home', {
                      sourceMode: 'live_auctions',
                      anchor: 'vehicle-catalog',
                    })
                  }
                  className="text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  Live Japanese Auctions
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() =>
                    onNavigateView('home', {
                      sourceMode: 'dealer_stock',
                      anchor: 'vehicle-catalog',
                    })
                  }
                  className="text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  Goo-net &amp; CarSensor
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() =>
                    onNavigateView('home', {
                      sourceMode: 'jp_direct_dealers',
                      anchor: 'vehicle-catalog',
                    })
                  }
                  className="text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  JP Direct Dealers
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateView('how_to_buy')}
                  className="text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  How It Works
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateView('shipping')}
                  className="text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  Shipping &amp; Ports
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigateView('track')}
                  className="text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  Track Order &amp; Vessel
                </button>
              </li>
            </ul>
          </div>

          {/* Column 3: Services */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white mb-4">
              Export Services
            </h3>
            <ul className="space-y-2 text-xs">
              {(landingContent.services || []).slice(0, 6).map((svc) => (
                <li key={svc.id}>
                  <button
                    type="button"
                    onClick={() => onNavigateView('how_to_buy', { anchor: 'services' })}
                    className="text-slate-300 hover:text-white transition-colors cursor-pointer text-left"
                  >
                    {svc.title}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 4: Single-Source Contact Details (never fabricated) */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white mb-4">
              Contact Us
            </h3>
            {address || phone || sanitizedWa || email ? (
              <ul className="space-y-3 text-xs text-slate-300">
                {address && (
                  <li className="flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-[#C8102E] shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{address}</span>
                  </li>
                )}
                {phone && (
                  <li>
                    <a
                      href={`tel:${phone.replace(/\s+/g, '')}`}
                      className="flex items-center gap-2.5 hover:text-white transition-colors"
                    >
                      <Phone className="w-4 h-4 text-[#C8102E] shrink-0" />
                      <span className="tabular-nums">{phone}</span>
                    </a>
                  </li>
                )}
                {sanitizedWa && (
                  <li>
                    <a
                      href={`https://wa.me/${sanitizedWa}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2.5 hover:text-white transition-colors"
                    >
                      <MessageCircle className="w-4 h-4 text-[#16A34A] shrink-0" />
                      <span>WhatsApp: {whatsapp}</span>
                    </a>
                  </li>
                )}
                {email && (
                  <li>
                    <a
                      href={`mailto:${email}`}
                      className="flex items-center gap-2.5 hover:text-white transition-colors"
                    >
                      <Mail className="w-4 h-4 text-[#C8102E] shrink-0" />
                      <span>{email}</span>
                    </a>
                  </li>
                )}
              </ul>
            ) : (
              <p className="text-xs text-slate-400">
                Use the inquiry form on our Contact section to reach our export desk.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Legal Bar */}
      <div className="border-t border-white/10 bg-[#081326]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
          <div>
            &copy; {year} {legalName}. All rights reserved.
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => onOpenPolicy('privacy')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Privacy Policy (UK GDPR)
            </button>
            <button
              type="button"
              onClick={() => onOpenPolicy('terms')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Terms &amp; Conditions
            </button>
            <button
              type="button"
              onClick={() => onOpenPolicy('shipping')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Shipping Policy
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
