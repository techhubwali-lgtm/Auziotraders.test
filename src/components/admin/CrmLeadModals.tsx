import {
  ArrowRightCircle,
  CheckCircle2,
  FilePlus2,
  PackageCheck,
  Pencil,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { GLOBAL_PORTS, getPortById } from '../../data/ports';
import {
  createConnectedExportOrder,
  createManualClientProfile,
  createManualLeadInquiry,
  updateClientProfileFullDetails,
  updateInquiryFullDetails,
  updateInquiryFollowUp,
  updateKycSubmissionDetails,
} from '../../services/enterpriseService';
import { FieldError, SlideDrawer } from '../ui/DesignSystem';
import { getVehicleFixedPriceJpy } from '../../utils/formatters';
import type {
  CompanySettings,
  CurrencyCode,
  ExportOrder,
  FinanceRecord,
  Inquiry,
  KycSubmission,
  OrderMilestone,
  ShippingMethod,
  TradeOrderMilestone,
  UserProfile,
  UserRole,
  Vehicle,
} from '../../types/portal';

const STAFF_REP_ROLES = new Set([
  'owner',
  'admin',
  'sub_admin',
  'manager',
  'management',
  'sales_manager',
  'team_lead',
  'sales',
  'operations',
]);

const LEAD_STAGE_OPTIONS: Array<{ value: OrderMilestone; label: string }> = [
  { value: 'received', label: 'New Lead' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'proforma_issued', label: 'Proforma Sent' },
  { value: 'deposit_confirmed', label: 'Reservation / Deposit' },
  { value: 'inspection_passed', label: 'Inspection Passed' },
  { value: 'vessel_booked', label: 'Vessel Booked' },
  { value: 'shipped', label: 'Shipped / Converted' },
  { value: 'cancelled', label: 'Closed / Lost' },
];

// =============================================================================
// 1. Add Lead / Super Admin Edit Lead Drawer
// =============================================================================

interface AddOrEditLeadDrawerProps {
  open: boolean;
  onClose: () => void;
  editingInquiry: Inquiry | null;
  vehicles: Vehicle[];
  users: UserProfile[];
  currentUser: UserProfile | null;
  currentRole: UserRole;
  currency: CurrencyCode;
  jpyRate?: number;
  onToast?: (msg: string) => void;
}

export function AddOrEditLeadDrawer({
  open,
  onClose,
  editingInquiry,
  vehicles,
  users,
  currentUser,
  currentRole,
  jpyRate = 152,
  onToast,
}: AddOrEditLeadDrawerProps) {
  const safeJpyRate = jpyRate > 0 ? jpyRate : 152;
  const isEditMode = Boolean(editingInquiry);

  const repOptions = useMemo(() => {
    const list = users.filter((u) => !u.archived && STAFF_REP_ROLES.has(u.role));
    if (currentUser && !list.some((u) => u.uid === currentUser.uid)) {
      return [currentUser, ...list];
    }
    return list;
  }, [users, currentUser]);

  const [leadType, setLeadType] = useState<'inquiry' | 'reservation'>('inquiry');
  const [stage, setStage] = useState<OrderMilestone>('received');
  const [buyerName, setBuyerName] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [portId, setPortId] = useState('southampton-uk');
  const [buyerCountry, setBuyerCountry] = useState('United Kingdom');
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [vehicleTitle, setVehicleTitle] = useState('');
  const [vehicleStockCode, setVehicleStockCode] = useState('');
  const [quotedCifJpy, setQuotedCifJpy] = useState('');
  const [assignedRepUid, setAssignedRepUid] = useState(currentUser?.uid || '');
  const [nextFollowUpDate, setNextFollowUpDate] = useState('');
  const [message, setMessage] = useState('');
  const [adminNotes, setAdminNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingInquiry) {
      setLeadType(editingInquiry.type || 'inquiry');
      setStage(editingInquiry.status || 'received');
      setBuyerName(editingInquiry.buyerName || '');
      setBuyerEmail(editingInquiry.buyerEmail || '');
      setBuyerPhone(editingInquiry.buyerPhone || '');
      setPortId(editingInquiry.destinationPortId || 'southampton-uk');
      setBuyerCountry(editingInquiry.buyerCountry || '');
      setSelectedVehicleId(editingInquiry.vehicleId || '');
      setVehicleTitle(editingInquiry.vehicleTitle || '');
      setVehicleStockCode(editingInquiry.vehicleStockCode || '');
      setQuotedCifJpy(
        editingInquiry.quotedCifUsd
          ? String(Math.round(editingInquiry.quotedCifUsd * safeJpyRate))
          : ''
      );
      setAssignedRepUid(editingInquiry.assignedRepUid || '');
      setNextFollowUpDate(editingInquiry.nextFollowUpDate || '');
      setMessage(editingInquiry.message || '');
      setAdminNotes(editingInquiry.adminNotes || '');
    } else {
      setLeadType('inquiry');
      setStage('received');
      setBuyerName('');
      setBuyerEmail('');
      setBuyerPhone('');
      setPortId('southampton-uk');
      setBuyerCountry('United Kingdom');
      setSelectedVehicleId('');
      setVehicleTitle('');
      setVehicleStockCode('');
      setQuotedCifJpy('');
      setAssignedRepUid(currentUser?.uid || '');
      setNextFollowUpDate('');
      setMessage('');
      setAdminNotes('');
    }
    setErrors({});
  }, [open, editingInquiry, currentUser, safeJpyRate]);

  const handlePortChange = (nextId: string) => {
    setPortId(nextId);
    const p = GLOBAL_PORTS.find((x) => x.id === nextId);
    if (p) setBuyerCountry(p.country);
  };

  const handleVehicleSelect = (vehId: string) => {
    setSelectedVehicleId(vehId);
    const v = vehicles.find((x) => x.id === vehId);
    if (v) {
      setVehicleTitle(`${v.year} ${v.make} ${v.model}${v.trim ? ` ${v.trim}` : ''}`);
      setVehicleStockCode(v.stockCode || '');
      if (!quotedCifJpy || Number(quotedCifJpy) === 0) {
        setQuotedCifJpy(String(getVehicleFixedPriceJpy(v, safeJpyRate)));
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!buyerName.trim()) errs.buyerName = 'Buyer full name is required.';
    if (!vehicleTitle.trim()) errs.vehicleTitle = 'Vehicle title or model interest is required.';
    if (buyerEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail.trim())) {
      errs.buyerEmail = 'Enter a valid email address.';
    }
    if (!buyerEmail.trim() && !buyerPhone.trim()) {
      errs.buyerPhone = 'Provide at least an email or WhatsApp / phone number.';
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const port = getPortById(portId);
    const rep = repOptions.find((r) => r.uid === assignedRepUid) || null;
    const cifNum = Math.max(0, Math.round((Number(quotedCifJpy) || 0) / safeJpyRate));

    setSaving(true);
    try {
      if (isEditMode && editingInquiry) {
        await updateInquiryFullDetails({
          inquiry: editingInquiry,
          updates: {
            type: leadType,
            buyerName: buyerName.trim(),
            buyerEmail: buyerEmail.trim(),
            buyerPhone: buyerPhone.trim(),
            buyerCountry: buyerCountry.trim() || port.country,
            destinationPortId: port.id,
            destinationPortName: port.name,
            vehicleTitle: vehicleTitle.trim(),
            vehicleStockCode: vehicleStockCode.trim() || 'MANUAL',
            quotedCifUsd: cifNum,
            status: stage,
            message: message.trim(),
            adminNotes: adminNotes.trim(),
            nextFollowUpDate: nextFollowUpDate.trim(),
            assignedRepUid: rep?.uid || '',
            assignedRepName: rep?.displayName || '',
            assignedRepEmail: rep?.email || '',
          },
          actorRole: currentRole,
          actorName: currentUser?.displayName || currentUser?.email || 'Super Admin',
        });
        onToast?.(`Updated inquiry ${editingInquiry.trackingCode} (${buyerName.trim()}).`);
      } else {
        const res = await createManualLeadInquiry({
          input: {
            type: leadType,
            buyerName: buyerName.trim(),
            buyerEmail: buyerEmail.trim(),
            buyerPhone: buyerPhone.trim(),
            buyerCountry: buyerCountry.trim() || port.country,
            destinationPortId: port.id,
            destinationPortName: port.name,
            vehicleId: selectedVehicleId,
            vehicleStockCode: vehicleStockCode.trim() || 'MANUAL',
            vehicleTitle: vehicleTitle.trim(),
            quotedCifUsd: cifNum,
            currency: 'JPY',
            status: stage,
            message: message.trim(),
            adminNotes: adminNotes.trim(),
            nextFollowUpDate: nextFollowUpDate.trim(),
            assignedRepUid: rep?.uid || currentUser?.uid || '',
            assignedRepName: rep?.displayName || currentUser?.displayName || '',
            assignedRepEmail: rep?.email || currentUser?.email || '',
          },
          actorRole: currentRole,
          actorName: currentUser?.displayName || currentUser?.email || 'Staff',
          actorUid: currentUser?.uid || '',
        });
        onToast?.(`Created lead ${res.trackingCode} for ${buyerName.trim()}.`);
      }
      onClose();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to save lead inquiry.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SlideDrawer
      open={open}
      onClose={onClose}
      title={isEditMode ? `Edit Inquiry — ${editingInquiry?.trackingCode}` : 'Add New Lead / Inquiry'}
      subtitle={
        isEditMode
          ? 'Super Admin edit mode: update buyer details, vehicle, quoted CIF, or stage.'
          : 'Log a direct phone, WhatsApp, or walk-in buyer inquiry directly into the CRM pipeline.'
      }
      widthClass="max-w-xl"
      footer={
        <>
          <button type="button" onClick={onClose} className="auzio-btn-secondary">
            Cancel
          </button>
          <button
            type="submit"
            form="crm-add-edit-lead-form"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            {isEditMode ? <Pencil className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
            {saving ? 'Saving...' : isEditMode ? 'Save Inquiry Changes' : 'Create Lead'}
          </button>
        </>
      }
    >
      <form id="crm-add-edit-lead-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Lead Type</label>
            <select
              value={leadType}
              onChange={(e) => setLeadType(e.target.value as 'inquiry' | 'reservation')}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
            >
              <option value="inquiry">Quote Inquiry</option>
              <option value="reservation">48h Vehicle Reservation</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Pipeline Stage</label>
            <select
              value={stage}
              onChange={(e) => setStage(e.target.value as OrderMilestone)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
            >
              {LEAD_STAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Buyer Full Name *
            </label>
            <input
              type="text"
              value={buyerName}
              onChange={(e) => setBuyerName(e.target.value)}
              placeholder="e.g. Tariq Mahmood"
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
            />
            <FieldError message={errors.buyerName} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              WhatsApp / Phone Number
            </label>
            <input
              type="text"
              value={buyerPhone}
              onChange={(e) => setBuyerPhone(e.target.value)}
              placeholder="+44 7700 900123"
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] tabular-nums focus:outline-none focus:border-[#0F172A]"
            />
            <FieldError message={errors.buyerPhone} />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Buyer Email</label>
            <input
              type="email"
              value={buyerEmail}
              onChange={(e) => setBuyerEmail(e.target.value)}
              placeholder="buyer@company.co.uk"
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
            />
            <FieldError message={errors.buyerEmail} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Assigned Sales Rep
            </label>
            <select
              value={assignedRepUid}
              onChange={(e) => setAssignedRepUid(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
            >
              <option value="">Unassigned</option>
              {repOptions.map((rep) => (
                <option key={rep.uid} value={rep.uid}>
                  {rep.displayName} ({rep.email})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Destination Port
            </label>
            <select
              value={portId}
              onChange={(e) => handlePortChange(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
            >
              {GLOBAL_PORTS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.country} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Destination Country
            </label>
            <input
              type="text"
              value={buyerCountry}
              onChange={(e) => setBuyerCountry(e.target.value)}
              placeholder="United Kingdom"
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
            />
          </div>
        </div>

        <div className="p-3.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl space-y-3">
          {vehicles.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                Quick-Pick From Inventory (Optional)
              </label>
              <select
                value={selectedVehicleId}
                onChange={(e) => handleVehicleSelect(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
              >
                <option value="">Custom / Manual Vehicle Entry</option>
                {vehicles
                  .filter((v) => !v.archived)
                  .slice(0, 100)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.stockCode} — {v.year} {v.make} {v.model} (¥{getVehicleFixedPriceJpy(v, safeJpyRate).toLocaleString()} FOB)
                    </option>
                  ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                Vehicle Title / Model *
              </label>
              <input
                type="text"
                value={vehicleTitle}
                onChange={(e) => setVehicleTitle(e.target.value)}
                placeholder="e.g. 2021 Toyota Alphard Executive Lounge"
                className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
              />
              <FieldError message={errors.vehicleTitle} />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Stock Code</label>
              <input
                type="text"
                value={vehicleStockCode}
                onChange={(e) => setVehicleStockCode(e.target.value.toUpperCase())}
                placeholder="AUZ-JP-001"
                className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] tabular-nums focus:outline-none focus:border-[#0F172A]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                Quoted CIF Price (JPY ¥)
              </label>
              <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden focus-within:border-[#0F172A]">
                <span className="inline-flex items-center px-2.5 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[12px] font-bold text-[#0B1426] shrink-0">
                  ¥ JPY
                </span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={quotedCifJpy}
                  onChange={(e) => setQuotedCifJpy(e.target.value)}
                  placeholder="e.g. 2750000"
                  className="w-full px-3 py-2 text-sm bg-white text-[#0F172A] tabular-nums font-semibold focus:outline-none"
                />
              </div>
              {Number(quotedCifJpy) > 0 && (
                <p className="mt-1 text-[11px] font-medium text-[#64748B] tabular-nums">
                  ¥{Math.round(Number(quotedCifJpy)).toLocaleString()}
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                Next Follow-up Date
              </label>
              <input
                type="date"
                value={nextFollowUpDate}
                onChange={(e) => setNextFollowUpDate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] tabular-nums focus:outline-none focus:border-[#0F172A]"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#334155] mb-1">
            Buyer Request / Inquiry Message
          </label>
          <textarea
            rows={2}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Buyer requirements, preferred color, trim, or target budget..."
            className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#334155] mb-1">
            Internal Sales Follow-up Notes
          </label>
          <textarea
            rows={2}
            value={adminNotes}
            onChange={(e) => setAdminNotes(e.target.value)}
            placeholder="Internal notes, WhatsApp call summary, or deposit commitment..."
            className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
          />
        </div>
      </form>
    </SlideDrawer>
  );
}

// =============================================================================
// 2. Super Admin Edit Client / Dealer Drawer
// =============================================================================

interface EditClientDrawerProps {
  open: boolean;
  onClose: () => void;
  client: UserProfile | null;
  users: UserProfile[];
  currentUser: UserProfile | null;
  currentRole: UserRole;
  jpyRate: number;
  onToast?: (msg: string) => void;
}

export function EditClientDrawer({
  open,
  onClose,
  client,
  users,
  currentUser,
  currentRole,
  jpyRate,
  onToast,
}: EditClientDrawerProps) {
  const repOptions = useMemo(() => {
    const list = users.filter((u) => !u.archived && STAFF_REP_ROLES.has(u.role));
    if (currentUser && !list.some((u) => u.uid === currentUser.uid)) {
      return [currentUser, ...list];
    }
    return list;
  }, [users, currentUser]);

  const [displayName, setDisplayName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [role, setRole] = useState<'customer' | 'dealer'>('dealer');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [portId, setPortId] = useState('southampton-uk');
  const [country, setCountry] = useState('');
  const [assignedRepUid, setAssignedRepUid] = useState('');
  const [verified, setVerified] = useState(true);
  const [openingBalanceJpy, setOpeningBalanceJpy] = useState('0');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !client) return;
    setDisplayName(client.displayName || '');
    setCompanyName(client.companyName || '');
    setRole(client.role === 'dealer' ? 'dealer' : 'customer');
    setEmail(client.email || '');
    setPhone(client.phone || '');
    setPortId(client.defaultPortId || 'southampton-uk');
    setCountry(client.country || '');
    setAssignedRepUid(client.assignedRepUid || '');
    setVerified(Boolean(client.verified));
    setOpeningBalanceJpy(String(Number(client.openingBalanceJpy) || 0));
  }, [open, client]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client) return;
    const rep = repOptions.find((r) => r.uid === assignedRepUid) || null;
    setSaving(true);
    try {
      await updateClientProfileFullDetails({
        client,
        updates: {
          displayName: displayName.trim() || companyName.trim(),
          companyName: companyName.trim() || displayName.trim(),
          role,
          email: email.trim(),
          phone: phone.trim(),
          country: country.trim(),
          defaultPortId: portId,
          assignedRepUid: rep?.uid || '',
          assignedRepName: rep?.displayName || '',
          assignedRepEmail: rep?.email || '',
          verified,
          openingBalanceJpy: Math.max(0, Number(openingBalanceJpy) || 0),
          jpyRate,
        },
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Super Admin',
      });
      onToast?.(`Updated client profile "${companyName.trim() || displayName.trim()}".`);
      onClose();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to update client.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SlideDrawer
      open={open}
      onClose={onClose}
      title={`Edit Client — ${client?.companyName || client?.displayName || ''}`}
      subtitle="Super Admin edit mode: update contact info, account type, verification status, or JPY credit."
      widthClass="max-w-lg"
      footer={
        <>
          <button type="button" onClick={onClose} className="auzio-btn-secondary">
            Cancel
          </button>
          <button
            type="submit"
            form="crm-edit-client-form"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Client Changes'}
          </button>
        </>
      }
    >
      <form id="crm-edit-client-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Full Name *</label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Company Name</label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Account Type</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'customer' | 'dealer')}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            >
              <option value="dealer">Dealer Partner</option>
              <option value="customer">Individual Buyer</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Account Status</label>
            <select
              value={verified ? 'verified' : 'pending'}
              onChange={(e) => setVerified(e.target.value === 'verified')}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            >
              <option value="verified">Verified / Approved</option>
              <option value="pending">Pending KYC</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              WhatsApp / Phone
            </label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] tabular-nums"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Preferred Destination Port
            </label>
            <select
              value={portId}
              onChange={(e) => {
                setPortId(e.target.value);
                const p = GLOBAL_PORTS.find((x) => x.id === e.target.value);
                if (p) setCountry(p.country);
              }}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            >
              {GLOBAL_PORTS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.country} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Country</label>
            <input
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Assigned Sales Rep
            </label>
            <select
              value={assignedRepUid}
              onChange={(e) => setAssignedRepUid(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            >
              <option value="">Unassigned</option>
              {repOptions.map((rep) => (
                <option key={rep.uid} value={rep.uid}>
                  {rep.displayName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Opening Balance / Advance Credit (JPY ¥)
            </label>
            <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden">
              <span className="inline-flex items-center px-2.5 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[12px] font-bold text-[#0B1426] shrink-0">
                ¥ JPY
              </span>
              <input
                type="number"
                min={0}
                step="any"
                value={openingBalanceJpy}
                onChange={(e) => setOpeningBalanceJpy(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white text-[#0F172A] tabular-nums font-semibold focus:outline-none"
              />
            </div>
          </div>
        </div>
      </form>
    </SlideDrawer>
  );
}

// =============================================================================
// 3. Super Admin Edit KYC Submission Drawer
// =============================================================================

interface EditKycDrawerProps {
  open: boolean;
  onClose: () => void;
  kyc: KycSubmission | null;
  currentUser: UserProfile | null;
  currentRole: UserRole;
  onToast?: (msg: string) => void;
}

export function EditKycDrawer({
  open,
  onClose,
  kyc,
  currentUser,
  currentRole,
  onToast,
}: EditKycDrawerProps) {
  const [customerName, setCustomerName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [docCategory, setDocCategory] = useState('ID / Business KYC');
  const [status, setStatus] = useState<'pending' | 'under_review' | 'approved' | 'rejected'>(
    'pending'
  );
  const [reviewNote, setReviewNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !kyc) return;
    setCustomerName(kyc.customerName || '');
    setCompanyName(kyc.companyName || '');
    setDocCategory(kyc.docCategory || 'ID / Business KYC');
    setStatus(kyc.status || 'pending');
    setReviewNote(kyc.reviewNote || kyc.reviewerNote || '');
  }, [open, kyc]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kyc) return;
    setSaving(true);
    try {
      await updateKycSubmissionDetails({
        kyc,
        updates: {
          customerName: customerName.trim(),
          companyName: companyName.trim(),
          docCategory: docCategory.trim(),
          status,
          reviewNote: reviewNote.trim(),
        },
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Super Admin',
      });
      onToast?.(`Updated KYC record for ${customerName.trim()}.`);
      onClose();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to update KYC submission.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SlideDrawer
      open={open}
      onClose={onClose}
      title={`Edit KYC Record — ${kyc?.customerName || ''}`}
      subtitle="Super Admin edit mode: adjust verification status, document category, and compliance notes."
      widthClass="max-w-lg"
      footer={
        <>
          <button type="button" onClick={onClose} className="auzio-btn-secondary">
            Cancel
          </button>
          <button
            type="submit"
            form="crm-edit-kyc-form"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            <ShieldCheck className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save KYC Changes'}
          </button>
        </>
      }
    >
      <form id="crm-edit-kyc-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Customer Name *
            </label>
            <input
              type="text"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Company Name</label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Document Category
            </label>
            <input
              type="text"
              value={docCategory}
              onChange={(e) => setDocCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Verification Status
            </label>
            <select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as 'pending' | 'under_review' | 'approved' | 'rejected')
              }
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            >
              <option value="pending">Pending</option>
              <option value="under_review">Under Review</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-[#334155] mb-1">
            Compliance / Reviewer Note
          </label>
          <textarea
            rows={3}
            value={reviewNote}
            onChange={(e) => setReviewNote(e.target.value)}
            placeholder="Verification notes or re-upload instructions..."
            className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
          />
        </div>
      </form>
    </SlideDrawer>
  );
}

// =============================================================================
// 4. Convert Lead to Quotation or Export Order Drawer
// =============================================================================

interface ConvertLeadDrawerProps {
  open: boolean;
  onClose: () => void;
  inquiry: Inquiry | null;
  users: UserProfile[];
  orders: ExportOrder[];
  financeRecords: FinanceRecord[];
  companySettings?: CompanySettings;
  currentUser: UserProfile | null;
  currentRole: UserRole;
  currency: CurrencyCode;
  fxRates: Record<string, number>;
  onCreateQuotation: (input: {
    sourcingRequestId: string;
    vehicleId: string;
    vehicleTitle: string;
    stockCode: string;
    customerId: string;
    customerName: string;
    customerCompany: string;
    destinationPortId: string;
    destinationPortName: string;
    currency: CurrencyCode;
    fobVehicleUsd: number;
    auctionFeeUsd: number;
    exportDocsUsd: number;
    jevicInspectionUsd: number;
    seaFreightUsd: number;
    marineInsuranceUsd: number;
    authorizedMaxBidUsd: number;
    notes: string;
  }) => Promise<void>;
  onToast?: (msg: string) => void;
}

export function ConvertLeadDrawer({
  open,
  onClose,
  inquiry,
  users,
  orders,
  financeRecords,
  companySettings,
  currentUser,
  currentRole,
  currency,
  fxRates,
  onCreateQuotation,
  onToast,
}: ConvertLeadDrawerProps) {
  const [targetType, setTargetType] = useState<'order' | 'quote'>('order');
  const [portId, setPortId] = useState('southampton-uk');
  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>('roro');
  const [vehicleTitle, setVehicleTitle] = useState('');
  const [stockCode, setStockCode] = useState('');
  const [chassisCode, setChassisCode] = useState('');
  const [fobJpy, setFobJpy] = useState(2280000);
  const [freightJpy, setFreightJpy] = useState(220000);
  const [inspectionJpy, setInspectionJpy] = useState(43000);
  const [insuranceJpy, setInsuranceJpy] = useState(38000);
  const [paidJpy, setPaidJpy] = useState(0);
  const [initialMilestone, setInitialMilestone] = useState<TradeOrderMilestone>('payment_pending');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const jpyRate = fxRates.JPY && fxRates.JPY > 0 ? fxRates.JPY : 152;

  useEffect(() => {
    if (!open || !inquiry) return;
    setTargetType('order');
    setPortId(inquiry.destinationPortId || 'southampton-uk');
    setShippingMethod(inquiry.shippingMethod || 'roro');
    setVehicleTitle(inquiry.vehicleTitle || '');
    setStockCode(inquiry.vehicleStockCode || 'AUZ-LEAD');
    setChassisCode('');
    const total = Math.max(0, Number(inquiry.quotedCifUsd) || 0);
    const estFob = inquiry.fobPriceUsd > 0 ? inquiry.fobPriceUsd : Math.round(total * 0.85);
    const estFreight = inquiry.freightUsd > 0 ? inquiry.freightUsd : Math.max(0, Math.round(total - estFob - 535));
    setFobJpy(Math.round(estFob * jpyRate));
    setFreightJpy(Math.round(estFreight * jpyRate));
    setInspectionJpy(Math.round((inquiry.inspectionUsd > 0 ? inquiry.inspectionUsd : 285) * jpyRate));
    setInsuranceJpy(Math.round((inquiry.insuranceUsd > 0 ? inquiry.insuranceUsd : 250) * jpyRate));
    setPaidJpy(0);
    setInitialMilestone(inquiry.type === 'reservation' ? 'payment_pending' : 'vehicle_purchased');
    setNotes(
      `Converted from CRM inquiry ${inquiry.trackingCode} (${inquiry.buyerName}, ${inquiry.destinationPortName}).`
    );
  }, [open, inquiry, jpyRate]);

  const totalCifJpy = Math.max(
    0,
    Math.round(
      (Number(fobJpy) || 0) +
        (Number(freightJpy) || 0) +
        (Number(inspectionJpy) || 0) +
        (Number(insuranceJpy) || 0)
    )
  );

  const matchedCustomer = useMemo(() => {
    if (!inquiry) return null;
    const emailLower = (inquiry.buyerEmail || '').trim().toLowerCase();
    const nameLower = (inquiry.buyerName || '').trim().toLowerCase();
    return (
      users.find(
        (u) =>
          !u.archived &&
          (u.role === 'customer' || u.role === 'dealer') &&
          ((emailLower && u.email.toLowerCase() === emailLower) ||
            (nameLower && u.displayName.toLowerCase() === nameLower))
      ) || null
    );
  }, [users, inquiry]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inquiry) return;

    const port = getPortById(portId);
    setSaving(true);
    try {
      let customer = matchedCustomer;
      if (!customer) {
        customer = await createManualClientProfile({
          input: {
            fullName: inquiry.buyerName || 'Buyer',
            companyName: inquiry.buyerName || 'Buyer',
            accountType: 'customer',
            email:
              inquiry.buyerEmail ||
              `${(inquiry.buyerName || 'buyer').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16) || 'buyer'}@manual.auziotraders.com`,
            phone: inquiry.buyerPhone || '',
            country: inquiry.buyerCountry || port.country,
            defaultPortId: port.id,
            assignedRepUid: inquiry.assignedRepUid || currentUser?.uid || '',
            assignedRepName: inquiry.assignedRepName || currentUser?.displayName || 'Sales Desk',
            assignedRepEmail: inquiry.assignedRepEmail || currentUser?.email || '',
            verified: true,
            openingBalanceJpy: 0,
            jpyRate,
          },
          actorRole: currentRole,
          actorName: currentUser?.displayName || currentUser?.email || 'Staff',
        });
      }

      const fobUsdVal = Math.round((Number(fobJpy) || 0) / jpyRate);
      const freightUsdVal = Math.round((Number(freightJpy) || 0) / jpyRate);
      const inspectionUsdVal = Math.round((Number(inspectionJpy) || 0) / jpyRate);
      const insuranceUsdVal = Math.round((Number(insuranceJpy) || 0) / jpyRate);
      const paidUsdVal = Math.max(0, Math.round((Number(paidJpy) || 0) / jpyRate));

      if (targetType === 'quote') {
        await onCreateQuotation({
          sourcingRequestId: '',
          vehicleId: inquiry.vehicleId || '',
          vehicleTitle: vehicleTitle.trim(),
          stockCode: stockCode.trim() || 'AUZ-LEAD',
          customerId: customer.uid,
          customerName: customer.displayName,
          customerCompany: customer.companyName || customer.displayName,
          destinationPortId: port.id,
          destinationPortName: `${port.name}, ${port.country}`,
          currency: 'JPY',
          fobVehicleUsd: fobUsdVal,
          auctionFeeUsd: 550,
          exportDocsUsd: 250,
          jevicInspectionUsd: inspectionUsdVal,
          seaFreightUsd: freightUsdVal,
          marineInsuranceUsd: insuranceUsdVal,
          authorizedMaxBidUsd: Math.round(fobUsdVal * 1.05),
          notes,
        });
        await updateInquiryFollowUp({
          inquiry,
          status: 'proforma_issued',
          adminNotes: `Converted to itemized CIF Quotation (¥${totalCifJpy.toLocaleString()} JPY). ${notes}`,
          nextFollowUpDate: inquiry.nextFollowUpDate || '',
          actorRole: currentRole,
          actorName: currentUser?.displayName || 'Sales',
          actorUid: currentUser?.uid || '',
        });
        onToast?.(`Quotation issued for ${inquiry.buyerName} and lead marked Proforma Sent.`);
      } else {
        const res = await createConnectedExportOrder({
          existingOrders: orders,
          existingFinance: financeRecords,
          invoicePrefix: companySettings?.invoicePrefix || 'INV',
          customerId: customer.uid,
          customerName: customer.displayName,
          customerCompany: customer.companyName || customer.displayName,
          vehicleId: inquiry.vehicleId || '',
          vehicleStockCode: stockCode.trim() || 'AUZ-LEAD',
          chassisCode: chassisCode.trim(),
          vehicleTitle: vehicleTitle.trim(),
          listingType: 'auzio_stock',
          destinationCountry: inquiry.buyerCountry || port.country,
          destinationPortId: port.id,
          destinationPortName: `${port.name}, ${port.country}`,
          shippingMethod,
          fobUsd: fobUsdVal,
          freightUsd: freightUsdVal,
          inspectionUsd: inspectionUsdVal,
          insuranceUsd: insuranceUsdVal,
          paidUsd: paidUsdVal,
          cnfPriceNative: Math.max(0, Math.round(totalCifJpy)),
          paidNativeAmount: Math.max(0, Math.round(Number(paidJpy) || 0)),
          currency: 'JPY',
          lockedExchangeRate: jpyRate,
          assignedRepUid: inquiry.assignedRepUid || currentUser?.uid || '',
          assignedRepName: inquiry.assignedRepName || currentUser?.displayName || 'Sales Desk',
          actorRole: currentRole,
          actorName: currentUser?.displayName || currentUser?.email || 'Staff',
          initialMilestone,
        });
        await updateInquiryFollowUp({
          inquiry,
          status: 'deposit_confirmed',
          adminNotes: `Converted to Export Order ${res.orderNumber} (¥${totalCifJpy.toLocaleString()} JPY).`,
          nextFollowUpDate: inquiry.nextFollowUpDate || '',
          actorRole: currentRole,
          actorName: currentUser?.displayName || 'Sales',
          actorUid: currentUser?.uid || '',
        });
        onToast?.(
          `Converted ${inquiry.trackingCode} into Export Order ${res.orderNumber} — visible in Operations > Orders.`
        );
      }
      onClose();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to convert lead.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SlideDrawer
      open={open}
      onClose={onClose}
      title="Convert Lead to Quote / Export Order"
      subtitle={
        inquiry
          ? `${inquiry.trackingCode} · ${inquiry.buyerName} (${inquiry.destinationPortName})`
          : ''
      }
      widthClass="max-w-xl"
      footer={
        <>
          <button type="button" onClick={onClose} className="auzio-btn-secondary">
            Cancel
          </button>
          <button
            type="submit"
            form="crm-convert-lead-form"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            <ArrowRightCircle className="w-4 h-4" />
            {saving
              ? 'Converting...'
              : targetType === 'order'
                ? 'Create Export Order'
                : 'Issue CIF Quotation'}
          </button>
        </>
      }
    >
      <form id="crm-convert-lead-form" onSubmit={handleSubmit} className="space-y-4">
        {/* Toggle: Export Order vs Quotation */}
        <div className="grid grid-cols-2 gap-2 p-1 bg-[#F1F5F9] rounded-xl border border-[#E2E8F0]">
          <button
            type="button"
            onClick={() => setTargetType('order')}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              targetType === 'order'
                ? 'bg-white text-[#0F172A] shadow-sm border border-[#E2E8F0]'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <PackageCheck className="w-4 h-4 text-[#DC2626]" />
            Create Export Order
          </button>
          <button
            type="button"
            onClick={() => setTargetType('quote')}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              targetType === 'quote'
                ? 'bg-white text-[#0F172A] shadow-sm border border-[#E2E8F0]'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <FilePlus2 className="w-4 h-4 text-[#0F172A]" />
            Issue CIF Quotation
          </button>
        </div>

        {/* Client Match Notice */}
        <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#475569]">
          {matchedCustomer ? (
            <span>
              Matched existing client account:{' '}
              <strong className="text-[#0F172A]">
                {matchedCustomer.companyName || matchedCustomer.displayName}
              </strong>{' '}
              ({matchedCustomer.email}).
            </span>
          ) : (
            <span>
              No existing client profile found for{' '}
              <strong className="text-[#0F172A]">{inquiry?.buyerName}</strong> — a verified client
              profile will be created automatically upon conversion.
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Vehicle Title *
            </label>
            <input
              type="text"
              required
              value={vehicleTitle}
              onChange={(e) => setVehicleTitle(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Stock Code *
            </label>
            <input
              type="text"
              required
              value={stockCode}
              onChange={(e) => setStockCode(e.target.value.toUpperCase())}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] tabular-nums"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Destination Port
            </label>
            <select
              value={portId}
              onChange={(e) => setPortId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
            >
              {GLOBAL_PORTS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.country} — {p.name}
                </option>
              ))}
            </select>
          </div>
          {targetType === 'order' ? (
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                Shipping Type
              </label>
              <select
                value={shippingMethod}
                onChange={(e) => setShippingMethod(e.target.value as ShippingMethod)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
              >
                <option value="roro">Ro-Ro Vessel</option>
                <option value="container_20ft">20ft Container</option>
                <option value="container_40ft">40ft Container</option>
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                Chassis / VIN (Optional)
              </label>
              <input
                type="text"
                value={chassisCode}
                onChange={(e) => setChassisCode(e.target.value.toUpperCase())}
                placeholder="e.g. GDJ150-0012345"
                className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] tabular-nums"
              />
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">FOB (JPY ¥)</label>
            <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden">
              <span className="inline-flex items-center px-2 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[11px] font-bold text-[#0B1426]">
                ¥
              </span>
              <input
                type="number"
                min={0}
                step="any"
                value={fobJpy}
                onChange={(e) => setFobJpy(Number(e.target.value))}
                className="w-full px-2 py-2 text-sm bg-white text-[#0F172A] tabular-nums focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Freight (JPY ¥)</label>
            <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden">
              <span className="inline-flex items-center px-2 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[11px] font-bold text-[#0B1426]">
                ¥
              </span>
              <input
                type="number"
                min={0}
                step="any"
                value={freightJpy}
                onChange={(e) => setFreightJpy(Number(e.target.value))}
                className="w-full px-2 py-2 text-sm bg-white text-[#0F172A] tabular-nums focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Inspection (JPY ¥)</label>
            <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden">
              <span className="inline-flex items-center px-2 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[11px] font-bold text-[#0B1426]">
                ¥
              </span>
              <input
                type="number"
                min={0}
                step="any"
                value={inspectionJpy}
                onChange={(e) => setInspectionJpy(Number(e.target.value))}
                className="w-full px-2 py-2 text-sm bg-white text-[#0F172A] tabular-nums focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">Insurance (JPY ¥)</label>
            <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden">
              <span className="inline-flex items-center px-2 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[11px] font-bold text-[#0B1426]">
                ¥
              </span>
              <input
                type="number"
                min={0}
                step="any"
                value={insuranceJpy}
                onChange={(e) => setInsuranceJpy(Number(e.target.value))}
                className="w-full px-2 py-2 text-sm bg-white text-[#0F172A] tabular-nums focus:outline-none"
              />
            </div>
          </div>
        </div>

        {targetType === 'order' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                Chassis / VIN
              </label>
              <input
                type="text"
                value={chassisCode}
                onChange={(e) => setChassisCode(e.target.value.toUpperCase())}
                placeholder="Optional"
                className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                Deposit Paid (JPY ¥)
              </label>
              <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden">
                <span className="inline-flex items-center px-2.5 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[12px] font-bold text-[#0B1426] shrink-0">
                  ¥ JPY
                </span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={paidJpy}
                  onChange={(e) => setPaidJpy(Number(e.target.value))}
                  className="w-full px-2.5 py-2 text-sm bg-white text-[#0F172A] tabular-nums font-semibold focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                Initial Order Stage
              </label>
              <select
                value={initialMilestone}
                onChange={(e) => setInitialMilestone(e.target.value as TradeOrderMilestone)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
              >
                <option value="payment_pending">Deposit Pending</option>
                <option value="payment_received">Payment Received</option>
                <option value="vehicle_purchased">Vehicle Purchased</option>
                <option value="vehicle_in_yard">In Yard / Pre-Export</option>
              </select>
            </div>
          </div>
        )}

        <div className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold text-[#991B1B]">Total CIF Amount (JPY ¥)</div>
            <div className="text-[11px] text-[#7F1D1D]">
              FOB + Sea Freight + Inspection + Marine Insurance
            </div>
          </div>
          <div className="text-xl font-extrabold text-[#0F172A] tabular-nums">
            ¥{totalCifJpy.toLocaleString()}
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#334155] mb-1">
            Conversion Notes
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
          />
        </div>
      </form>
    </SlideDrawer>
  );
}
