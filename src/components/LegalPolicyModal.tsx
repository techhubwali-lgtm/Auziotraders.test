import { FileText, Shield, Ship, X } from 'lucide-react';
import type { CompanySettings } from '../types/portal';
import { useModalEscapeAndLock } from './ui/DesignSystem';

export type LegalPolicyType = 'privacy' | 'terms' | 'shipping';

interface LegalPolicyModalProps {
  policy: LegalPolicyType;
  settings: CompanySettings;
  contactEmail?: string;
  contactAddress?: string;
  onClose: () => void;
}

export function LegalPolicyModal({
  policy,
  settings,
  contactEmail,
  contactAddress,
  onClose,
}: LegalPolicyModalProps) {
  const companyName = settings.legalName || settings.companyName || 'Auzio Traders';
  const email = settings.supportEmail || contactEmail || '';
  const address = settings.officeAddress || contactAddress || '';

  const titles: Record<LegalPolicyType, { title: string; subtitle: string }> = {
    privacy: {
      title: 'Privacy Policy (UK GDPR)',
      subtitle: `How ${companyName} collects, stores, and protects customer and export compliance data.`,
    },
    terms: {
      title: 'Terms & Conditions',
      subtitle: 'Commercial export terms, auction bid ceiling authorization, and payment settlement.',
    },
    shipping: {
      title: 'Shipping & UK Import Policy',
      subtitle: 'Ro-Ro & container bookings from Japan to Southampton, Liverpool, and worldwide ports.',
    },
  };

  useModalEscapeAndLock(true, onClose);

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="auzio-modal-in relative bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col border border-slate-200 shadow-2xl overflow-hidden">
        <div className="bg-[#0B1B33] text-white px-6 py-4 flex items-center justify-between gap-4 border-b-2 border-[#C8102E]">
          <div className="flex items-center gap-3">
            {policy === 'privacy' && <Shield className="w-5 h-5 text-[#C8102E]" />}
            {policy === 'terms' && <FileText className="w-5 h-5 text-[#C8102E]" />}
            {policy === 'shipping' && <Ship className="w-5 h-5 text-[#C8102E]" />}
            <div>
              <h2 className="text-base font-bold">{titles[policy].title}</h2>
              <p className="text-xs text-slate-300">{titles[policy].subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close policy dialog"
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 max-h-[70vh] overflow-y-auto space-y-4 text-sm text-[#6B7280] leading-relaxed">
          {policy === 'privacy' && (
            <>
              <p>
                {companyName} processes personal and corporate data in compliance with UK GDPR and
                applicable data protection laws strictly for sourcing vehicles, issuing quotations
                and invoices, completing Japanese export customs declarations, and dispatching
                original shipping documents.
              </p>
              <h3 className="text-[#111827] font-semibold text-sm">1. Data We Collect</h3>
              <p>
                Name, business name, email address, telephone/WhatsApp number, consignee and notify
                party details, DHL courier address, UK VAT/Company Registration numbers, KYC
                verification documents, and transaction records.
              </p>
              <h3 className="text-[#111827] font-semibold text-sm">2. Lawful Basis &amp; Retention</h3>
              <p>
                We process your data to perform export contracts, satisfy anti-money-laundering /
                KYC and customs legal obligations, and maintain statutory accounting records. Access
                is strictly limited by role-based security rules; we never sell customer data.
              </p>
              <h3 className="text-[#111827] font-semibold text-sm">3. Your UK GDPR Rights</h3>
              <p>
                You may request access to, correction of, or restriction of your personal data
                subject to statutory export/tax record retention rules.
                {email && (
                  <>
                    {' '}
                    Contact our compliance desk at{' '}
                    <strong className="text-[#111827]">{email}</strong>
                    {address ? ` or write to ${address}` : ''}.
                  </>
                )}
              </p>
            </>
          )}

          {policy === 'terms' && (
            <>
              <p>
                All vehicle purchases and exports arranged by {companyName} are governed by the
                written terms on your issued Proforma Invoice and approved Quotation.
              </p>
              <h3 className="text-[#111827] font-semibold text-sm">1. Written Max Bid Ceiling</h3>
              <p>
                For Japanese auto auction purchases, buyers authorize a written Maximum Bid Ceiling
                in advance. Bids are never placed above the customer&apos;s authorized ceiling.
              </p>
              <h3 className="text-[#111827] font-semibold text-sm">2. Exchange Rates &amp; Settlement</h3>
              <p>
                Website currency conversions are provided as estimates using daily market rates.
                When an official quotation or invoice is issued, the applied exchange rate is locked
                on that document. Payments are settled exclusively to the verified corporate bank
                account published on your official Proforma Invoice.
              </p>
              <h3 className="text-[#111827] font-semibold text-sm">3. UK &amp; Destination Compliance</h3>
              <p>
                Estimated UK landed calculations include 10% UK import duty and 20% UK VAT for
                guidance only. Final customs duty, VAT, NOVA/IVA registration, and local port
                clearance charges are determined by HMRC and destination port authorities.
              </p>
            </>
          )}

          {policy === 'shipping' && (
            <>
              <p>
                {companyName} coordinates Roll-on/Roll-off (Ro-Ro) and container shipments from
                major Japanese export ports (Yokohama, Nagoya, Kobe, Osaka, and Hakata) to UK ports
                including Southampton and Liverpool, as well as worldwide destinations.
              </p>
              <h3 className="text-[#111827] font-semibold text-sm">1. Schedules &amp; Transit Times</h3>
              <p>
                Vessel ETD and ETA dates are carrier estimates and may change due to maritime
                conditions, port congestion, or customs inspections.
              </p>
              <h3 className="text-[#111827] font-semibold text-sm">2. Document Release Policy</h3>
              <p>
                Original Bills of Lading and Export Certificates are released to your Customer
                Portal and dispatched via tracked courier once full invoice balance has been
                verified and cleared in our corporate account.
              </p>
              <h3 className="text-[#111827] font-semibold text-sm">3. Marine Transit Insurance</h3>
              <p>
                Optional marine transit coverage can be included on your Proforma Invoice prior to
                vessel departure.
              </p>
            </>
          )}
        </div>

        <div className="px-6 py-3.5 bg-[#F7F8FA] border-t border-[#E5E7EB] flex justify-end">
          <button type="button" onClick={onClose} className="auzio-btn-secondary">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
