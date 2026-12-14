import { CheckCircle2, Plus, Trash2, UserPlus, Users, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { GLOBAL_PORTS } from '../../data/ports';
import {
  bulkCreateManualClients,
  createManualClientProfile,
  type ManualClientInput,
} from '../../services/enterpriseService';
import { FieldError, SlideDrawer, useModalEscapeAndLock } from '../ui/DesignSystem';
import type { UserProfile, UserRole } from '../../types/portal';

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

interface AddClientDrawerProps {
  open: boolean;
  onClose: () => void;
  users: UserProfile[];
  currentUser: UserProfile | null;
  currentRole: UserRole;
  jpyRate: number;
  onCreated?: (client: UserProfile) => void;
  onToast?: (msg: string) => void;
}

export function AddClientDrawer({
  open,
  onClose,
  users,
  currentUser,
  currentRole,
  jpyRate,
  onCreated,
  onToast,
}: AddClientDrawerProps) {
  const repOptions = useMemo(() => {
    const list = users.filter((u) => !u.archived && STAFF_REP_ROLES.has(u.role));
    if (currentUser && !list.some((u) => u.uid === currentUser.uid)) {
      return [currentUser, ...list];
    }
    return list;
  }, [users, currentUser]);

  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [accountType, setAccountType] = useState<'customer' | 'dealer'>('dealer');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [portId, setPortId] = useState('southampton-uk');
  const [country, setCountry] = useState('United Kingdom');
  const [assignedRepUid, setAssignedRepUid] = useState(currentUser?.uid || '');
  const [verified, setVerified] = useState(true);
  const [openingBalanceJpy, setOpeningBalanceJpy] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setFullName('');
    setCompanyName('');
    setAccountType('dealer');
    setEmail('');
    setPhone('');
    setPortId('southampton-uk');
    setCountry('United Kingdom');
    setAssignedRepUid(currentUser?.uid || '');
    setVerified(true);
    setOpeningBalanceJpy('');
    setErrors({});
  };

  const handlePortChange = (nextPortId: string) => {
    setPortId(nextPortId);
    const p = GLOBAL_PORTS.find((x) => x.id === nextPortId);
    if (p) setCountry(p.country);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!fullName.trim() && !companyName.trim()) {
      errs.fullName = 'Enter full name or company name.';
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = 'Enter a valid email address (e.g. buyer@company.com).';
    }
    if (!phone.trim() && !email.trim()) {
      errs.phone = 'Enter at least a WhatsApp/phone number or email.';
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const rep =
      repOptions.find((r) => r.uid === assignedRepUid) || currentUser || repOptions[0] || null;
    const jpyVal = Math.max(0, Number(openingBalanceJpy) || 0);
    const resolvedFullName = fullName.trim() || companyName.trim();
    const resolvedCompany = companyName.trim() || fullName.trim();
    const fallbackEmail =
      email.trim().toLowerCase() ||
      `${resolvedCompany.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 18) || 'client'}@manual.auziotraders.com`;

    setSaving(true);
    try {
      const created = await createManualClientProfile({
        input: {
          fullName: resolvedFullName,
          companyName: resolvedCompany,
          accountType,
          email: fallbackEmail,
          phone: phone.trim(),
          country: country.trim() || 'United Kingdom',
          defaultPortId: portId,
          assignedRepUid: rep?.uid || currentUser?.uid || '',
          assignedRepName: rep?.displayName || currentUser?.displayName || 'Sales Desk',
          assignedRepEmail: rep?.email || currentUser?.email || '',
          verified,
          openingBalanceJpy: jpyVal,
          jpyRate,
        },
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Staff',
      });
      onToast?.(
        `Added ${accountType === 'dealer' ? 'Dealer Partner' : 'Client'} "${created.companyName}" (${verified ? 'Verified' : 'Pending KYC'}) — ready for Orders & Containers.`
      );
      onCreated?.(created);
      resetForm();
      onClose();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to create client.');
    } finally {
      setSaving(false);
    }
  };

  const creditJpyNum = Math.max(0, Number(openingBalanceJpy) || 0);
  const creditUsdEst = jpyRate > 0 ? Math.round(creditJpyNum / jpyRate) : 0;

  return (
    <SlideDrawer
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      widthClass="max-w-xl"
      title="Add Client / Dealer Account"
      subtitle="Manually onboard an existing buyer or dealer partner into Firestore. Immediately selectable in Orders & Logistics."
      footer={
        <>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="auzio-btn-secondary"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="add-client-drawer-form"
            disabled={saving}
            className="auzio-btn-primary"
          >
            <UserPlus className="h-4 w-4" />
            {saving ? 'Saving Client...' : 'Save Client Profile'}
          </button>
        </>
      }
    >
      <form id="add-client-drawer-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">
              Full Name *
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Tariq Mahmood"
              className="auzio-input"
            />
            <FieldError error={errors.fullName} />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">
              Company / Dealership Name
            </label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Apex Motors UK Ltd"
              className="auzio-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">
              Account Type
            </label>
            <select
              value={accountType}
              onChange={(e) => setAccountType(e.target.value as 'customer' | 'dealer')}
              className="auzio-input"
            >
              <option value="dealer">Dealer Partner</option>
              <option value="customer">Individual Buyer</option>
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">
              Account Status
            </label>
            <select
              value={verified ? 'verified' : 'pending'}
              onChange={(e) => setVerified(e.target.value === 'verified')}
              className="auzio-input"
            >
              <option value="verified">Verified / Approved (Skip Pending KYC)</option>
              <option value="pending">Pending KYC Review</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">
              Email Address
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="buyer@company.co.uk"
              className="auzio-input"
            />
            <FieldError error={errors.email} />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">
              WhatsApp / Phone Number *
            </label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+44 7700 900123"
              className="auzio-input tabular-nums"
            />
            <FieldError error={errors.phone} />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">
              Preferred Destination Port
            </label>
            <select
              value={portId}
              onChange={(e) => handlePortChange(e.target.value)}
              className="auzio-input"
            >
              {GLOBAL_PORTS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}, {p.country}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">
              Country
            </label>
            <input
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="United Kingdom"
              className="auzio-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">
              Assigned Sales Rep
            </label>
            <select
              value={assignedRepUid}
              onChange={(e) => setAssignedRepUid(e.target.value)}
              className="auzio-input"
            >
              {repOptions.map((r) => (
                <option key={r.uid} value={r.uid}>
                  {r.displayName} ({r.role.replace('_', ' ')})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">
              Opening Balance / Advance Credit (JPY)
            </label>
            <input
              type="number"
              min={0}
              step="any"
              value={openingBalanceJpy}
              onChange={(e) => setOpeningBalanceJpy(e.target.value)}
              placeholder="0"
              className="auzio-input tabular-nums"
            />
            {creditJpyNum > 0 && (
              <div className="mt-1 text-[11px] font-medium text-[#16A34A] tabular-nums">
                ≈ ${creditUsdEst.toLocaleString()} USD · Auto-synced as Advance Credit in Accounts
              </div>
            )}
          </div>
        </div>

        {verified && (
          <div className="flex items-start gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-[12px] text-[#166534]">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#16A34A]" />
            <span>
              Marked <strong>Verified / Approved</strong> — this client skips the pending KYC queue and is immediately selectable inside <strong>+ New Order</strong> and <strong>+ New Container</strong>.
            </span>
          </div>
        )}
      </form>
    </SlideDrawer>
  );
}

// =============================================================================
// Quick Add Multiple Clients Grid Modal
// =============================================================================

interface QuickClientRow {
  id: string;
  fullName: string;
  companyName: string;
  accountType: 'customer' | 'dealer';
  email: string;
  phone: string;
  portId: string;
  assignedRepUid: string;
  verified: boolean;
  openingBalanceJpy: string;
}

function createBlankClientRow(defaultRepUid: string): QuickClientRow {
  return {
    id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    fullName: '',
    companyName: '',
    accountType: 'dealer',
    email: '',
    phone: '',
    portId: 'southampton-uk',
    assignedRepUid: defaultRepUid,
    verified: true,
    openingBalanceJpy: '',
  };
}

interface QuickAddClientsModalProps {
  open: boolean;
  onClose: () => void;
  users: UserProfile[];
  currentUser: UserProfile | null;
  currentRole: UserRole;
  jpyRate: number;
  onToast?: (msg: string) => void;
}

export function QuickAddClientsModal({
  open,
  onClose,
  users,
  currentUser,
  currentRole,
  jpyRate,
  onToast,
}: QuickAddClientsModalProps) {
  const repOptions = useMemo(() => {
    const list = users.filter((u) => !u.archived && STAFF_REP_ROLES.has(u.role));
    if (currentUser && !list.some((u) => u.uid === currentUser.uid)) {
      return [currentUser, ...list];
    }
    return list;
  }, [users, currentUser]);

  const defaultRepUid = currentUser?.uid || repOptions[0]?.uid || '';
  const [rows, setRows] = useState<QuickClientRow[]>(() =>
    Array.from({ length: 5 }, () => createBlankClientRow(defaultRepUid))
  );
  const [saving, setSaving] = useState(false);
  const [validationMsg, setValidationMsg] = useState('');

  useModalEscapeAndLock(open, () => {
    if (!saving) onClose();
  });

  if (!open) return null;

  const updateRow = <K extends keyof QuickClientRow>(
    id: string,
    key: K,
    value: QuickClientRow[K]
  ) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [key]: value } : r)));
  };

  const addRows = (count: number) => {
    setRows((prev) => [
      ...prev,
      ...Array.from({ length: count }, () => createBlankClientRow(defaultRepUid)),
    ]);
  };

  const removeRow = (id: string) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  };

  const filledRows = rows.filter((r) => r.fullName.trim() || r.companyName.trim());

  const handleSaveAll = async () => {
    setValidationMsg('');
    if (filledRows.length === 0) {
      setValidationMsg('Enter at least one client name or company name to save.');
      return;
    }

    const inputs: ManualClientInput[] = [];
    for (let i = 0; i < filledRows.length; i++) {
      const r = filledRows[i];
      if (r.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email.trim())) {
        setValidationMsg(`Row "${r.fullName || r.companyName}" has an invalid email format.`);
        return;
      }
      const port = GLOBAL_PORTS.find((p) => p.id === r.portId) || GLOBAL_PORTS[0];
      const rep = repOptions.find((u) => u.uid === r.assignedRepUid) || currentUser || null;
      const resolvedName = r.fullName.trim() || r.companyName.trim();
      const resolvedCompany = r.companyName.trim() || r.fullName.trim();
      const safeEmail =
        r.email.trim().toLowerCase() ||
        `${resolvedCompany.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16) || 'client'}${i + 1}@manual.auziotraders.com`;

      inputs.push({
        fullName: resolvedName,
        companyName: resolvedCompany,
        accountType: r.accountType,
        email: safeEmail,
        phone: r.phone.trim(),
        country: port.country,
        defaultPortId: port.id,
        assignedRepUid: rep?.uid || currentUser?.uid || '',
        assignedRepName: rep?.displayName || currentUser?.displayName || 'Sales Desk',
        assignedRepEmail: rep?.email || currentUser?.email || '',
        verified: r.verified,
        openingBalanceJpy: Math.max(0, Number(r.openingBalanceJpy) || 0),
        jpyRate,
      });
    }

    setSaving(true);
    try {
      const res = await bulkCreateManualClients({
        clients: inputs,
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Staff',
      });
      onToast?.(`Saved ${res.createdCount} client/dealer profile(s) to Firestore.`);
      setRows(Array.from({ length: 5 }, () => createBlankClientRow(defaultRepUid)));
      onClose();
    } catch (err) {
      setValidationMsg(err instanceof Error ? err.message : 'Failed to save clients.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick Add Multiple Clients & Dealers"
        className="auzio-modal-in relative flex max-h-[90vh] w-full max-w-[1380px] flex-col rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 border border-slate-200 text-slate-700">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-[18px] font-bold text-[#0F172A]">
                Quick Add Multiple Clients &amp; Dealers
              </h2>
              <p className="text-[13px] text-[#64748B]">
                Type your existing buyers and dealer partners directly into the grid below. All rows default to Verified / Approved.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg p-2 text-[#64748B] hover:bg-[#E2E8F0]/60 hover:text-[#0F172A] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Editable Table Grid */}
        <div className="flex-1 overflow-auto p-4 sm:p-5">
          {validationMsg && (
            <div className="mb-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-[13px] font-medium text-[#DC2626]">
              {validationMsg}
            </div>
          )}

          <div className="rounded-xl border border-[#E2E8F0] overflow-x-auto">
            <table className="w-full min-w-[1160px] text-left border-collapse text-[13px]">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                <tr>
                  <th className="px-2.5 py-2.5 w-8 text-center">#</th>
                  <th className="px-2 py-2.5">Full Name *</th>
                  <th className="px-2 py-2.5">Company / Dealership</th>
                  <th className="px-2 py-2.5 w-36">Account Type</th>
                  <th className="px-2 py-2.5">Email</th>
                  <th className="px-2 py-2.5">WhatsApp / Phone</th>
                  <th className="px-2 py-2.5 w-48">Destination Port</th>
                  <th className="px-2 py-2.5 w-40">Assigned Rep</th>
                  <th className="px-2 py-2.5 w-32">Status</th>
                  <th className="px-2 py-2.5 w-32">Credit (JPY)</th>
                  <th className="px-2 py-2.5 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {rows.map((row, idx) => (
                  <tr key={row.id} className="hover:bg-[#F8FAFC]/60">
                    <td className="px-2.5 py-2 text-center text-[12px] font-semibold text-[#64748B] tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        value={row.fullName}
                        onChange={(e) => updateRow(row.id, 'fullName', e.target.value)}
                        placeholder="John Smith"
                        className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[13px] text-[#0F172A] focus:border-[#0F172A] focus:outline-none"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        value={row.companyName}
                        onChange={(e) => updateRow(row.id, 'companyName', e.target.value)}
                        placeholder="Apex Motors UK"
                        className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[13px] text-[#0F172A] focus:border-[#0F172A] focus:outline-none"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <select
                        value={row.accountType}
                        onChange={(e) =>
                          updateRow(row.id, 'accountType', e.target.value as 'customer' | 'dealer')
                        }
                        className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12px] text-[#0F172A]"
                      >
                        <option value="dealer">Dealer Partner</option>
                        <option value="customer">Individual Buyer</option>
                      </select>
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="email"
                        value={row.email}
                        onChange={(e) => updateRow(row.id, 'email', e.target.value)}
                        placeholder="dealer@domain.com"
                        className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[13px] text-[#0F172A] focus:border-[#0F172A] focus:outline-none"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="text"
                        value={row.phone}
                        onChange={(e) => updateRow(row.id, 'phone', e.target.value)}
                        placeholder="+44 7700..."
                        className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[13px] text-[#0F172A] tabular-nums focus:border-[#0F172A] focus:outline-none"
                      />
                    </td>
                    <td className="px-1.5 py-2">
                      <select
                        value={row.portId}
                        onChange={(e) => updateRow(row.id, 'portId', e.target.value)}
                        className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12px] text-[#0F172A]"
                      >
                        {GLOBAL_PORTS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}, {p.country}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-1.5 py-2">
                      <select
                        value={row.assignedRepUid}
                        onChange={(e) => updateRow(row.id, 'assignedRepUid', e.target.value)}
                        className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12px] text-[#0F172A]"
                      >
                        {repOptions.map((rep) => (
                          <option key={rep.uid} value={rep.uid}>
                            {rep.displayName}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-1.5 py-2">
                      <select
                        value={row.verified ? 'verified' : 'pending'}
                        onChange={(e) => updateRow(row.id, 'verified', e.target.value === 'verified')}
                        className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12px] text-[#0F172A]"
                      >
                        <option value="verified">Verified</option>
                        <option value="pending">Pending KYC</option>
                      </select>
                    </td>
                    <td className="px-1.5 py-2">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={row.openingBalanceJpy}
                        onChange={(e) => updateRow(row.id, 'openingBalanceJpy', e.target.value)}
                        placeholder="0"
                        className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[13px] text-[#0F172A] text-right tabular-nums focus:border-[#0F172A] focus:outline-none"
                      />
                    </td>
                    <td className="px-1.5 py-2 text-center">
                      <button
                        type="button"
                        onClick={() => removeRow(row.id)}
                        title="Remove row"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#FEF2F2] hover:text-[#DC2626] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => addRows(1)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[12px] font-semibold text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add Row
              </button>
              <button
                type="button"
                onClick={() => addRows(5)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[12px] font-semibold text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add 5 Rows
              </button>
            </div>
            <div className="text-[12px] text-[#64748B]">
              <strong className="text-[#0F172A]">{filledRows.length}</strong> ready row
              {filledRows.length === 1 ? '' : 's'} · Blank rows are skipped automatically
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-6 py-4">
          <div className="text-[12px] text-[#64748B]">
            Opening credits (JPY) are automatically logged as reconciled Advance Credits in Accounts.
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="auzio-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || filledRows.length === 0}
              onClick={() => void handleSaveAll()}
              className="auzio-btn-primary"
            >
              <CheckCircle2 className="h-4 w-4" />
              {saving
                ? 'Saving All Clients...'
                : `Save ${filledRows.length} Client${filledRows.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// Compact Inline Client Creator (used inside + New Order & + New Container)
// =============================================================================

interface InlineClientCreatorProps {
  currentUser: UserProfile | null;
  currentRole: UserRole;
  jpyRate: number;
  defaultPortId?: string;
  onCreated: (client: UserProfile) => void;
  onCancel: () => void;
  onToast?: (msg: string) => void;
}

export function InlineClientCreator({
  currentUser,
  currentRole,
  jpyRate,
  defaultPortId = 'southampton-uk',
  onCreated,
  onCancel,
  onToast,
}: InlineClientCreatorProps) {
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [accountType, setAccountType] = useState<'customer' | 'dealer'>('dealer');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [portId, setPortId] = useState(defaultPortId);
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  const handleSaveInline = async () => {
    setErrMsg('');
    if (!fullName.trim() && !companyName.trim()) {
      setErrMsg('Enter full name or company name.');
      return;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrMsg('Invalid email format.');
      return;
    }
    const port = GLOBAL_PORTS.find((p) => p.id === portId) || GLOBAL_PORTS[0];
    const resolvedName = fullName.trim() || companyName.trim();
    const resolvedCompany = companyName.trim() || fullName.trim();
    const safeEmail =
      email.trim().toLowerCase() ||
      `${resolvedCompany.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16) || 'client'}@manual.auziotraders.com`;

    setSaving(true);
    try {
      const created = await createManualClientProfile({
        input: {
          fullName: resolvedName,
          companyName: resolvedCompany,
          accountType,
          email: safeEmail,
          phone: phone.trim(),
          country: port.country,
          defaultPortId: port.id,
          assignedRepUid: currentUser?.uid || '',
          assignedRepName: currentUser?.displayName || 'Sales Desk',
          assignedRepEmail: currentUser?.email || '',
          verified: true,
          openingBalanceJpy: 0,
          jpyRate,
        },
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Staff',
      });
      onToast?.(`Created & selected client "${created.companyName}" (Verified)`);
      onCreated(created);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to create client.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-bold text-[#0F172A] flex items-center gap-1.5">
          <UserPlus className="h-3.5 w-3.5 text-[#DC2626]" />
          Create New Client Inline (Auto-Verified)
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="text-[11px] font-semibold text-[#64748B] hover:text-[#0F172A] cursor-pointer"
        >
          Close
        </button>
      </div>
      {errMsg && <div className="text-[12px] font-medium text-[#DC2626]">{errMsg}</div>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <input
          type="text"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="Full Name *"
          className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[13px] text-[#0F172A]"
        />
        <input
          type="text"
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          placeholder="Company / Dealership"
          className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[13px] text-[#0F172A]"
        />
        <select
          value={accountType}
          onChange={(e) => setAccountType(e.target.value as 'customer' | 'dealer')}
          className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[12px] text-[#0F172A]"
        >
          <option value="dealer">Dealer Partner</option>
          <option value="customer">Individual Buyer</option>
        </select>
        <input
          type="text"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="WhatsApp / Phone"
          className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[13px] text-[#0F172A]"
        />
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email (optional)"
          className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[13px] text-[#0F172A]"
        />
        <select
          value={portId}
          onChange={(e) => setPortId(e.target.value)}
          className="h-9 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[12px] text-[#0F172A]"
        >
          {GLOBAL_PORTS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}, {p.country}
            </option>
          ))}
        </select>
      </div>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="h-8 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[12px] font-medium text-[#475569] hover:bg-[#F1F5F9] cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSaveInline()}
          className="h-8 rounded-lg bg-[#0F172A] px-3 text-[12px] font-semibold text-white hover:bg-[#1E293B] cursor-pointer disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save & Select Client'}
        </button>
      </div>
    </div>
  );
}
