import {
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  ExternalLink,
  FileCheck2,
  FileText,
  Mail,
  MapPin,
  Phone,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { isManagerPlusRole } from '../../data/permissions';
import { uploadFileAsset } from '../../lib/firebase';
import { updateEmployeeAndSyncRole } from '../../services/enterpriseService';
import { formatDate } from '../../utils/formatters';
import { SlideDrawer, StatusBadge } from '../ui/DesignSystem';
import type {
  ExportOrder,
  HrAttendanceRecord,
  HrDocStatus,
  HrEmployee,
  HrLeaveRequest,
  HrPayrollRun,
  HrPrivateRecord,
  UserRole,
} from '../../types/portal';

type ProfileTab = 'overview' | 'compensation' | 'attendance' | 'documents';

interface HrEmployeeProfileDrawerProps {
  employee: HrEmployee | null;
  privateRecord?: HrPrivateRecord;
  orders: ExportOrder[];
  attendanceRecords: HrAttendanceRecord[];
  leaveRequests: HrLeaveRequest[];
  payrollRuns: HrPayrollRun[];
  showSalaries: boolean;
  canEdit: boolean;
  isSuperAdmin: boolean;
  isProtected: boolean;
  currentRole: UserRole;
  actorName: string;
  roleDisplayLabel: string;
  departmentDisplayLabel: string;
  onClose: () => void;
  onEdit: (emp: HrEmployee) => void;
  onRequestDelete: (emp: HrEmployee) => void;
  onToast: (msg: string) => void;
}

const DOC_STATUS_TONES: Record<HrDocStatus, 'green' | 'blue' | 'amber' | 'red'> = {
  verified: 'green',
  uploaded: 'blue',
  pending: 'amber',
  missing: 'red',
};

const DOC_STATUS_LABELS: Record<HrDocStatus, string> = {
  verified: 'Verified',
  uploaded: 'Uploaded',
  pending: 'Pending Review',
  missing: 'Missing',
};

export function HrEmployeeProfileDrawer({
  employee,
  privateRecord,
  orders,
  attendanceRecords,
  leaveRequests,
  payrollRuns,
  showSalaries,
  canEdit,
  isSuperAdmin,
  isProtected,
  currentRole,
  actorName,
  roleDisplayLabel,
  departmentDisplayLabel,
  onClose,
  onEdit,
  onRequestDelete,
  onToast,
}: HrEmployeeProfileDrawerProps) {
  const [tab, setTab] = useState<ProfileTab>('overview');
  const [updatingDocKey, setUpdatingDocKey] = useState<string | null>(null);
  const [editingCommission, setEditingCommission] = useState(false);
  const [draftTier, setDraftTier] = useState('Standard');
  const [draftPerVehiclePkr, setDraftPerVehiclePkr] = useState('0');
  const [draftEarnedOverridePkr, setDraftEarnedOverridePkr] = useState('0');
  const [savingCommission, setSavingCommission] = useState(false);
  const canManageCommissions =
    canEdit || isSuperAdmin || isManagerPlusRole(currentRole) || currentRole === 'hr';

  const empOrders = useMemo(() => {
    if (!employee) return [];
    const uid = employee.authUid || employee.id;
    const lowerName = employee.fullName.trim().toLowerCase();
    return orders.filter(
      (o) =>
        !o.archived &&
        (o.assignedRepUid === uid ||
          o.assignedRepUid === employee.id ||
          (o.assignedRepName && o.assignedRepName.trim().toLowerCase() === lowerName))
    );
  }, [employee, orders]);

  const empAttendance = useMemo(() => {
    if (!employee) return [];
    const uid = employee.authUid || employee.id;
    return attendanceRecords
      .filter((a) => a.employeeId === employee.id || a.employeeUid === uid)
      .slice(0, 20);
  }, [employee, attendanceRecords]);

  const empLeaves = useMemo(() => {
    if (!employee) return [];
    const uid = employee.authUid || employee.id;
    return leaveRequests.filter((l) => l.employeeId === employee.id || l.employeeUid === uid);
  }, [employee, leaveRequests]);

  const empPayrolls = useMemo(() => {
    if (!employee) return [];
    return payrollRuns.filter((r) => r.employeeId === employee.id);
  }, [employee, payrollRuns]);

  if (!employee) return null;

  const baseSalaryPkr = privateRecord?.baseSalaryPkr ?? employee.baseSalaryPkr ?? 0;
  const perVehicleCommissionPkr = Math.max(
    0,
    Math.round(employee.perVehicleCommissionPkr ?? employee.commissionPerVehicle ?? 0)
  );
  const closedOrdersCount = empOrders.length;
  // Automatic commission calculation from closed orders is disabled — uses explicit earned commission override only (defaults to 0)
  const earnedCommissionPkr = Math.max(
    0,
    Math.round(employee.commissionEarnedPkr ?? employee.commissionEarned ?? 0)
  );
  const totalCompPkr = baseSalaryPkr + earnedCommissionPkr;
  const initials = employee.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const openInlineCommissionEditor = () => {
    setDraftTier(employee.commissionTier || 'Standard');
    setDraftPerVehiclePkr(
      String(Math.max(0, Math.round(employee.perVehicleCommissionPkr ?? employee.commissionPerVehicle ?? 0)))
    );
    setDraftEarnedOverridePkr(
      String(Math.max(0, Math.round(employee.commissionEarnedPkr ?? employee.commissionEarned ?? 0)))
    );
    setEditingCommission(true);
  };

  const handleSaveInlineCommission = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedPerVeh = Math.max(0, Math.round(Number(draftPerVehiclePkr) || 0));
    const parsedEarned = Math.max(0, Math.round(Number(draftEarnedOverridePkr) || 0));
    setSavingCommission(true);
    try {
      await updateEmployeeAndSyncRole({
        employee,
        updates: {
          commissionTier: draftTier,
          perVehicleCommissionPkr: parsedPerVeh,
          commissionPerVehicle: parsedPerVeh,
          commissionEarnedPkr: parsedEarned,
          commissionEarned: parsedEarned,
          commissionRatePct: 0,
        },
        actorRole: currentRole,
        actorName,
      });
      setEditingCommission(false);
      onToast(
        `Updated commission for ${employee.fullName}: PKR ${parsedEarned.toLocaleString()} earned (${parsedPerVeh.toLocaleString()}/veh)`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update employee commission.');
    } finally {
      setSavingCommission(false);
    }
  };

  const handleUpdateDocStatus = async (
    docField: 'cnicDocStatus' | 'offerLetterStatus' | 'contractStatus',
    status: HrDocStatus,
    label: string
  ) => {
    setUpdatingDocKey(docField);
    try {
      await updateEmployeeAndSyncRole({
        employee,
        updates: { [docField]: status },
        actorRole: currentRole,
        actorName,
      });
      onToast(`${label} marked as ${DOC_STATUS_LABELS[status]}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : `Failed to update ${label} status.`);
    } finally {
      setUpdatingDocKey(null);
    }
  };

  const handleUploadHrDoc = async (
    docType: 'cnic' | 'offer' | 'contract',
    file: File | null,
    label: string
  ) => {
    if (!file) return;
    setUpdatingDocKey(docType);
    try {
      const uploaded = await uploadFileAsset(`hr-docs/${employee.id}`, file);
      const patch: Partial<HrEmployee> =
        docType === 'cnic'
          ? { cnicDocStatus: 'uploaded', cnicDocUrl: uploaded.url }
          : docType === 'offer'
            ? { offerLetterStatus: 'uploaded', offerLetterUrl: uploaded.url }
            : { contractStatus: 'uploaded', contractUrl: uploaded.url };
      await updateEmployeeAndSyncRole({
        employee,
        updates: patch,
        actorRole: currentRole,
        actorName,
      });
      onToast(`Uploaded ${label} for ${employee.fullName}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : `Failed to upload ${label}.`);
    } finally {
      setUpdatingDocKey(null);
    }
  };

  const docRows: Array<{
    key: 'cnic' | 'offer' | 'contract';
    statusField: 'cnicDocStatus' | 'offerLetterStatus' | 'contractStatus';
    label: string;
    subtitle: string;
    status: HrDocStatus;
    url?: string;
  }> = [
    {
      key: 'cnic',
      statusField: 'cnicDocStatus',
      label: 'CNIC / National Identity Copy',
      subtitle: privateRecord?.cnic ? `ID on file: ${privateRecord.cnic}` : 'Front & back government ID verification',
      status: employee.cnicDocStatus || (privateRecord?.cnic ? 'uploaded' : 'missing'),
      url: employee.cnicDocUrl,
    },
    {
      key: 'offer',
      statusField: 'offerLetterStatus',
      label: 'Signed Offer Letter',
      subtitle: 'Official role, compensation & joining terms',
      status: employee.offerLetterStatus || 'pending',
      url: employee.offerLetterUrl,
    },
    {
      key: 'contract',
      statusField: 'contractStatus',
      label: 'Employment Contract & NDA',
      subtitle: 'Executed staff employment & confidentiality agreement',
      status: employee.contractStatus || 'pending',
      url: employee.contractUrl,
    },
  ];

  return (
    <SlideDrawer
      open={Boolean(employee)}
      onClose={onClose}
      widthClass="max-w-3xl"
      title={employee.fullName}
      subtitle={`${employee.employeeCode} · ${roleDisplayLabel} · ${departmentDisplayLabel}`}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <div>
            {isSuperAdmin && !isProtected && (
              <button
                type="button"
                onClick={() => onRequestDelete(employee)}
                className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 text-[13px] font-semibold text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer"
              >
                <Trash2 className="h-4 w-4" /> Delete Employee
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            {(canEdit || isSuperAdmin) && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(employee);
                }}
                className="auzio-btn-secondary auzio-btn-admin"
              >
                <Edit3 className="h-4 w-4" /> Edit HR Details
              </button>
            )}
            <button type="button" onClick={onClose} className="auzio-btn-primary auzio-btn-admin">
              Close
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Top Profile Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#0F172A] text-[15px] font-bold text-white">
              {initials || 'EM'}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[16px] font-bold text-[#0F172A] truncate">
                  {employee.fullName}
                </span>
                <span className="rounded-md border border-[#CBD5E1] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#334155] tabular-nums">
                  {employee.employeeCode}
                </span>
              </div>
              <p className="text-[13px] text-[#64748B] truncate mt-0.5">
                {roleDisplayLabel} · {departmentDisplayLabel}
              </p>
            </div>
          </div>
          <StatusBadge tone={employee.status === 'active' ? 'green' : employee.status === 'on_leave' ? 'amber' : 'red'}>
            {employee.status === 'inactive' ? 'Deactivated' : employee.status === 'on_leave' ? 'On Leave' : 'Active'}
          </StatusBadge>
        </div>

        {/* Profile Tabs */}
        <div className="flex gap-1 border-b border-[#E2E8F0] overflow-x-auto">
          {(
            [
              { id: 'overview', label: 'Overview & Bank/IBAN' },
              { id: 'compensation', label: 'Compensation & Commissions' },
              { id: 'attendance', label: 'Attendance & Leave' },
              { id: 'documents', label: 'HR Documents' },
            ] as Array<{ id: ProfileTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2.5 text-[13px] font-semibold border-b-2 whitespace-nowrap transition-colors cursor-pointer ${
                tab === t.id
                  ? 'border-[#DC2626] text-[#DC2626]'
                  : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* TAB 1: OVERVIEW & BANK/IBAN */}
        {tab === 'overview' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
              <div className="text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                Contact & Employment Overview
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
                <div className="flex items-start gap-2.5">
                  <Mail className="h-4 w-4 text-[#64748B] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#64748B]">Work Email</div>
                    <div className="font-medium text-[#0F172A] break-all">{employee.email}</div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Phone className="h-4 w-4 text-[#64748B] mt-0.5 shrink-0" />
                  <div>
                    <div className="text-[11px] text-[#64748B]">Phone</div>
                    <div className="font-medium text-[#0F172A] tabular-nums">{employee.phone || '—'}</div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Building2 className="h-4 w-4 text-[#64748B] mt-0.5 shrink-0" />
                  <div>
                    <div className="text-[11px] text-[#64748B]">Department & Role</div>
                    <div className="font-medium text-[#0F172A]">
                      {departmentDisplayLabel} · {roleDisplayLabel}
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Calendar className="h-4 w-4 text-[#64748B] mt-0.5 shrink-0" />
                  <div>
                    <div className="text-[11px] text-[#64748B]">Joining Date</div>
                    <div className="font-medium text-[#0F172A] tabular-nums">
                      {employee.joinedDate ? formatDate(employee.joinedDate) : '—'}
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <UserCheck className="h-4 w-4 text-[#64748B] mt-0.5 shrink-0" />
                  <div>
                    <div className="text-[11px] text-[#64748B]">Reports To</div>
                    <div className="font-medium text-[#0F172A]">{employee.teamLeadName || 'Direct to Management'}</div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <MapPin className="h-4 w-4 text-[#64748B] mt-0.5 shrink-0" />
                  <div>
                    <div className="text-[11px] text-[#64748B]">Home Address</div>
                    <div className="font-medium text-[#0F172A]">
                      {showSalaries ? privateRecord?.homeAddress || 'Not provided' : 'Restricted'}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                  <CreditCard className="h-4 w-4 text-[#0F172A]" />
                  Payroll Bank & IBAN Details
                </div>
                <StatusBadge tone={showSalaries ? 'blue' : 'neutral'}>
                  {showSalaries ? 'HR & Owner Access' : 'Confidential'}
                </StatusBadge>
              </div>
              {showSalaries ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <div className="text-[11px] text-[#64748B]">CNIC / National ID</div>
                    <div className="mt-0.5 font-semibold text-[#0F172A] tabular-nums">
                      {privateRecord?.cnic || 'Not recorded'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <div className="text-[11px] text-[#64748B]">Bank Name</div>
                    <div className="mt-0.5 font-semibold text-[#0F172A]">
                      {privateRecord?.bankName || 'Not recorded'}
                    </div>
                  </div>
                  <div className="sm:col-span-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <div className="text-[11px] text-[#64748B]">Bank Account Number / IBAN</div>
                    <div className="mt-0.5 font-mono text-[13px] font-semibold text-[#0F172A] break-all">
                      {privateRecord?.iban || privateRecord?.bankAccountNumber || 'Not recorded'}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-[13px] text-[#64748B]">
                  Bank account, IBAN, and CNIC details are restricted to HR, Accounts, and Super Admin.
                </p>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: COMPENSATION & COMMISSIONS */}
        {tab === 'compensation' && (
          <div className="space-y-4">
            {showSalaries ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                    <div className="text-[12px] text-[#64748B]">Monthly Base Salary</div>
                    <div className="mt-1 text-[20px] font-bold text-[#0F172A] tabular-nums">
                      PKR {baseSalaryPkr.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[12px] text-[#64748B]">Commission Per Vehicle</div>
                      {canManageCommissions && !editingCommission && (
                        <button
                          type="button"
                          onClick={openInlineCommissionEditor}
                          className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-semibold text-[#0F172A] hover:border-[#DC2626] hover:text-[#DC2626] transition-colors cursor-pointer"
                        >
                          <Edit3 className="h-3 w-3" /> Edit
                        </button>
                      )}
                    </div>
                    <div className="mt-1 text-[20px] font-bold text-[#0F172A] tabular-nums">
                      PKR {perVehicleCommissionPkr.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
                      Tier: {employee.commissionTier || 'Standard'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                    <div className="text-[12px] text-[#64748B]">
                      Orders Closed ({closedOrdersCount} closed)
                    </div>
                    <div
                      className={`mt-1 text-[20px] font-bold tabular-nums ${
                        earnedCommissionPkr > 0 ? 'text-[#16A34A]' : 'text-[#0F172A]'
                      }`}
                    >
                      PKR {earnedCommissionPkr.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
                      PKR {earnedCommissionPkr.toLocaleString()} earned ({perVehicleCommissionPkr.toLocaleString()}/veh) · Auto-calc paused
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                    <div className="text-[12px] text-[#64748B]">Est. Total Compensation</div>
                    <div className="mt-1 text-[20px] font-bold text-[#0F172A] tabular-nums">
                      PKR {totalCompPkr.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-[#64748B] mt-0.5">
                      Base salary + earned commission override
                    </div>
                  </div>
                </div>

                {editingCommission && canManageCommissions && (
                  <form
                    onSubmit={handleSaveInlineCommission}
                    className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold uppercase tracking-wider text-[#0F172A]">
                        Edit Commission Settings
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDraftPerVehiclePkr('0');
                            setDraftEarnedOverridePkr('0');
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-2 text-[11px] font-semibold text-[#92400E] hover:bg-[#FEF3C7] cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" /> Reset Commission to 0
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCommission(false)}
                          className="text-[12px] font-medium text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                          Commission Tier
                        </label>
                        <select
                          value={draftTier}
                          onChange={(e) => setDraftTier(e.target.value)}
                          className="auzio-input"
                        >
                          {['Standard', 'Silver', 'Gold', 'Platinum', 'Team Lead Override', 'Fixed Salary Only'].map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                          Commission Per Vehicle (PKR)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="1"
                          inputMode="numeric"
                          value={draftPerVehiclePkr}
                          onChange={(e) => setDraftPerVehiclePkr(e.target.value)}
                          className="auzio-input tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#64748B] mb-1">
                          Earned Commission Override (PKR)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="1"
                          inputMode="numeric"
                          value={draftEarnedOverridePkr}
                          onChange={(e) => setDraftEarnedOverridePkr(e.target.value)}
                          className="auzio-input tabular-nums"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingCommission(false)}
                        className="auzio-btn-secondary h-9 px-3 text-[12px]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingCommission}
                        className="auzio-btn-primary h-9 px-3.5 text-[12px]"
                      >
                        {savingCommission ? 'Saving...' : 'Save Commission'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Linked Closed Orders Table */}
                <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
                  <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5">
                    <span className="text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Linked Closed Orders
                    </span>
                    <span className="text-[12px] font-semibold text-[#0F172A] tabular-nums">
                      {empOrders.length} closed
                    </span>
                  </div>
                  {empOrders.length === 0 ? (
                    <div className="p-6 text-center text-[13px] text-[#64748B]">
                      No orders linked to {employee.fullName} yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E2E8F0] max-h-56 overflow-y-auto">
                      {empOrders.map((ord) => (
                        <div key={ord.id} className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]">
                          <div className="min-w-0">
                            <div className="font-semibold text-[#0F172A] truncate">
                              {ord.orderNumber} · {ord.vehicleTitle}
                            </div>
                            <div className="text-[12px] text-[#64748B] truncate">
                              {ord.customerName}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-[12px] font-medium text-[#64748B] capitalize">
                              {String(ord.milestone || 'active').replace(/_/g, ' ')}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Payroll History */}
                {empPayrolls.length > 0 && (
                  <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
                    <div className="border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Processed Payroll Runs
                    </div>
                    <div className="divide-y divide-[#E2E8F0]">
                      {empPayrolls.slice(0, 6).map((run) => (
                        <div key={run.id} className="flex items-center justify-between px-4 py-2.5 text-[13px]">
                          <span className="font-medium text-[#0F172A] tabular-nums">{run.month}</span>
                          <span className="font-semibold text-[#0F172A] tabular-nums">
                            PKR {run.netPayPkr.toLocaleString()}
                          </span>
                          <StatusBadge tone="green">{run.status}</StatusBadge>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-6 text-center">
                <Wallet className="mx-auto h-7 w-7 text-[#64748B] mb-2" />
                <div className="font-semibold text-[#0F172A]">Compensation Data Restricted</div>
                <p className="text-[13px] text-[#64748B] mt-1">
                  Salary and commission payouts are visible to HR, Finance, and Super Admin only.
                </p>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: ATTENDANCE & LEAVE BALANCE */}
        {tab === 'attendance' && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 text-center">
                <div className="text-[11px] font-medium text-[#64748B]">Annual Leave</div>
                <div className="mt-1 text-[22px] font-bold text-[#0F172A] tabular-nums">
                  {employee.annualLeaveBalance ?? 14}
                </div>
                <div className="text-[11px] text-[#64748B]">days remaining</div>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 text-center">
                <div className="text-[11px] font-medium text-[#64748B]">Sick Leave</div>
                <div className="mt-1 text-[22px] font-bold text-[#0F172A] tabular-nums">
                  {employee.sickLeaveBalance ?? 6}
                </div>
                <div className="text-[11px] text-[#64748B]">days remaining</div>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 text-center">
                <div className="text-[11px] font-medium text-[#64748B]">Casual Leave</div>
                <div className="mt-1 text-[22px] font-bold text-[#0F172A] tabular-nums">
                  {employee.casualLeaveBalance ?? 4}
                </div>
                <div className="text-[11px] text-[#64748B]">days remaining</div>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
              <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                <Clock className="h-3.5 w-3.5" /> Recent Attendance Log
              </div>
              {empAttendance.length === 0 ? (
                <div className="p-5 text-center text-[13px] text-[#64748B]">
                  No attendance check-ins recorded yet.
                </div>
              ) : (
                <div className="divide-y divide-[#E2E8F0] max-h-48 overflow-y-auto">
                  {empAttendance.map((a) => (
                    <div key={a.id} className="flex items-center justify-between px-4 py-2.5 text-[13px]">
                      <span className="font-medium text-[#0F172A] tabular-nums">{formatDate(a.date)}</span>
                      <span className="text-[#64748B] tabular-nums">
                        In: {new Date(a.checkInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        {a.checkOutAt
                          ? ` · Out: ${new Date(a.checkOutAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                          : ''}
                      </span>
                      <StatusBadge tone={a.status === 'present' ? 'green' : 'amber'}>{a.status}</StatusBadge>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
              <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                <Calendar className="h-3.5 w-3.5" /> Leave Requests ({empLeaves.length})
              </div>
              {empLeaves.length === 0 ? (
                <div className="p-5 text-center text-[13px] text-[#64748B]">
                  No leave requests submitted.
                </div>
              ) : (
                <div className="divide-y divide-[#E2E8F0] max-h-48 overflow-y-auto">
                  {empLeaves.map((lv) => (
                    <div key={lv.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-[13px]">
                      <div className="min-w-0">
                        <div className="font-medium text-[#0F172A] capitalize">
                          {lv.leaveType} Leave ({lv.days}d)
                        </div>
                        <div className="text-[12px] text-[#64748B] tabular-nums">
                          {formatDate(lv.startDate)} – {formatDate(lv.endDate)}
                        </div>
                      </div>
                      <StatusBadge
                        tone={
                          lv.status === 'approved'
                            ? 'green'
                            : lv.status === 'rejected'
                              ? 'red'
                              : lv.status === 'team_lead_approved'
                                ? 'blue'
                                : 'amber'
                        }
                      >
                        {lv.status.replace(/_/g, ' ')}
                      </StatusBadge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: HR DOCUMENTS */}
        {tab === 'documents' && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-[13px] text-[#475569]">
              <ShieldCheck className="h-4 w-4 text-[#0F172A] shrink-0" />
              <span>Track compliance status for CNIC, Offer Letter, and Employment Contract.</span>
            </div>

            {docRows.map((d) => (
              <div
                key={d.key}
                className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F172A]">
                      {d.status === 'verified' ? (
                        <FileCheck2 className="h-4 w-4 text-[#16A34A]" />
                      ) : (
                        <FileText className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-[14px] text-[#0F172A]">{d.label}</div>
                      <div className="text-[12px] text-[#64748B]">{d.subtitle}</div>
                    </div>
                  </div>
                  <StatusBadge tone={DOC_STATUS_TONES[d.status]}>
                    {DOC_STATUS_LABELS[d.status]}
                  </StatusBadge>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#F1F5F9]">
                  <div className="flex items-center gap-2">
                    {d.url && d.url.startsWith('http') && (
                      <a
                        href={d.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> View File
                      </a>
                    )}
                    {canEdit && (
                      <label className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer">
                        <Upload className="h-3.5 w-3.5" />
                        {updatingDocKey === d.key ? 'Uploading...' : 'Upload File'}
                        <input
                          type="file"
                          disabled={updatingDocKey !== null}
                          onChange={(e) => void handleUploadHrDoc(d.key, e.target.files?.[0] || null, d.label)}
                          className="hidden"
                        />
                      </label>
                    )}
                  </div>

                  {canEdit && (
                    <div className="flex items-center gap-2">
                      <select
                        value={d.status}
                        disabled={updatingDocKey !== null}
                        onChange={(e) =>
                          void handleUpdateDocStatus(d.statusField, e.target.value as HrDocStatus, d.label)
                        }
                        className="h-8 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[12px] font-medium text-[#0F172A]"
                      >
                        <option value="missing">Missing</option>
                        <option value="pending">Pending Review</option>
                        <option value="uploaded">Uploaded</option>
                        <option value="verified">Verified</option>
                      </select>
                      {d.status !== 'verified' && (
                        <button
                          type="button"
                          disabled={updatingDocKey !== null}
                          onClick={() => void handleUpdateDocStatus(d.statusField, 'verified', d.label)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#16A34A] px-2.5 text-[12px] font-semibold text-white hover:bg-[#15803D] cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Verify
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </SlideDrawer>
  );
}
