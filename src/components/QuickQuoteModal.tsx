import { Check, CheckCircle2, Copy, FileText, Loader2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { calculateCif, formatMoney, GLOBAL_PORTS, SHIPPING_REGIONS } from '../data/ports';
import { submitBuyerInquiry } from '../services/firestoreService';
import type {
  CompanySettings,
  CurrencyCode,
  ShippingMethod,
  Vehicle,
} from '../types/portal';
import { calculateUkLandedEstimate, isValidEmail, isValidIntlPhone } from '../utils/formatters';
import { FieldError, useModalEscapeAndLock } from './ui/DesignSystem';

interface QuickQuoteModalProps {
  vehicles: Vehicle[];
  persistedVehicleIds: Set<string>;
  currency: CurrencyCode;
  settings: CompanySettings;
  defaultVehicleId?: string;
  initialPortId?: string;
  initialShippingMethod?: ShippingMethod;
  initialIncludeInsurance?: boolean;
  onClose: () => void;
  onTrackOrder: (trackingCode: string) => void;
  onOpenProforma: (params: {
    vehicle: Vehicle;
    portId: string;
    shippingMethod: ShippingMethod;
    includeInsurance: boolean;
    consigneeName: string;
    consigneePhone: string;
    consigneeEmail: string;
    trackingCode: string;
  }) => void;
}

export function QuickQuoteModal({
  vehicles,
  persistedVehicleIds,
  currency,
  settings,
  defaultVehicleId,
  initialPortId,
  initialShippingMethod,
  initialIncludeInsurance,
  onClose,
  onTrackOrder,
  onOpenProforma,
}: QuickQuoteModalProps) {
  const availableVehicles = vehicles.filter((v) => v.status !== 'sold' && v.status !== 'archived');
  const [selectedVehicleId, setSelectedVehicleId] = useState(
    defaultVehicleId || availableVehicles[0]?.id || 'GENERAL'
  );
  const defaultPort =
    GLOBAL_PORTS.find((p) => p.id === (initialPortId || 'southampton-uk')) || GLOBAL_PORTS[0];
  const [portId, setPortId] = useState(defaultPort.id);
  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>(
    initialShippingMethod || 'roro'
  );
  const [includeInsurance, setIncludeInsurance] = useState(initialIncludeInsurance ?? true);
  const [inquiryType, setInquiryType] = useState<'reservation' | 'inquiry'>('reservation');
  const [buyerName, setBuyerName] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [buyerCountry, setBuyerCountry] = useState(defaultPort.country);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [createdCode, setCreatedCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === selectedVehicleId) || null,
    [vehicles, selectedVehicleId]
  );

  const cif = useMemo(
    () =>
      calculateCif({
        fobUsd: selectedVehicle ? selectedVehicle.fobPriceUsd : 15000,
        volumeM3: selectedVehicle ? selectedVehicle.volumeM3 : 15,
        portId,
        shippingMethod,
        includeInsurance,
      }),
    [selectedVehicle, portId, shippingMethod, includeInsurance]
  );

  const isUkPort =
    cif.port.country.toLowerCase().includes('united kingdom') ||
    cif.port.id.endsWith('-uk');

  const ukLanded = useMemo(
    () =>
      calculateUkLandedEstimate({
        carPriceUsd: cif.fobUsd,
        shippingUsd: cif.freightUsd + cif.inspectionUsd + cif.insuranceUsd,
      }),
    [cif]
  );

  const handlePortChange = (nextPortId: string) => {
    setPortId(nextPortId);
    const port = GLOBAL_PORTS.find((p) => p.id === nextPortId);
    if (port) setBuyerCountry(port.country);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const errs: Record<string, string> = {};
    if (buyerName.trim().length < 2) {
      errs.buyerName = 'Enter your full name or dealership name.';
    }
    if (!isValidEmail(buyerEmail)) {
      errs.buyerEmail = 'Enter a valid email address.';
    }
    if (!isValidIntlPhone(buyerPhone)) {
      errs.buyerPhone = 'Include country code (e.g. +44 7700 900000).';
    }
    if (!buyerCountry.trim()) {
      errs.buyerCountry = 'Destination country is required.';
    }
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      const result = await submitBuyerInquiry({
        type: inquiryType,
        vehicleId: selectedVehicle ? selectedVehicle.id : 'GENERAL',
        isVehiclePersisted: selectedVehicle
          ? persistedVehicleIds.has(selectedVehicle.id)
          : false,
        vehicleStockCode: selectedVehicle ? selectedVehicle.stockCode : 'AUZ-SOURCE',
        vehicleTitle: selectedVehicle
          ? `${selectedVehicle.year} ${selectedVehicle.make} ${selectedVehicle.model} ${selectedVehicle.trim}`.trim()
          : 'Custom Export Vehicle Sourcing Request',
        buyerName,
        buyerEmail,
        buyerPhone,
        buyerCountry,
        destinationPortId: cif.port.id,
        destinationPortName: `${cif.port.name}, ${cif.port.country}`,
        shippingMethod,
        includeInsurance,
        fobPriceUsd: selectedVehicle ? cif.fobUsd : 0,
        freightUsd: cif.freightUsd,
        inspectionUsd: cif.inspectionUsd,
        insuranceUsd: cif.insuranceUsd,
        quotedCifUsd: selectedVehicle ? cif.totalCifUsd : cif.freightUsd + cif.inspectionUsd,
        currency,
        message,
      });
      setCreatedCode(result.trackingCode);
    } catch (err) {
      setError(
        err instanceof Error
          ? 'Unable to submit request right now. Please verify your inputs and try again.'
          : 'Submission failed.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const copyTrackingCode = () => {
    if (!createdCode) return;
    void navigator.clipboard.writeText(createdCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  useModalEscapeAndLock(true, onClose);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs p-4 flex items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-label="Request Export Quote or Reserve Vehicle"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="auzio-modal-in relative w-full max-w-xl max-h-[90vh] flex flex-col bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        <div className="shrink-0 px-6 py-4 bg-[#0B1B33] text-white flex items-center justify-between border-b-2 border-[#C8102E]">
          <div>
            <h2 className="text-base font-bold">
              {createdCode ? 'Export Request Logged' : 'Request Export Quote & Reservation'}
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Ro-Ro &amp; container shipping from Japan to UK and global ports
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quote modal"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {createdCode ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-6 sm:p-8 space-y-6">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-[#16A34A] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-lg font-bold text-[#111827]">
                  Your reference code is ready
                </h3>
                <p className="text-sm text-[#6B7280] mt-1">
                  Save this reference to track quotation issuance, inspection, and vessel booking.
                </p>
              </div>
            </div>

            <div className="bg-[#F7F8FA] border border-[#E5E7EB] rounded-lg p-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-[#6B7280]">Order Reference</div>
                <div className="text-lg font-bold text-[#111827] tabular-nums mt-0.5">
                  {createdCode}
                </div>
              </div>
              <button
                type="button"
                onClick={copyTrackingCode}
                className="auzio-btn-secondary"
              >
                {copied ? <Check className="w-4 h-4 text-[#16A34A]" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              {selectedVehicle && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenProforma({
                      vehicle: selectedVehicle,
                      portId,
                      shippingMethod,
                      includeInsurance,
                      consigneeName: buyerName,
                      consigneePhone: buyerPhone,
                      consigneeEmail: buyerEmail,
                      trackingCode: createdCode,
                    });
                  }}
                  className="auzio-btn-primary flex-1"
                >
                  <FileText className="w-4 h-4" />
                  Print Proforma Invoice
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onTrackOrder(createdCode);
                }}
                className="auzio-btn-secondary flex-1"
              >
                View Order Tracker
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto p-6 space-y-4" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#111827] mb-1">
                  Request Type
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#F7F8FA] border border-[#E5E7EB] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setInquiryType('reservation')}
                    className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      inquiryType === 'reservation'
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#6B7280]'
                    }`}
                  >
                    48h Reserve
                  </button>
                  <button
                    type="button"
                    onClick={() => setInquiryType('inquiry')}
                    className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      inquiryType === 'inquiry'
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#6B7280]'
                    }`}
                  >
                    CIF Inquiry
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#111827] mb-1">
                  Select Vehicle
                </label>
                <select
                  value={selectedVehicleId}
                  onChange={(e) => setSelectedVehicleId(e.target.value)}
                  className="auzio-input"
                >
                  {availableVehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.stockCode} — {v.year} {v.make} {v.model}
                    </option>
                  ))}
                  <option value="GENERAL">Custom Vehicle Sourcing Request</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#111827] mb-1">
                  Destination Port
                </label>
                <select
                  value={portId}
                  onChange={(e) => handlePortChange(e.target.value)}
                  className="auzio-input"
                >
                  {SHIPPING_REGIONS.map((region) => (
                    <optgroup key={region} label={region}>
                      {GLOBAL_PORTS.filter((p) => p.region === region).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.country})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#111827] mb-1">
                  Shipping Method
                </label>
                <select
                  value={shippingMethod}
                  onChange={(e) => setShippingMethod(e.target.value as ShippingMethod)}
                  className="auzio-input"
                >
                  <option value="roro">Ro-Ro Vessel</option>
                  <option value="container_20ft">20ft Container</option>
                  <option value="container_40ft">40ft Container</option>
                </select>
              </div>
            </div>

            {selectedVehicle && (
              <div className="bg-[#F7F8FA] border border-[#E5E7EB] rounded-lg px-4 py-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-[#111827]">
                    <input
                      type="checkbox"
                      checked={includeInsurance}
                      onChange={(e) => setIncludeInsurance(e.target.checked)}
                      className="rounded border-[#E5E7EB] accent-[#C8102E]"
                    />
                    Marine Insurance (1.5%)
                  </label>
                  <div className="text-right tabular-nums">
                    <span className="text-[#6B7280] mr-2">Est. CIF:</span>
                    <span className="text-sm font-bold text-[#111827]">
                      {formatMoney(cif.totalCifUsd, currency, settings.exchangeRates)}
                    </span>
                  </div>
                </div>
                {isUkPort && (
                  <div className="pt-1.5 border-t border-[#E5E7EB] flex items-center justify-between text-[#6B7280]">
                    <span>UK Landed Estimate (incl. 10% duty + 20% VAT)</span>
                    <span className="font-semibold text-[#111827] tabular-nums">
                      {formatMoney(ukLanded.totalLandedUsd, currency, settings.exchangeRates)}
                    </span>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#111827] mb-1">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  placeholder="Your full name or dealership"
                  className="auzio-input"
                />
                <FieldError message={fieldErrors.buyerName} />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#111827] mb-1">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  maxLength={120}
                  value={buyerEmail}
                  onChange={(e) => setBuyerEmail(e.target.value)}
                  placeholder="buyer@company.co.uk"
                  className="auzio-input"
                />
                <FieldError message={fieldErrors.buyerEmail} />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#111827] mb-1">
                  Phone / WhatsApp (with country code) *
                </label>
                <input
                  type="tel"
                  required
                  maxLength={40}
                  value={buyerPhone}
                  onChange={(e) => setBuyerPhone(e.target.value)}
                  placeholder="+44 7700 900000"
                  className="auzio-input"
                />
                <FieldError message={fieldErrors.buyerPhone} />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#111827] mb-1">
                  Destination Country *
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={buyerCountry}
                  onChange={(e) => setBuyerCountry(e.target.value)}
                  className="auzio-input"
                />
                <FieldError message={fieldErrors.buyerCountry} />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#111827] mb-1">
                Shipping Notes or Questions (Optional)
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Preferred sailing window, consignee name, or inspection questions..."
                className="auzio-input"
              />
            </div>

            {error && (
              <p className="text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <div className="pt-2 flex items-center justify-end gap-3">
              <button type="button" onClick={onClose} className="auzio-btn-secondary">
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="auzio-btn-primary">
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {inquiryType === 'reservation' ? 'Submit 48h Reservation' : 'Submit CIF Inquiry'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
