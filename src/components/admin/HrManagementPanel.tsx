import {
  Calendar,
  CheckCircle2,
  Clock,
  DollarSign,
  Edit3,
  Plus,
  Printer,
  Search,
  Upload,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { COMPANY_DEPARTMENTS, ROLE_METADATA, canViewHrSalaries } from '../../data/permissions';
import { saveHrLeaveRequest } from '../../services/firestoreService';
import {
  createEmployeeWithRealLogin,
  deactivateEmployeeAndReassign,
  recordDailyAttendanceCheckIn,
  recordDailyAttendanceCheckOut,
  runMonthlyPayrollAndPostExpense,
  updateEmployeeAndSyncRole,
  updateLeaveRequestStage,
} from '../../services/enterpriseService';
import {
  ConfirmModal,
  EmptyState,
  FieldError,
  SlideDrawer,
  StatusBadge,
} from '../ui/DesignSystem';
import {
  formatDate,
  isValidEmail,
  isValidIntlPhone,
  parseCsvText,
} from '../../utils/formatters';
import type {
  ExportOrder,
  HrAttendanceRecord,
  HrEmployee,
  HrLeaveRequest,
  HrPayrollRun,
  HrPrivateRecord,
  PersistedUserRole,
  UserProfile,
  UserRole,
} from '../../types/portal';

interface HrManagementPanelProps {
  employees: HrEmployee[];
  hrPrivateMap?: Record<string, HrPrivateRecord>;
  attendanceRecords?: HrAttendanceRecord[];
  leaveRequests: HrLeaveRequest[];
  payrollRuns?: HrPayrollRun[];
  users?: UserProfile[];
  orders?: ExportOrder[];
  rates?: Record<string, number>;
  currentUser: UserProfile | null;
  currentRole: UserRole;
  canEdit: boolean;
  canApprove: boolean;
  onToast: (msg: string) => void;
}

const STAFF_ROLE_OPTIONS: Array<{ value: PersistedUserRole; label: string }> = [
  { value: 'sales', label: 'Sales Rep' },
  { value: 'team_lead', label: 'Team Lead' },
  { value: 'manager', label: 'Manager' },
  { value: 'accounts', label: 'Finance' },
  { value: 'operations', label: 'Logistics' },
  { value: 'hr', label: 'HR' },
  { value: 'marketing', label: 'Marketing (CMS)' },
  { value: 'sub_admin', label: 'Admin' },
];

export function HrManagementPanel({
  employees,
  hrPrivateMap = {},
  attendanceRecords = [],
  leaveRequests,
  payrollRuns = [],
  users = [],
  orders = [],
  rates = {},
  currentUser,
  currentRole,
  canEdit,
  canApprove,
  onToast,
}: HrManagementPanelProps) {
  const showSalaries = canViewHrSalaries(currentRole);
  const isSelfOnly = !canEdit && !canApprove;
  const [activeTab, setActiveTab] = useState<'directory' | 'attendance' | 'leave' | 'payroll' | 'self'>(
    isSelfOnly ? 'self' : 'directory'
  );
  const [search, setSearch] = useState('');

  // Add / Edit Employee Drawer
  const [empDrawerOpen, setEmpDrawerOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<HrEmployee | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+92');
  const [cnic, setCnic] = useState('');
  const [homeAddress, setHomeAddress] = useState('');
  const [joinedDate, setJoinedDate] = useState(new Date().toISOString().slice(0, 10));
  const [department, setDepartment] = useState('Sales & Export Advisory');
  const [jobTitle, setJobTitle] = useState('Sales Executive');
  const [role, setRole] = useState<PersistedUserRole>('sales');
  const [teamLeadUid, setTeamLeadUid] = useState('');
  const [baseSalaryPkr, setBaseSalaryPkr] = useState(120000);
  const [commissionRatePct, setCommissionRatePct] = useState(3);
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [empErrors, setEmpErrors] = useState<Record<string, string>>({});
  const [savingEmp, setSavingEmp] = useState(false);

  // Deactivate + Reassignment Modal (Never Delete Employee!)
  const [deactivateTarget, setDeactivateTarget] = useState<HrEmployee | null>(null);
  const [reassignRepUid, setReassignRepUid] = useState('');
  const [deactivating, setDeactivating] = useState(false);

  // Leave request drawer
  const [leaveDrawerOpen, setLeaveDrawerOpen] = useState(false);
  const [leaveType, setLeaveType] = useState<'annual' | 'sick' | 'casual'>('annual');
  const [leaveStart, setLeaveStart] = useState(new Date().toISOString().slice(0, 10));
  const [leaveEnd, setLeaveEnd] = useState(new Date().toISOString().slice(0, 10));
  const [leaveReason, setLeaveReason] = useState('');

  // Payroll state
  const [payrollMonth, setPayrollMonth] = useState(new Date().toISOString().slice(0, 7));
  const [payslipPreview, setPayslipPreview] = useState<HrPayrollRun | null>(null);

  const fxPkrPerUsd = rates.PKR && rates.PKR > 0 ? rates.PKR : 278;

  const activeEmployees = useMemo(
    () => employees.filter((e) => !e.archived),
    [employees]
  );

  const myEmployee = useMemo(
    () =>
      activeEmployees.find(
        (e) =>
          e.authUid === currentUser?.uid ||
          e.email.toLowerCase() === (currentUser?.email || '').toLowerCase()
      ) || null,
    [activeEmployees, currentUser]
  );

  const todayKey = new Date().toISOString().slice(0, 10);
  const myTodayAttendance = useMemo(
    () =>
      attendanceRecords.find(
        (a) => a.employeeUid === currentUser?.uid && a.date === todayKey
      ) || null,
    [attendanceRecords, currentUser, todayKey]
  );

  const teamLeads = useMemo(
    () =>
      users.filter(
        (u) =>
          !u.archived &&
          u.accountStatus !== 'suspended' &&
          ['team_lead', 'manager', 'management', 'sales_manager', 'admin', 'owner'].includes(u.role)
      ),
    [users]
  );

  const activeReps = useMemo(
    () =>
      users.filter(
        (u) =>
          !u.archived &&
          u.accountStatus !== 'suspended' &&
          ['sales', 'team_lead', 'manager', 'sales_manager'].includes(u.role)
      ),
    [users]
  );

  // Real performance metrics from delivered/active orders
  const perfByEmp = useMemo(() => {
    const map: Record<string, { ordersCount: number; revenueUsd: number }> = {};
    for (const o of orders) {
      if (o.archived || !o.assignedRepUid) continue;
      if (!map[o.assignedRepUid]) map[o.assignedRepUid] = { ordersCount: 0, revenueUsd: 0 };
      map[o.assignedRepUid].ordersCount++;
      map[o.assignedRepUid].revenueUsd += o.totalCifUsd || 0;
    }
    return map;
  }, [orders]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeEmployees.filter((e) => {
      if (!q) return true;
      return (
        e.fullName.toLowerCase().includes(q) ||
        e.employeeCode.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q)
      );
    });
  }, [activeEmployees, search]);

  const openAddEmployee = () => {
    setEditingEmp(null);
    setFullName('');
    setEmail('');
    setPhone('+92');
    setCnic('');
    setHomeAddress('');
    setJoinedDate(new Date().toISOString().slice(0, 10));
    setDepartment('Sales & Export Advisory');
    setJobTitle('Sales Executive');
    setRole('sales');
    setTeamLeadUid('');
    setBaseSalaryPkr(120000);
    setCommissionRatePct(3);
    setBankName('');
    setBankAccountNumber('');
    setEmpErrors({});
    setEmpDrawerOpen(true);
  };

  const openEditEmployee = (emp: HrEmployee) => {
    const priv = hrPrivateMap[emp.id];
    setEditingEmp(emp);
    setFullName(emp.fullName);
    setEmail(emp.email);
    setPhone(emp.phone || '+92');
    setCnic(priv?.cnic || '');
    setHomeAddress(priv?.homeAddress || '');
    setJoinedDate(emp.joinedDate || new Date().toISOString().slice(0, 10));
    setDepartment(emp.department);
    setJobTitle(emp.jobTitle);
    setRole((emp.role as PersistedUserRole) || 'sales');
    setTeamLeadUid(emp.teamLeadUid || '');
    setBaseSalaryPkr(priv?.baseSalaryPkr ?? emp.baseSalaryPkr ?? Math.round((emp.baseSalaryUsd || 0) * fxPkrPerUsd));
    setCommissionRatePct(emp.commissionRatePct || 0);
    setBankName(priv?.bankName || '');
    setBankAccountNumber(priv?.bankAccountNumber || '');
    setEmpErrors({});
    setEmpDrawerOpen(true);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!fullName.trim()) errs.fullName = 'Full name is required.';
    if (!isValidEmail(email)) errs.email = 'Enter a valid email address.';
    if (!isValidIntlPhone(phone)) errs.phone = 'Enter phone with +country code (e.g. +92 300 1234567).';
    if (!jobTitle.trim()) errs.jobTitle = 'Position / job title is required.';
    if (showSalaries && baseSalaryPkr < 0) errs.salary = 'Salary cannot be negative.';
    setEmpErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const lead = teamLeads.find((t) => t.uid === teamLeadUid);
    setSavingEmp(true);
    try {
      if (editingEmp) {
        await updateEmployeeAndSyncRole({
          employee: editingEmp,
          updates: {
            fullName: fullName.trim(),
            phone: phone.trim(),
            department,
            jobTitle: jobTitle.trim(),
            role,
            teamLeadUid: lead?.uid || '',
            teamLeadName: lead?.displayName || '',
            joinedDate,
            commissionRatePct: Number(commissionRatePct) || 0,
            ...(showSalaries
              ? {
                  baseSalaryPkr: Math.round(baseSalaryPkr),
                  baseSalaryUsd: Math.round(baseSalaryPkr / fxPkrPerUsd),
                }
              : {}),
          },
          privateUpdates: showSalaries
            ? {
                cnic: cnic.trim(),
                homeAddress: homeAddress.trim(),
                baseSalaryPkr: Math.round(baseSalaryPkr),
                bankName: bankName.trim(),
                bankAccountNumber: bankAccountNumber.trim(),
              }
            : undefined,
          actorRole: currentRole,
          actorName: currentUser?.displayName || 'HR',
        });
        onToast(`Updated ${fullName} — role & permissions synced immediately`);
      } else {
        const res = await createEmployeeWithRealLogin({
          existingEmployees: employees,
          fullName,
          email,
          phone,
          cnic,
          homeAddress,
          joinedDate,
          department,
          jobTitle,
          role,
          teamLeadUid: lead?.uid || '',
          teamLeadName: lead?.displayName || '',
          baseSalaryPkr,
          fxPkrPerUsd,
          commissionRatePct,
          bankName,
          bankAccountNumber,
          actorRole: currentRole,
          actorName: currentUser?.displayName || 'HR',
        });
        onToast(
          `Created ${res.employeeCode} (${fullName}) with active login${
            res.resetEmailSent ? ' — password-set email dispatched' : ''
          }`
        );
      }
      setEmpDrawerOpen(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save employee.');
    } finally {
      setSavingEmp(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivateTarget) return;
    setDeactivating(true);
    try {
      const targetRep = activeReps.find((r) => r.uid === reassignRepUid) || null;
      const res = await deactivateEmployeeAndReassign({
        employee: deactivateTarget,
        targetRep,
        users,
        orders,
        actorRole: currentRole,
        actorName: currentUser?.displayName || 'HR',
      });
      onToast(
        `Deactivated ${deactivateTarget.fullName}. Login suspended. Reassigned ${res.reassignedCustomers} customer(s) and ${res.reassignedOrders} open order(s).`
      );
      setDeactivateTarget(null);
    } finally {
      setDeactivating(false);
    }
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !leaveReason.trim()) return;
    const days = Math.max(
      1,
      Math.round((Date.parse(leaveEnd) - Date.parse(leaveStart)) / 86400000) + 1
    );
    await saveHrLeaveRequest({
      employeeId: myEmployee?.id || currentUser.uid,
      employeeUid: currentUser.uid,
      employeeName: currentUser.displayName || currentUser.email,
      department: myEmployee?.department || currentUser.department || 'General',
      teamLeadUid: myEmployee?.teamLeadUid || currentUser.teamLeadUid || '',
      leaveType,
      startDate: leaveStart,
      endDate: leaveEnd,
      days,
      reason: leaveReason.trim(),
      status: 'pending',
      reviewedByName: '',
    });
    onToast('Leave request submitted for Team Lead & HR approval');
    setLeaveDrawerOpen(false);
    setLeaveReason('');
  };

  const handleCsvBulkImport = async (file: File | null) => {
    if (!file) return;
    const rows = parseCsvText(await file.text());
    let created = 0;
    for (const r of rows.slice(0, 25)) {
      if (!r.email || !isValidEmail(r.email) || !r.full_name) continue;
      try {
        await createEmployeeWithRealLogin({
          existingEmployees: employees,
          fullName: r.full_name,
          email: r.email,
          phone: r.phone || '+923000000000',
          cnic: r.cnic || '',
          homeAddress: r.address || '',
          joinedDate: r.joined_date || new Date().toISOString().slice(0, 10),
          department: r.department || 'Sales & Export Advisory',
          jobTitle: r.position || 'Sales Executive',
          role: (r.role as PersistedUserRole) || 'sales',
          baseSalaryPkr: Number(r.salary_pkr || 100000),
          fxPkrPerUsd,
          commissionRatePct: Number(r.commission_pct || 0),
          actorRole: currentRole,
          actorName: currentUser?.displayName || 'HR',
        });
        created++;
      } catch {
        // skip duplicate/invalid
      }
    }
    onToast(`Imported ${created} employee(s) with logins from CSV`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold text-[#111827]">Human Resources</h1>
          <p className="text-[14px] text-[#6B7280]">
            Employee onboarding with automatic login provisioning, attendance, two-stage leave approval, and PKR payroll.
          </p>
        </div>
        {canEdit && (
          <div className="flex items-center gap-2">
            <label className="auzio-btn-secondary cursor-pointer">
              <Upload className="h-4 w-4" /> Import CSV
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleCsvBulkImport(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>
            <button type="button" onClick={openAddEmployee} className="auzio-btn-primary">
              <Plus className="h-4 w-4" /> Add Employee & Login
            </button>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-[#E5E7EB] overflow-x-auto">
        {!isSelfOnly && (
          <button
            type="button"
            onClick={() => setActiveTab('directory')}
            className={`px-4 py-2.5 text-[14px] font-semibold border-b-2 whitespace-nowrap ${
              activeTab === 'directory'
                ? 'border-[#C8102E] text-[#C8102E]'
                : 'border-transparent text-[#6B7280]'
            }`}
          >
            Employees ({activeEmployees.length})
          </button>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('attendance')}
          className={`px-4 py-2.5 text-[14px] font-semibold border-b-2 whitespace-nowrap ${
            activeTab === 'attendance'
              ? 'border-[#C8102E] text-[#C8102E]'
              : 'border-transparent text-[#6B7280]'
          }`}
        >
          Attendance
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('leave')}
          className={`px-4 py-2.5 text-[14px] font-semibold border-b-2 whitespace-nowrap ${
            activeTab === 'leave'
              ? 'border-[#C8102E] text-[#C8102E]'
              : 'border-transparent text-[#6B7280]'
          }`}
        >
          Leave & Calendar ({leaveRequests.filter((l) => l.status === 'pending').length})
        </button>
        {showSalaries && (
          <button
            type="button"
            onClick={() => setActiveTab('payroll')}
            className={`px-4 py-2.5 text-[14px] font-semibold border-b-2 whitespace-nowrap ${
              activeTab === 'payroll'
                ? 'border-[#C8102E] text-[#C8102E]'
                : 'border-transparent text-[#6B7280]'
            }`}
          >
            PKR Payroll
          </button>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('self')}
          className={`px-4 py-2.5 text-[14px] font-semibold border-b-2 whitespace-nowrap ${
            activeTab === 'self'
              ? 'border-[#C8102E] text-[#C8102E]'
              : 'border-transparent text-[#6B7280]'
          }`}
        >
          My Profile & Leave
        </button>
      </div>

      {/* DIRECTORY TAB */}
      {activeTab === 'directory' && !isSelfOnly && (
        <div className="space-y-4">
          <div className="auzio-card p-4">
            <div className="relative max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search employee name, code, email, department..."
                className="auzio-input pl-9"
              />
            </div>
          </div>

          {filteredEmployees.length === 0 ? (
            <EmptyState
              icon={<Users className="h-6 w-6" />}
              title="No employees added yet"
              description="Add your team members here to automatically provision their portal logins, assign roles, and track attendance and payroll."
              actionLabel={canEdit ? 'Add First Employee' : undefined}
              onAction={canEdit ? openAddEmployee : undefined}
            />
          ) : (
            <div className="auzio-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[#F7F8FA] border-b border-[#E5E7EB] text-[12px] font-semibold text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Role & Dept</th>
                      <th className="px-4 py-3">Reports To</th>
                      <th className="px-4 py-3">Orders Closed</th>
                      {showSalaries && <th className="px-4 py-3 text-right">Salary (PKR)</th>}
                      <th className="px-4 py-3">Status</th>
                      {canEdit && <th className="px-4 py-3 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB] text-[14px]">
                    {filteredEmployees.map((emp) => {
                      const priv = hrPrivateMap[emp.id];
                      const salPkr = priv?.baseSalaryPkr ?? emp.baseSalaryPkr ?? 0;
                      const perf = perfByEmp[emp.authUid || emp.id];
                      return (
                        <tr key={emp.id} className="hover:bg-[#F7F8FA]">
                          <td className="px-4 py-3.5">
                            <div className="font-semibold text-[#111827]">{emp.fullName}</div>
                            <div className="text-[12px] text-[#6B7280] tabular-nums">
                              {emp.employeeCode} · {emp.email}
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="font-medium text-[#111827]">
                              {emp.role ? ROLE_METADATA[emp.role]?.label || emp.role : emp.jobTitle}
                            </div>
                            <div className="text-[12px] text-[#6B7280]">{emp.department}</div>
                          </td>
                          <td className="px-4 py-3.5 text-[#6B7280]">{emp.teamLeadName || '—'}</td>
                          <td className="px-4 py-3.5 tabular-nums">
                            {perf ? `${perf.ordersCount} ($${perf.revenueUsd.toLocaleString()})` : '0'}
                          </td>
                          {showSalaries && (
                            <td className="px-4 py-3.5 text-right font-semibold tabular-nums">
                              PKR {salPkr.toLocaleString()}
                            </td>
                          )}
                          <td className="px-4 py-3.5">
                            <StatusBadge tone={emp.status === 'active' ? 'green' : 'amber'}>
                              {emp.status}
                            </StatusBadge>
                          </td>
                          {canEdit && (
                            <td className="px-4 py-3.5 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditEmployee(emp)}
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-[12px] font-medium text-[#111827] hover:bg-[#F7F8FA]"
                                >
                                  <Edit3 className="h-3.5 w-3.5" /> Edit
                                </button>
                                {emp.status !== 'inactive' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDeactivateTarget(emp);
                                      setReassignRepUid('');
                                    }}
                                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#FCA5A5] bg-white px-2.5 text-[12px] font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                                  >
                                    <UserX className="h-3.5 w-3.5" /> Deactivate
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ATTENDANCE TAB */}
      {activeTab === 'attendance' && (
        <div className="space-y-4">
          <div className="auzio-card p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-[16px] font-semibold text-[#111827]">Daily Check-In / Check-Out</h3>
              <p className="text-[13px] text-[#6B7280]">
                Today: {formatDate(todayKey)} ·{' '}
                {myTodayAttendance
                  ? `Checked in at ${new Date(myTodayAttendance.checkInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${
                      myTodayAttendance.checkOutAt
                        ? ` · Checked out at ${new Date(myTodayAttendance.checkOutAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                        : ''
                    }`
                  : 'Not checked in yet today'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {!myTodayAttendance ? (
                <button
                  type="button"
                  onClick={async () => {
                    if (!currentUser) return;
                    await recordDailyAttendanceCheckIn({
                      employeeId: myEmployee?.id || currentUser.uid,
                      employeeUid: currentUser.uid,
                      employeeName: currentUser.displayName || currentUser.email,
                    });
                    onToast('Checked in for today');
                  }}
                  className="auzio-btn-primary"
                >
                  <Clock className="h-4 w-4" /> Check In Now
                </button>
              ) : !myTodayAttendance.checkOutAt ? (
                <button
                  type="button"
                  onClick={async () => {
                    if (!currentUser) return;
                    await recordDailyAttendanceCheckOut(currentUser.uid);
                    onToast('Checked out for today');
                  }}
                  className="auzio-btn-secondary"
                >
                  <Clock className="h-4 w-4" /> Check Out
                </button>
              ) : (
                <StatusBadge tone="green">Day Complete</StatusBadge>
              )}
            </div>
          </div>

          <div className="auzio-card overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#F7F8FA] border-b border-[#E5E7EB] text-[12px] font-semibold text-[#6B7280]">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Check In</th>
                  <th className="px-4 py-3">Check Out</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-[14px]">
                {attendanceRecords.slice(0, 50).map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-medium text-[#111827]">{a.employeeName}</td>
                    <td className="px-4 py-3 tabular-nums">{formatDate(a.date)}</td>
                    <td className="px-4 py-3 tabular-nums">
                      {new Date(a.checkInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {a.checkOutAt
                        ? new Date(a.checkOutAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge tone={a.status === 'present' ? 'green' : 'amber'}>
                        {a.status}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* LEAVE TAB (Two-Stage Approval + Calendar) */}
      {activeTab === 'leave' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button type="button" onClick={() => setLeaveDrawerOpen(true)} className="auzio-btn-primary">
              <Calendar className="h-4 w-4" /> Request Leave
            </button>
          </div>
          <div className="auzio-card overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#F7F8FA] border-b border-[#E5E7EB] text-[12px] font-semibold text-[#6B7280]">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Dates</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Approval Stage</th>
                  {canApprove && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-[14px]">
                {leaveRequests.map((lr) => {
                  const emp = activeEmployees.find((e) => e.id === lr.employeeId);
                  return (
                    <tr key={lr.id}>
                      <td className="px-4 py-3 font-medium text-[#111827]">{lr.employeeName}</td>
                      <td className="px-4 py-3 capitalize">{lr.leaveType} ({lr.days}d)</td>
                      <td className="px-4 py-3 tabular-nums">
                        {formatDate(lr.startDate)} – {formatDate(lr.endDate)}
                      </td>
                      <td className="px-4 py-3 text-[#6B7280]">{lr.reason}</td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          tone={
                            lr.status === 'approved'
                              ? 'green'
                              : lr.status === 'rejected'
                                ? 'red'
                                : lr.status === 'team_lead_approved'
                                  ? 'blue'
                                  : 'amber'
                          }
                        >
                          {lr.status.replace(/_/g, ' ')}
                        </StatusBadge>
                      </td>
                      {canApprove && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {lr.status === 'pending' && (
                            <button
                              type="button"
                              onClick={async () => {
                                await updateLeaveRequestStage({
                                  leave: lr,
                                  decision: currentRole === 'team_lead' ? 'team_lead_approved' : 'approved',
                                  employee: emp,
                                  actorRole: currentRole,
                                  actorName: currentUser?.displayName || 'Manager',
                                });
                                onToast('Leave approval updated');
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#16A34A] px-2.5 text-[12px] font-semibold text-white mr-1.5"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {currentRole === 'team_lead' ? 'Team Lead OK' : 'Approve'}
                            </button>
                          )}
                          {lr.status === 'team_lead_approved' && (canEdit || currentRole === 'hr') && (
                            <button
                              type="button"
                              onClick={async () => {
                                await updateLeaveRequestStage({
                                  leave: lr,
                                  decision: 'approved',
                                  employee: emp,
                                  actorRole: currentRole,
                                  actorName: currentUser?.displayName || 'HR',
                                });
                                onToast('HR final leave approval completed');
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#16A34A] px-2.5 text-[12px] font-semibold text-white mr-1.5"
                            >
                              <UserCheck className="h-3.5 w-3.5" /> HR Final Approve
                            </button>
                          )}
                          {(lr.status === 'pending' || lr.status === 'team_lead_approved') && (
                            <button
                              type="button"
                              onClick={async () => {
                                await updateLeaveRequestStage({
                                  leave: lr,
                                  decision: 'rejected',
                                  employee: emp,
                                  actorRole: currentRole,
                                  actorName: currentUser?.displayName || 'HR',
                                });
                                onToast('Leave request rejected');
                              }}
                              className="inline-flex h-8 items-center rounded-lg border border-[#FCA5A5] px-2.5 text-[12px] font-medium text-[#DC2626]"
                            >
                              Reject
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PKR PAYROLL TAB (HR & Owner Only) */}
      {activeTab === 'payroll' && showSalaries && (
        <div className="space-y-4">
          <div className="auzio-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <label className="text-[13px] font-semibold text-[#111827]">Payroll Month:</label>
              <input
                type="month"
                value={payrollMonth}
                onChange={(e) => setPayrollMonth(e.target.value)}
                className="auzio-input w-auto"
              />
            </div>
            <div className="text-[12px] text-[#6B7280] tabular-nums">
              FX Rate Used: 1 USD = PKR {Math.round(fxPkrPerUsd)}
            </div>
          </div>

          <div className="auzio-card overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#F7F8FA] border-b border-[#E5E7EB] text-[12px] font-semibold text-[#6B7280]">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3 text-right">Base Salary (PKR)</th>
                  <th className="px-4 py-3 text-right">Est. Commission (PKR)</th>
                  <th className="px-4 py-3 text-right">Net Pay (PKR)</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-[14px]">
                {activeEmployees
                  .filter((e) => e.status === 'active')
                  .map((emp) => {
                    const priv = hrPrivateMap[emp.id];
                    const basePkr = priv?.baseSalaryPkr ?? emp.baseSalaryPkr ?? 0;
                    const perf = perfByEmp[emp.authUid || emp.id];
                    const commPkr = Math.round(
                      ((perf?.revenueUsd || 0) * ((emp.commissionRatePct || 0) / 100)) * fxPkrPerUsd
                    );
                    const existingRun = payrollRuns.find(
                      (r) => r.employeeId === emp.id && r.month === payrollMonth
                    );
                    return (
                      <tr key={emp.id}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#111827]">{emp.fullName}</div>
                          <div className="text-[12px] text-[#6B7280]">{emp.employeeCode}</div>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">PKR {basePkr.toLocaleString()}</td>
                        <td className="px-4 py-3 text-right tabular-nums">PKR {commPkr.toLocaleString()}</td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">
                          PKR {(basePkr + commPkr).toLocaleString()}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge tone={existingRun ? 'green' : 'neutral'}>
                            {existingRun ? existingRun.status : 'Not Processed'}
                          </StatusBadge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {existingRun ? (
                            <button
                              type="button"
                              onClick={() => setPayslipPreview(existingRun)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E5E7EB] px-2.5 text-[12px] font-medium text-[#111827]"
                            >
                              <Printer className="h-3.5 w-3.5" /> Payslip PDF
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={async () => {
                                await runMonthlyPayrollAndPostExpense({
                                  month: payrollMonth,
                                  employee: emp,
                                  baseSalaryPkr: basePkr,
                                  commissionPkr: commPkr,
                                  deductionsPkr: 0,
                                  fxPkrPerUsd,
                                  postToAccounts: true,
                                  actorRole: currentRole,
                                  actorName: currentUser?.displayName || 'HR',
                                });
                                onToast(`Processed ${payrollMonth} PKR payroll & posted to Accounts`);
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#C8102E] px-3 text-[12px] font-semibold text-white"
                            >
                              <DollarSign className="h-3.5 w-3.5" /> Process & Post
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* EMPLOYEE SELF-SERVICE TAB */}
      {activeTab === 'self' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="auzio-card p-5 space-y-2 md:col-span-2">
            <h3 className="text-[16px] font-semibold text-[#111827]">My Employment Profile</h3>
            <div className="grid grid-cols-2 gap-3 text-[13px] pt-2">
              <div><span className="text-[#6B7280]">Name:</span> <strong>{currentUser?.displayName}</strong></div>
              <div><span className="text-[#6B7280]">Email:</span> <strong>{currentUser?.email}</strong></div>
              <div><span className="text-[#6B7280]">Department:</span> {myEmployee?.department || currentUser?.department || '—'}</div>
              <div><span className="text-[#6B7280]">Role:</span> {ROLE_METADATA[currentRole as PersistedUserRole]?.label || currentRole}</div>
            </div>
          </div>
          <div className="auzio-card p-5 space-y-3">
            <h3 className="text-[16px] font-semibold text-[#111827]">Leave Balances</h3>
            <div className="space-y-1.5 text-[13px] tabular-nums">
              <div className="flex justify-between"><span>Annual Leave:</span> <strong>{myEmployee?.annualLeaveBalance ?? 14} days</strong></div>
              <div className="flex justify-between"><span>Sick Leave:</span> <strong>{myEmployee?.sickLeaveBalance ?? 6} days</strong></div>
              <div className="flex justify-between"><span>Casual Leave:</span> <strong>{myEmployee?.casualLeaveBalance ?? 4} days</strong></div>
            </div>
            <button type="button" onClick={() => setLeaveDrawerOpen(true)} className="auzio-btn-primary w-full">
              Apply for Leave
            </button>
          </div>
        </div>
      )}

      {/* Add/Edit Employee Drawer */}
      <SlideDrawer
        open={empDrawerOpen}
        onClose={() => setEmpDrawerOpen(false)}
        widthClass="max-w-xl"
        title={editingEmp ? `Edit Employee — ${editingEmp.employeeCode}` : 'Add Employee & Create Login'}
        subtitle={
          editingEmp
            ? 'Updating role immediately syncs their access permissions across the app.'
            : 'Creates a real Firebase Auth login, sends password-set email, and adds to Users & Roles.'
        }
        footer={
          <>
            <button type="button" onClick={() => setEmpDrawerOpen(false)} className="auzio-btn-secondary">
              Cancel
            </button>
            <button type="submit" form="hr-emp-form" disabled={savingEmp} className="auzio-btn-primary">
              {savingEmp ? 'Saving...' : editingEmp ? 'Save Employee' : 'Create Employee & Login'}
            </button>
          </>
        }
      >
        <form id="hr-emp-form" onSubmit={handleSaveEmployee} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Full Name *</label>
              <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className="auzio-input" />
              <FieldError error={empErrors.fullName} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Work Email *</label>
              <input
                type="email"
                value={email}
                disabled={Boolean(editingEmp)}
                onChange={(e) => setEmail(e.target.value)}
                className="auzio-input disabled:bg-[#F7F8FA]"
              />
              <FieldError error={empErrors.email} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Phone (+country code) *</label>
              <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+92 300 1234567" className="auzio-input" />
              <FieldError error={empErrors.phone} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Joining Date</label>
              <input type="date" value={joinedDate} onChange={(e) => setJoinedDate(e.target.value)} className="auzio-input" />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Department</label>
              <select value={department} onChange={(e) => setDepartment(e.target.value)} className="auzio-input">
                {COMPANY_DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Position / Title *</label>
              <input type="text" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} className="auzio-input" />
              <FieldError error={empErrors.jobTitle} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">System Role *</label>
              <select value={role} onChange={(e) => setRole(e.target.value as PersistedUserRole)} className="auzio-input">
                {STAFF_ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Reports To (Team Lead)</label>
              <select value={teamLeadUid} onChange={(e) => setTeamLeadUid(e.target.value)} className="auzio-input">
                <option value="">None / Direct to Owner</option>
                {teamLeads.map((t) => (
                  <option key={t.uid} value={t.uid}>{t.displayName} ({t.role})</option>
                ))}
              </select>
            </div>
          </div>

          {showSalaries && (
            <div className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-4 space-y-3">
              <div className="text-[12px] font-semibold text-[#111827]">
                Confidential HR Details (Visible to HR & Owner Only)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] text-[#6B7280] mb-1">CNIC / National ID</label>
                  <input type="text" value={cnic} onChange={(e) => setCnic(e.target.value)} placeholder="35202-1234567-1" className="auzio-input" />
                </div>
                <div>
                  <label className="block text-[12px] text-[#6B7280] mb-1">Monthly Base Salary (PKR)</label>
                  <input type="number" min={0} value={baseSalaryPkr} onChange={(e) => setBaseSalaryPkr(Number(e.target.value))} className="auzio-input tabular-nums" />
                </div>
                <div>
                  <label className="block text-[12px] text-[#6B7280] mb-1">Sales Commission (%)</label>
                  <input type="number" step="0.5" min={0} max={25} value={commissionRatePct} onChange={(e) => setCommissionRatePct(Number(e.target.value))} className="auzio-input tabular-nums" />
                </div>
                <div>
                  <label className="block text-[12px] text-[#6B7280] mb-1">Bank Name</label>
                  <input type="text" value={bankName} onChange={(e) => setBankName(e.target.value)} className="auzio-input" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[12px] text-[#6B7280] mb-1">Bank Account / IBAN</label>
                  <input type="text" value={bankAccountNumber} onChange={(e) => setBankAccountNumber(e.target.value)} className="auzio-input" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[12px] text-[#6B7280] mb-1">Home Address</label>
                  <input type="text" value={homeAddress} onChange={(e) => setHomeAddress(e.target.value)} className="auzio-input" />
                </div>
              </div>
            </div>
          )}
        </form>
      </SlideDrawer>

      {/* Deactivate Employee + Reassignment Modal (Rule 5: Never Delete) */}
      <ConfirmModal
        open={Boolean(deactivateTarget)}
        title={`Deactivate ${deactivateTarget?.fullName || 'Employee'}?`}
        description="This immediately suspends their login while preserving all historical sales, messages, and audit records. Move their leads, customers, and open orders to another rep:"
        confirmLabel="Deactivate & Reassign"
        danger={true}
        busy={deactivating}
        onCancel={() => setDeactivateTarget(null)}
        onConfirm={handleConfirmDeactivate}
      >
        <div>
          <label className="block text-[12px] font-medium text-[#6B7280] mb-1">
            Reassign leads, customers & open orders to:
          </label>
          <select
            value={reassignRepUid}
            onChange={(e) => setReassignRepUid(e.target.value)}
            className="auzio-input"
          >
            <option value="">Leave unassigned (Manager queue)</option>
            {activeReps
              .filter((r) => r.uid !== (deactivateTarget?.authUid || deactivateTarget?.id))
              .map((r) => (
                <option key={r.uid} value={r.uid}>
                  {r.displayName} ({r.email})
                </option>
              ))}
          </select>
        </div>
      </ConfirmModal>

      {/* Leave Request Drawer */}
      <SlideDrawer
        open={leaveDrawerOpen}
        onClose={() => setLeaveDrawerOpen(false)}
        title="Submit Leave Request"
        footer={
          <>
            <button type="button" onClick={() => setLeaveDrawerOpen(false)} className="auzio-btn-secondary">Cancel</button>
            <button type="submit" form="leave-form" className="auzio-btn-primary">Submit Request</button>
          </>
        }
      >
        <form id="leave-form" onSubmit={handleSubmitLeave} className="space-y-4">
          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Leave Type</label>
            <select value={leaveType} onChange={(e) => setLeaveType(e.target.value as 'annual' | 'sick' | 'casual')} className="auzio-input">
              <option value="annual">Annual Leave</option>
              <option value="sick">Sick Leave</option>
              <option value="casual">Casual Leave</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] text-[#6B7280] mb-1">Start Date</label>
              <input type="date" value={leaveStart} onChange={(e) => setLeaveStart(e.target.value)} className="auzio-input" required />
            </div>
            <div>
              <label className="block text-[12px] text-[#6B7280] mb-1">End Date</label>
              <input type="date" value={leaveEnd} onChange={(e) => setLeaveEnd(e.target.value)} className="auzio-input" required />
            </div>
          </div>
          <div>
            <label className="block text-[12px] text-[#6B7280] mb-1">Reason *</label>
            <textarea rows={3} value={leaveReason} onChange={(e) => setLeaveReason(e.target.value)} className="w-full rounded-lg border border-[#E5E7EB] p-3 text-[14px]" required />
          </div>
        </form>
      </SlideDrawer>

      {/* Printable Payslip Drawer */}
      <SlideDrawer
        open={Boolean(payslipPreview)}
        onClose={() => setPayslipPreview(null)}
        title={payslipPreview ? `Payslip — ${payslipPreview.month}` : 'Payslip'}
        footer={
          <button type="button" onClick={() => window.print()} className="auzio-btn-primary">
            <Printer className="h-4 w-4" /> Print Payslip PDF
          </button>
        }
      >
        {payslipPreview && (
          <div className="print-only-container space-y-4 text-[14px]">
            <div className="border-b border-[#E5E7EB] pb-3">
              <div className="text-[18px] font-bold text-[#0B1B33]">Auzio Traders — Monthly Payslip</div>
              <div className="text-[12px] text-[#6B7280]">Period: {payslipPreview.month}</div>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between"><span>Employee:</span> <strong>{payslipPreview.employeeName} ({payslipPreview.employeeCode})</strong></div>
              <div className="flex justify-between"><span>Base Salary:</span> <span className="tabular-nums">PKR {payslipPreview.baseSalaryPkr.toLocaleString()}</span></div>
              <div className="flex justify-between"><span>Sales Commission:</span> <span className="tabular-nums">PKR {payslipPreview.commissionPkr.toLocaleString()}</span></div>
              <div className="flex justify-between"><span>Deductions:</span> <span className="tabular-nums">PKR {payslipPreview.deductionsPkr.toLocaleString()}</span></div>
              <div className="flex justify-between border-t border-[#E5E7EB] pt-2 text-[16px] font-bold">
                <span>Net Payable (PKR):</span>
                <span className="tabular-nums text-[#16A34A]">PKR {payslipPreview.netPayPkr.toLocaleString()}</span>
              </div>
            </div>
          </div>
        )}
      </SlideDrawer>
    </div>
  );
}
