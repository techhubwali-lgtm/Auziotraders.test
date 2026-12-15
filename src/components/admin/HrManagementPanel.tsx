import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  DollarSign,
  Edit3,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Users,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { canViewHrSalaries, isManagerPlusRole, isStaffRole, isSuperAdminRole } from '../../data/permissions';
import { saveHrLeaveRequest } from '../../services/firestoreService';
import {
  createEmployeeWithRealLogin,
  deactivateEmployeeAndReassign,
  findMatchingHrEmployeeForUser,
  generateNextEmployeeCode,
  isStaffUserAccount,
  normalizeStrictHrDepartment,
  permanentlyDeleteEmployeeAndRevokeAccess,
  recordDailyAttendanceCheckIn,
  recordDailyAttendanceCheckOut,
  resolveJobTitleForStaffRole,
  runMonthlyPayrollAndPostExpense,
  syncStaffFromUsersToHr,
  updateEmployeeAndSyncRole,
  updateLeaveRequestStage,
  updatePayrollRunCommission,
  zeroAllEmployeeCommissions,
} from '../../services/enterpriseService';
import {
  ConfirmModal,
  EmptyState,
  FieldError,
  SlideDrawer,
  StatusBadge,
} from '../ui/DesignSystem';
import { HrEmployeeProfileDrawer } from './HrEmployeeProfileDrawer';
import {
  formatDate,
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

const STRICT_DEPARTMENTS = [
  'Sales',
  'Operations & Logistics',
  'Finance',
  'Management',
  'HR',
] as const;

type StrictDepartment = (typeof STRICT_DEPARTMENTS)[number];

interface StrictRoleOption {
  label: string;
  role: PersistedUserRole;
  defaultDepartment: StrictDepartment;
  defaultCommissionPkr: number;
}

const STRICT_ROLE_OPTIONS: StrictRoleOption[] = [
  { label: 'Sales Executive', role: 'sales', defaultDepartment: 'Sales', defaultCommissionPkr: 0 },
  { label: 'Sales Team Lead', role: 'team_lead', defaultDepartment: 'Sales', defaultCommissionPkr: 0 },
  { label: 'Senior Sales Manager', role: 'sales_manager', defaultDepartment: 'Sales', defaultCommissionPkr: 0 },
  { label: 'Operations & Logistics', role: 'operations', defaultDepartment: 'Operations & Logistics', defaultCommissionPkr: 0 },
  { label: 'Accountant', role: 'accounts', defaultDepartment: 'Finance', defaultCommissionPkr: 0 },
  { label: 'Human Resources', role: 'hr', defaultDepartment: 'HR', defaultCommissionPkr: 0 },
  { label: 'Management', role: 'management', defaultDepartment: 'Management', defaultCommissionPkr: 0 },
  { label: 'Super Admin', role: 'admin', defaultDepartment: 'Management', defaultCommissionPkr: 0 },
];

const COMMISSION_TIER_OPTIONS = [
  'Standard',
  'Silver',
  'Gold',
  'Platinum',
  'Team Lead Override',
  'Fixed Salary Only',
] as const;

const STRICT_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

function normalizeStrictDepartment(raw?: string): StrictDepartment {
  const s = (raw || '').trim().toLowerCase();
  if (s === 'sales' || s.includes('sales')) return 'Sales';
  if (s.includes('operation') || s.includes('logistic')) return 'Operations & Logistics';
  if (s.includes('finance') || s.includes('account')) return 'Finance';
  if (s === 'hr' || s.includes('human resource')) return 'HR';
  if (s.includes('manage') || s.includes('executive') || s.includes('admin')) return 'Management';
  return 'Sales';
}

function resolveStrictRoleOption(role?: PersistedUserRole, jobTitle?: string): StrictRoleOption {
  const titleLower = (jobTitle || '').trim().toLowerCase();
  const exactByLabel = STRICT_ROLE_OPTIONS.find((o) => o.label.toLowerCase() === titleLower);
  if (exactByLabel) return exactByLabel;

  switch (role) {
    case 'sales':
      return STRICT_ROLE_OPTIONS[0];
    case 'team_lead':
      return STRICT_ROLE_OPTIONS[1];
    case 'sales_manager':
      return STRICT_ROLE_OPTIONS[2];
    case 'operations':
      return STRICT_ROLE_OPTIONS[3];
    case 'accounts':
      return STRICT_ROLE_OPTIONS[4];
    case 'hr':
      return STRICT_ROLE_OPTIONS[5];
    case 'management':
    case 'manager':
      return STRICT_ROLE_OPTIONS[6];
    case 'admin':
    case 'owner':
    case 'sub_admin':
      return STRICT_ROLE_OPTIONS[7];
    default:
      return STRICT_ROLE_OPTIONS[0];
  }
}

function getEmployeeDisplayRole(emp: HrEmployee): string {
  const matched = STRICT_ROLE_OPTIONS.find(
    (o) =>
      (emp.role && o.role === emp.role) ||
      o.label.toLowerCase() === (emp.jobTitle || '').trim().toLowerCase()
  );
  if (matched) return matched.label;
  if (emp.role) return resolveJobTitleForStaffRole(emp.role);
  return emp.jobTitle || 'Sales Executive';
}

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
  const showSalaries = canViewHrSalaries(currentRole, currentUser);
  const isSuperAdmin = isSuperAdminRole(currentRole, currentUser);
  const canEditHr = canEdit || isSuperAdmin;
  const canZeroAllCommissions =
    isSuperAdmin || isManagerPlusRole(currentRole) || currentRole === 'hr';
  const canManageCommissions = canEditHr || canZeroAllCommissions;
  const isSelfOnly = !canEdit && !canApprove && !canZeroAllCommissions;

  const [activeTab, setActiveTab] = useState<'directory' | 'attendance' | 'leave' | 'payroll' | 'self'>(
    isSelfOnly ? 'self' : 'directory'
  );

  // Search & Filters
  const [search, setSearch] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Optimistic removal tracking for instant UI update on permanent delete
  const [deletedEmployeeIds, setDeletedEmployeeIds] = useState<Set<string>>(() => new Set());

  // Slide-Over Profile Drawer
  const [profileEmpId, setProfileEmpId] = useState<string | null>(null);

  // Add / Edit Employee Drawer
  const [empDrawerOpen, setEmpDrawerOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<HrEmployee | null>(null);
  const [employeeCodeInput, setEmployeeCodeInput] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('+92');
  const [cnic, setCnic] = useState('');
  const [homeAddress, setHomeAddress] = useState('');
  const [joinedDate, setJoinedDate] = useState(new Date().toISOString().slice(0, 10));
  const [department, setDepartment] = useState<StrictDepartment>('Sales');
  const [selectedRoleLabel, setSelectedRoleLabel] = useState<string>('Sales Executive');
  const [teamLeadUid, setTeamLeadUid] = useState('');
  const [baseSalaryInput, setBaseSalaryInput] = useState<string>('120000');
  const [commissionTier, setCommissionTier] = useState<string>('Standard');
  const [perVehicleCommissionInput, setPerVehicleCommissionInput] = useState<string>('0');
  const [commissionEarnedOverrideInput, setCommissionEarnedOverrideInput] = useState<string>('0');
  const [commissionRatePctInput, setCommissionRatePctInput] = useState<string>('0');
  const [empStatus, setEmpStatus] = useState<HrEmployee['status']>('active');
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [empErrors, setEmpErrors] = useState<Record<string, string>>({});
  const [savingEmp, setSavingEmp] = useState(false);
  const [syncingStaff, setSyncingStaff] = useState(false);

  // Bulk Zero All Commissions Modal
  const [zeroCommModalOpen, setZeroCommModalOpen] = useState(false);
  const [zeroingCommissions, setZeroingCommissions] = useState(false);

  // Deactivate + Reassignment Modal
  const [deactivateTarget, setDeactivateTarget] = useState<HrEmployee | null>(null);
  const [reassignRepUid, setReassignRepUid] = useState('');
  const [deactivating, setDeactivating] = useState(false);

  // Permanent Delete Modal (Super Admin Only)
  const [deleteTarget, setDeleteTarget] = useState<HrEmployee | null>(null);
  const [deletingEmp, setDeletingEmp] = useState(false);

  // One-click dummy test data cleanup
  const [cleaningTestData, setCleaningTestData] = useState(false);

  // Leave request drawer
  const [leaveDrawerOpen, setLeaveDrawerOpen] = useState(false);
  const [leaveType, setLeaveType] = useState<'annual' | 'sick' | 'casual'>('annual');
  const [leaveStart, setLeaveStart] = useState(new Date().toISOString().slice(0, 10));
  const [leaveEnd, setLeaveEnd] = useState(new Date().toISOString().slice(0, 10));
  const [leaveReason, setLeaveReason] = useState('');

  // Payroll state & editable commission overrides
  const [payrollMonth, setPayrollMonth] = useState(new Date().toISOString().slice(0, 7));
  const [payslipPreview, setPayslipPreview] = useState<HrPayrollRun | null>(null);
  const [payrollCommissionDrafts, setPayrollCommissionDrafts] = useState<Record<string, string>>({});
  const [editingPayrollRunId, setEditingPayrollRunId] = useState<string | null>(null);
  const [editingPayrollCommValue, setEditingPayrollCommValue] = useState<string>('');
  const [savingPayrollComm, setSavingPayrollComm] = useState(false);

  const fxPkrPerUsd = rates.PKR && rates.PKR > 0 ? rates.PKR : 278;

  const isProtectedEmployee = (emp: HrEmployee) => {
    const lowerEmail = (emp.email || '').trim().toLowerCase();
    return (
      lowerEmail === 'techhub.wali@gmail.com' ||
      (currentUser?.uid ? emp.authUid === currentUser.uid || emp.id === currentUser.uid : false)
    );
  };

  // Automatic Staff Sync: merge Firestore hrEmployees with all active staff accounts from Users & Roles (excluding customer/dealer)
  const { visibleRoster, unsyncedUserIds } = useMemo(() => {
    const unsynced = new Set<string>();
    const usersByUid = new Map<string, UserProfile>();
    const usersByEmail = new Map<string, UserProfile>();
    for (const u of users) {
      usersByUid.set(u.uid, u);
      const lower = (u.email || '').trim().toLowerCase();
      if (lower) usersByEmail.set(lower, u);
    }

    const merged: HrEmployee[] = [];
    for (const emp of employees) {
      if (deletedEmployeeIds.has(emp.id)) continue;
      const lowerEmail = (emp.email || '').trim().toLowerCase();
      const linkedUser =
        (emp.authUid ? usersByUid.get(emp.authUid) : undefined) ||
        usersByUid.get(emp.id) ||
        (lowerEmail ? usersByEmail.get(lowerEmail) : undefined);

      // If user was demoted to Buyer/Customer or Trade Dealer, exclude from HR staff directory
      if (linkedUser && !isStaffRole(linkedUser.role)) continue;

      if (linkedUser) {
        const syncedRole = linkedUser.role;
        const syncedStatus: HrEmployee['status'] =
          linkedUser.accountStatus === 'suspended'
            ? 'inactive'
            : emp.status === 'on_leave'
              ? 'on_leave'
              : emp.status || 'active';
        merged.push({
          ...emp,
          authUid: linkedUser.uid,
          fullName: emp.fullName || linkedUser.displayName || linkedUser.email,
          role: syncedRole,
          department: normalizeStrictHrDepartment(emp.department || linkedUser.department, syncedRole),
          jobTitle:
            emp.role !== syncedRole
              ? resolveJobTitleForStaffRole(syncedRole)
              : emp.jobTitle || resolveJobTitleForStaffRole(syncedRole),
          teamLeadUid: emp.teamLeadUid || linkedUser.teamLeadUid || '',
          teamLeadName: emp.teamLeadName || linkedUser.reportingManagerName || '',
          status: syncedStatus,
        });
      } else {
        merged.push(emp);
      }
    }

    // Automatically include all active staff users from Users & Roles who don't yet have an hrEmployees doc
    const todayStr = new Date().toISOString().slice(0, 10);
    for (const u of users) {
      if (!isStaffUserAccount(u) || deletedEmployeeIds.has(u.uid)) continue;
      const existing = findMatchingHrEmployeeForUser(u, merged);
      if (existing) continue;

      const strictDept = normalizeStrictHrDepartment(u.department, u.role);
      const derivedTitle = resolveJobTitleForStaffRole(u.role);
      const code =
        (u.employeeCode || '').trim() && /^EMP-\d{3,}$/i.test((u.employeeCode || '').trim())
          ? (u.employeeCode || '').trim().toUpperCase()
          : generateNextEmployeeCode(merged);
      const joined =
        typeof u.createdAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(u.createdAt)
          ? u.createdAt.slice(0, 10)
          : todayStr;

      unsynced.add(u.uid);
      merged.push({
        id: u.uid,
        authUid: u.uid,
        employeeCode: code,
        fullName: (u.displayName || u.email.split('@')[0] || 'Staff Member').trim(),
        email: u.email.trim().toLowerCase(),
        phone: (u.phone || '').trim(),
        department: strictDept,
        jobTitle: derivedTitle,
        role: u.role,
        teamLeadUid: u.teamLeadUid || '',
        teamLeadName: u.reportingManagerName || '',
        status: u.accountStatus === 'suspended' ? 'inactive' : 'active',
        baseSalaryUsd: 0,
        baseSalaryPkr: 0,
        commissionRatePct: 0,
        commissionTier: 'Standard',
        perVehicleCommissionPkr: 0,
        commissionPerVehicle: 0,
        commissionEarnedPkr: 0,
        commissionEarned: 0,
        attendanceDaysThisMonth: 0,
        leaveDaysRemaining: 24,
        annualLeaveBalance: 14,
        sickLeaveBalance: 6,
        casualLeaveBalance: 4,
        performanceRating: 0,
        joinedDate: joined,
        notes: '',
        archived: u.accountStatus === 'suspended',
      });
    }

    return { visibleRoster: merged, unsyncedUserIds: unsynced };
  }, [employees, users, deletedEmployeeIds]);

  const activeOnlyEmployees = useMemo(
    () => visibleRoster.filter((e) => e.status !== 'inactive' && !e.archived),
    [visibleRoster]
  );

  const nextAutoEmployeeCode = useMemo(
    () => generateNextEmployeeCode(visibleRoster),
    [visibleRoster]
  );

  const myEmployee = useMemo(
    () =>
      visibleRoster.find(
        (e) =>
          e.authUid === currentUser?.uid ||
          e.email.toLowerCase() === (currentUser?.email || '').toLowerCase()
      ) || null,
    [visibleRoster, currentUser]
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

  // Real performance metrics from orders (orders closed + revenue + earned PKR commission)
  const perfByEmpId = useMemo(() => {
    const map: Record<string, { ordersCount: number; revenueUsd: number }> = {};
    for (const emp of visibleRoster) {
      const uid = emp.authUid || emp.id;
      const lowerName = emp.fullName.trim().toLowerCase();
      let ordersCount = 0;
      let revenueUsd = 0;
      for (const o of orders) {
        if (o.archived) continue;
        if (
          o.assignedRepUid === uid ||
          o.assignedRepUid === emp.id ||
          (o.assignedRepName && o.assignedRepName.trim().toLowerCase() === lowerName)
        ) {
          ordersCount++;
          revenueUsd += o.totalCifUsd || 0;
        }
      }
      map[emp.id] = { ordersCount, revenueUsd };
    }
    return map;
  }, [orders, visibleRoster]);

  // 4-Card HR Summary KPI Metrics
  const kpiSummary = useMemo(() => {
    const activeCount = activeOnlyEmployees.length;
    const deactivatedCount = visibleRoster.length - activeCount;

    const presentTodayUids = new Set(
      attendanceRecords
        .filter((a) => a.date === todayKey && (a.status === 'present' || a.status === 'late'))
        .map((a) => a.employeeUid || a.employeeId)
    );
    const presentTodayCount = presentTodayUids.size;

    const pendingLeavesCount = leaveRequests.filter(
      (l) => l.status === 'pending' || l.status === 'team_lead_approved'
    ).length;

    const monthlyBasePayrollPkr = activeOnlyEmployees.reduce((sum, emp) => {
      const priv = hrPrivateMap[emp.id];
      const sal = priv?.baseSalaryPkr ?? emp.baseSalaryPkr ?? 0;
      return sum + (Number.isFinite(sal) ? sal : 0);
    }, 0);

    return {
      activeCount,
      deactivatedCount,
      presentTodayCount,
      pendingLeavesCount,
      monthlyBasePayrollPkr,
    };
  }, [activeOnlyEmployees, visibleRoster, attendanceRecords, todayKey, leaveRequests, hrPrivateMap]);

  // Detect dummy test entries (Fawad / EMP-884, or Banjay needing EMP-001 & Sales Executive fix)
  const detectedTestCleanup = useMemo(() => {
    const fawadEntry = visibleRoster.find(
      (e) =>
        e.fullName.trim().toLowerCase().includes('fawad') ||
        (e.employeeCode || '').trim().toUpperCase() === 'EMP-884'
    );
    const banjayEntry = visibleRoster.find((e) =>
      e.fullName.trim().toLowerCase().includes('banjay')
    );
    const banjayNeedsFix = Boolean(
      banjayEntry &&
        (banjayEntry.employeeCode !== 'EMP-001' ||
          banjayEntry.role !== 'sales' ||
          banjayEntry.jobTitle !== 'Sales Executive' ||
          normalizeStrictDepartment(banjayEntry.department) !== 'Sales')
    );
    return {
      fawadEntry: fawadEntry || null,
      banjayEntry: banjayNeedsFix ? banjayEntry || null : null,
      hasIssues: Boolean(fawadEntry || banjayNeedsFix),
    };
  }, [visibleRoster]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleRoster.filter((e) => {
      const normalizedDept = normalizeStrictDepartment(e.department);
      const isDeactivated = e.status === 'inactive' || Boolean(e.archived);

      if (departmentFilter !== 'all' && normalizedDept !== departmentFilter) {
        return false;
      }
      if (statusFilter === 'active' && isDeactivated) {
        return false;
      }
      if (statusFilter === 'inactive' && !isDeactivated) {
        return false;
      }
      if (!q) return true;
      const roleLabel = getEmployeeDisplayRole(e).toLowerCase();
      return (
        e.fullName.toLowerCase().includes(q) ||
        e.employeeCode.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q) ||
        normalizedDept.toLowerCase().includes(q) ||
        roleLabel.includes(q)
      );
    });
  }, [visibleRoster, search, departmentFilter, statusFilter]);

  const hasActiveFilters =
    search.trim() !== '' || departmentFilter !== 'all' || statusFilter !== 'all';

  const resetFilters = () => {
    setSearch('');
    setDepartmentFilter('all');
    setStatusFilter('all');
  };

  const selectedProfileEmp = useMemo(
    () => visibleRoster.find((e) => e.id === profileEmpId) || null,
    [visibleRoster, profileEmpId]
  );

  const handleSyncStaffFromUsers = async () => {
    setSyncingStaff(true);
    try {
      const res = await syncStaffFromUsersToHr({
        users,
        existingEmployees: employees,
        actorRole: currentRole,
        actorName: currentUser?.displayName || 'HR',
      });
      if (res.createdCount === 0 && res.updatedCount === 0) {
        onToast('All staff members from Users & Roles are already synced in Human Resources.');
      } else {
        onToast(
          `Synced staff from Users & Roles: ${res.createdCount} added, ${res.updatedCount} updated.`
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to sync staff from Users & Roles.');
    } finally {
      setSyncingStaff(false);
    }
  };

  const openAddEmployee = () => {
    setEditingEmp(null);
    setEmployeeCodeInput(nextAutoEmployeeCode);
    setFullName('');
    setEmail('');
    setPhone('+92');
    setCnic('');
    setHomeAddress('');
    setJoinedDate(new Date().toISOString().slice(0, 10));
    setDepartment('Sales');
    setSelectedRoleLabel('Sales Executive');
    setTeamLeadUid('');
    setBaseSalaryInput('120000');
    setCommissionTier('Standard');
    setPerVehicleCommissionInput('0');
    setCommissionEarnedOverrideInput('0');
    setCommissionRatePctInput('0');
    setEmpStatus('active');
    setBankName('');
    setBankAccountNumber('');
    setEmpErrors({});
    setEmpDrawerOpen(true);
  };

  const openEditEmployee = (emp: HrEmployee) => {
    const priv = hrPrivateMap[emp.id];
    const strictRole = resolveStrictRoleOption(emp.role, emp.jobTitle);
    const salPkr =
      priv?.baseSalaryPkr ??
      emp.baseSalaryPkr ??
      Math.round((emp.baseSalaryUsd || 0) * fxPkrPerUsd);

    setEditingEmp(emp);
    setEmployeeCodeInput(emp.employeeCode || nextAutoEmployeeCode);
    setFullName(emp.fullName);
    setEmail(emp.email);
    setPhone(emp.phone || '');
    setCnic(priv?.cnic || '');
    setHomeAddress(priv?.homeAddress || '');
    setJoinedDate(emp.joinedDate || new Date().toISOString().slice(0, 10));
    setDepartment(normalizeStrictDepartment(emp.department));
    setSelectedRoleLabel(strictRole.label);
    setTeamLeadUid(emp.teamLeadUid || '');
    setBaseSalaryInput(String(Math.max(0, Math.round(salPkr))));
    setCommissionTier(emp.commissionTier || 'Standard');
    setPerVehicleCommissionInput(
      String(Math.max(0, Math.round(emp.perVehicleCommissionPkr ?? emp.commissionPerVehicle ?? 0)))
    );
    setCommissionEarnedOverrideInput(
      String(Math.max(0, Math.round(emp.commissionEarnedPkr ?? emp.commissionEarned ?? 0)))
    );
    setCommissionRatePctInput(String(Math.max(0, Number(emp.commissionRatePct ?? 0))));
    setEmpStatus(emp.status || 'active');
    setBankName(priv?.bankName || '');
    setBankAccountNumber(priv?.iban || priv?.bankAccountNumber || '');
    setEmpErrors({});
    setEmpDrawerOpen(true);
  };

  const handleConfirmZeroAllCommissions = async () => {
    setZeroingCommissions(true);
    try {
      const res = await zeroAllEmployeeCommissions({
        actorRole: currentRole,
        actorName: currentUser?.displayName || 'HR',
      });
      setPayrollCommissionDrafts({});
      setZeroCommModalOpen(false);
      onToast(
        `Reset commissions to PKR 0 across ${res.updatedCount} employee record(s). Base salaries and closed order counts remain unchanged.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to reset employee commissions.');
    } finally {
      setZeroingCommissions(false);
    }
  };

  const handleRoleDropdownChange = (label: string) => {
    setSelectedRoleLabel(label);
    const opt = STRICT_ROLE_OPTIONS.find((o) => o.label === label);
    if (opt && !editingEmp) {
      setDepartment(opt.defaultDepartment);
      setPerVehicleCommissionInput(String(opt.defaultCommissionPkr));
    }
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedCode = employeeCodeInput.trim().toUpperCase();
    const trimmedPhone = phone.trim();

    if (trimmedName.length < 2) {
      errs.fullName = 'Full name is required (min 2 characters).';
    }
    if (!STRICT_EMAIL_REGEX.test(trimmedEmail)) {
      errs.email = 'Enter a valid email address (name@domain.com).';
    } else if (
      visibleRoster.some(
        (emp) =>
          emp.id !== editingEmp?.id &&
          emp.email.trim().toLowerCase() === trimmedEmail
      )
    ) {
      errs.email = 'Another employee already uses this email address.';
    }
    if (!editingEmp) {
      if (!isValidIntlPhone(trimmedPhone)) {
        errs.phone = 'Enter phone with +country code (e.g. +92 300 1234567).';
      }
    } else if (trimmedPhone && trimmedPhone !== '+92' && !isValidIntlPhone(trimmedPhone)) {
      errs.phone = 'Enter phone with +country code (e.g. +92 300 1234567) or leave blank.';
    }
    if (!STRICT_DEPARTMENTS.includes(department)) {
      errs.department = 'Select a valid department.';
    }
    const roleOption = STRICT_ROLE_OPTIONS.find((o) => o.label === selectedRoleLabel);
    if (!roleOption) {
      errs.role = 'Select a valid role.';
    }
    if (canEditHr) {
      if (!/^[A-Z0-9][A-Z0-9_-]{1,31}$/i.test(trimmedCode)) {
        errs.employeeCode = 'Enter a valid Employee Number (e.g. EMP-001 or EMP-2026-001).';
      } else if (
        visibleRoster.some(
          (emp) =>
            emp.id !== editingEmp?.id &&
            (emp.employeeCode || '').trim().toUpperCase() === trimmedCode
        )
      ) {
        errs.employeeCode = 'Another employee already has this Employee Number.';
      }
    }

    const parsedSalary = Number(baseSalaryInput || 0);
    const parsedCommission = Number(perVehicleCommissionInput || 0);
    const parsedEarnedOverride = Number(commissionEarnedOverrideInput || 0);
    const parsedCommissionPct = Number(commissionRatePctInput || 0);

    if (showSalaries) {
      if (!Number.isFinite(parsedSalary) || parsedSalary < 0) {
        errs.baseSalaryPkr = 'Enter a valid numeric Base Salary (PKR) (0 or higher).';
      }
      if (!Number.isFinite(parsedCommission) || parsedCommission < 0) {
        errs.perVehicleCommissionPkr =
          'Enter a valid numeric Commission Per Vehicle (PKR) (0 or higher).';
      }
      if (!Number.isFinite(parsedEarnedOverride) || parsedEarnedOverride < 0) {
        errs.commissionEarnedPkr =
          'Enter a valid numeric Earned Commission Override (PKR) (0 or higher).';
      }
      if (!Number.isFinite(parsedCommissionPct) || parsedCommissionPct < 0 || parsedCommissionPct > 50) {
        errs.commissionRatePct = 'Enter a commission percentage between 0 and 50.';
      }
    }

    setEmpErrors(errs);
    if (Object.keys(errs).length > 0 || !roleOption) return;

    const lead = teamLeads.find((t) => t.uid === teamLeadUid);
    const safeSalaryPkr = Math.max(0, Math.round(Number.isFinite(parsedSalary) ? parsedSalary : 0));
    const safeCommissionPkr = Math.max(
      0,
      Math.round(Number.isFinite(parsedCommission) ? parsedCommission : 0)
    );
    const safeEarnedOverridePkr = Math.max(
      0,
      Math.round(Number.isFinite(parsedEarnedOverride) ? parsedEarnedOverride : 0)
    );
    const safeCommissionPct = Math.max(
      0,
      Math.min(50, Number.isFinite(parsedCommissionPct) ? parsedCommissionPct : 0)
    );
    const cleanPhone = trimmedPhone === '+92' ? '' : trimmedPhone;

    setSavingEmp(true);
    try {
      if (editingEmp) {
        await updateEmployeeAndSyncRole({
          employee: editingEmp,
          updates: {
            ...(canEditHr
              ? {
                  employeeCode: trimmedCode,
                  email: trimmedEmail,
                  fullName: trimmedName,
                  phone: cleanPhone,
                  department,
                  jobTitle: roleOption.label,
                  role: roleOption.role,
                  status: empStatus,
                  teamLeadUid: lead?.uid || '',
                  teamLeadName: lead?.displayName || '',
                  joinedDate,
                }
              : {}),
            ...(showSalaries
              ? {
                  baseSalaryPkr: safeSalaryPkr,
                  baseSalaryUsd: Math.round(safeSalaryPkr / fxPkrPerUsd),
                  commissionTier,
                  perVehicleCommissionPkr: safeCommissionPkr,
                  commissionPerVehicle: safeCommissionPkr,
                  commissionEarnedPkr: safeEarnedOverridePkr,
                  commissionEarned: safeEarnedOverridePkr,
                  commissionRatePct: safeCommissionPct,
                }
              : {}),
          },
          privateUpdates: showSalaries
            ? {
                cnic: cnic.trim(),
                homeAddress: homeAddress.trim(),
                baseSalaryPkr: safeSalaryPkr,
                bankName: bankName.trim(),
                bankAccountNumber: bankAccountNumber.trim(),
                iban: bankAccountNumber.trim(),
              }
            : undefined,
          actorRole: currentRole,
          actorName: currentUser?.displayName || 'HR',
        });
        onToast(`Updated ${trimmedName} (${trimmedCode}) — HR details & commissions saved`);
      } else {
        const res = await createEmployeeWithRealLogin({
          existingEmployees: visibleRoster,
          existingUsers: users,
          employeeCode: trimmedCode || nextAutoEmployeeCode,
          fullName: trimmedName,
          email: trimmedEmail,
          phone: cleanPhone,
          cnic,
          homeAddress,
          joinedDate,
          department,
          jobTitle: roleOption.label,
          role: roleOption.role,
          status: empStatus,
          teamLeadUid: lead?.uid || '',
          teamLeadName: lead?.displayName || '',
          baseSalaryPkr: safeSalaryPkr,
          fxPkrPerUsd,
          commissionRatePct: safeCommissionPct,
          commissionTier,
          perVehicleCommissionPkr: safeCommissionPkr,
          commissionEarnedPkr: safeEarnedOverridePkr,
          bankName,
          bankAccountNumber,
          iban: bankAccountNumber,
          actorRole: currentRole,
          actorName: currentUser?.displayName || 'HR',
        });
        onToast(
          `Created ${res.employeeCode} (${trimmedName}) & synced with Users & Roles${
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
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to deactivate employee.');
    } finally {
      setDeactivating(false);
    }
  };

  const handleReactivateEmployee = async (emp: HrEmployee) => {
    try {
      await updateEmployeeAndSyncRole({
        employee: emp,
        updates: { status: 'active', archived: false },
        actorRole: currentRole,
        actorName: currentUser?.displayName || 'HR',
      });
      onToast(`Reactivated ${emp.fullName} — portal login restored`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to reactivate employee.');
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!deleteTarget || !isSuperAdmin) return;
    const target = deleteTarget;
    setDeletingEmp(true);
    // Optimistically remove from table state immediately
    setDeletedEmployeeIds((prev) => {
      const next = new Set(prev);
      next.add(target.id);
      return next;
    });
    if (profileEmpId === target.id) setProfileEmpId(null);
    if (editingEmp?.id === target.id) setEmpDrawerOpen(false);

    try {
      const res = await permanentlyDeleteEmployeeAndRevokeAccess({
        employee: target,
        users,
        orders,
        actorRole: currentRole,
        actorName: currentUser?.displayName || 'Super Admin',
      });
      setDeleteTarget(null);
      onToast(
        `Permanently deleted ${target.fullName} (${target.employeeCode}) & revoked login access.${
          res.preservedOrdersCount > 0
            ? ` ${res.preservedOrdersCount} historical order(s) preserved under 'Former Employee'.`
            : ''
        }`
      );
    } catch (err) {
      // Roll back optimistic state if Firestore rejected the delete
      setDeletedEmployeeIds((prev) => {
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
      onToast(err instanceof Error ? err.message : 'Failed to permanently delete employee.');
    } finally {
      setDeletingEmp(false);
    }
  };

  const handleOneClickTestDataCleanup = async () => {
    if (!isSuperAdmin || !detectedTestCleanup.hasIssues) return;
    setCleaningTestData(true);
    try {
      const actions: string[] = [];
      if (detectedTestCleanup.fawadEntry && !isProtectedEmployee(detectedTestCleanup.fawadEntry)) {
        const target = detectedTestCleanup.fawadEntry;
        setDeletedEmployeeIds((prev) => {
          const next = new Set(prev);
          next.add(target.id);
          return next;
        });
        await permanentlyDeleteEmployeeAndRevokeAccess({
          employee: target,
          users,
          orders,
          actorRole: currentRole,
          actorName: currentUser?.displayName || 'Super Admin',
        });
        actions.push(`deleted ${target.fullName} (${target.employeeCode})`);
      }
      if (detectedTestCleanup.banjayEntry) {
        const banjay = detectedTestCleanup.banjayEntry;
        await updateEmployeeAndSyncRole({
          employee: banjay,
          updates: {
            employeeCode: 'EMP-001',
            role: 'sales',
            jobTitle: 'Sales Executive',
            department: 'Sales',
          },
          actorRole: currentRole,
          actorName: currentUser?.displayName || 'Super Admin',
        });
        actions.push(`updated ${banjay.fullName} to EMP-001 (Sales Executive)`);
      }
      onToast(`HR cleanup complete: ${actions.join(' & ')}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to complete test data cleanup.');
    } finally {
      setCleaningTestData(false);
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
      department: myEmployee?.department || currentUser.department || 'Sales',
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
    const runningEmployees = [...visibleRoster];
    for (const r of rows.slice(0, 25)) {
      if (!r.email || !STRICT_EMAIL_REGEX.test(r.email.trim()) || !r.full_name) continue;
      const strictRole = resolveStrictRoleOption(r.role as PersistedUserRole, r.position);
      const strictDept = normalizeStrictDepartment(r.department || strictRole.defaultDepartment);
      const nextCode = generateNextEmployeeCode(runningEmployees);
      try {
        const res = await createEmployeeWithRealLogin({
          existingEmployees: runningEmployees,
          employeeCode: nextCode,
          fullName: r.full_name,
          email: r.email,
          phone: r.phone || '+923000000000',
          cnic: r.cnic || '',
          homeAddress: r.address || '',
          joinedDate: r.joined_date || new Date().toISOString().slice(0, 10),
          department: strictDept,
          jobTitle: strictRole.label,
          role: strictRole.role,
          baseSalaryPkr: Math.max(1, Number(r.salary_pkr || 100000)),
          fxPkrPerUsd,
          perVehicleCommissionPkr: Math.max(0, Number(r.commission_pkr || 0)),
          commissionEarnedPkr: 0,
          actorRole: currentRole,
          actorName: currentUser?.displayName || 'HR',
        });
        runningEmployees.push({
          id: res.employeeId,
          employeeCode: res.employeeCode,
          fullName: r.full_name,
          email: r.email,
          phone: r.phone || '+923000000000',
          department: strictDept,
          jobTitle: strictRole.label,
          role: strictRole.role,
          status: 'active',
          baseSalaryUsd: 0,
          commissionRatePct: 0,
          attendanceDaysThisMonth: 0,
          leaveDaysRemaining: 24,
          performanceRating: 0,
          joinedDate: r.joined_date || todayKey,
          notes: '',
        });
        created++;
      } catch {
        // skip duplicate/invalid
      }
    }
    onToast(`Imported ${created} employee(s) with logins from CSV`);
  };

  const deleteTargetLinkedOrdersCount = deleteTarget
    ? perfByEmpId[deleteTarget.id]?.ordersCount ?? 0
    : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold text-[#0F172A]">Human Resources</h1>
          <p className="text-[14px] text-[#64748B]">
            Staff onboarding with automatic login sync, per-vehicle PKR commissions, attendance, leave approvals, and payroll.
          </p>
        </div>
        {(canEdit || isSuperAdmin) && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={syncingStaff}
              onClick={() => void handleSyncStaffFromUsers()}
              className="auzio-btn-secondary disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${syncingStaff ? 'animate-spin' : ''}`} />
              {syncingStaff ? 'Syncing Staff...' : 'Sync Staff from Users'}
              {unsyncedUserIds.size > 0 && (
                <span className="ml-0.5 rounded-full bg-[#DC2626] px-1.5 py-0.5 text-[11px] font-bold text-white tabular-nums leading-none">
                  {unsyncedUserIds.size}
                </span>
              )}
            </button>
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
              <Plus className="h-4 w-4" /> Add Employee
            </button>
          </div>
        )}
      </div>

      {/* Super Admin One-Click Dummy Data Cleanup Banner (auto-hides once clean) */}
      {isSuperAdmin && detectedTestCleanup.hasIssues && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3.5 shadow-sm">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FEF3C7] text-[#D97706]">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-[#92400E]">
                Test HR Records Detected — Ready for 1-Click Cleanup
              </div>
              <p className="text-[12px] text-[#B45309] mt-0.5">
                {detectedTestCleanup.fawadEntry &&
                  `Permanently remove test entry "${detectedTestCleanup.fawadEntry.fullName}" (${detectedTestCleanup.fawadEntry.employeeCode})`}
                {detectedTestCleanup.fawadEntry && detectedTestCleanup.banjayEntry ? ' and ' : ''}
                {detectedTestCleanup.banjayEntry &&
                  `standardize "${detectedTestCleanup.banjayEntry.fullName}" to EMP-001 (Sales Executive, Sales)`}
                .
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={cleaningTestData}
            onClick={() => void handleOneClickTestDataCleanup()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#DC2626] px-3.5 text-[12px] font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {cleaningTestData ? 'Cleaning Up...' : 'Clean Up Test Records Now'}
          </button>
        </div>
      )}

      {/* 4-Card HR Summary KPI Row */}
      {!isSelfOnly && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[#64748B]">Total Active Staff</span>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#2563EB]">
                <Users className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2 text-[26px] font-bold text-[#0F172A] tabular-nums">
              {kpiSummary.activeCount}
            </div>
            <div className="mt-0.5 text-[12px] text-[#64748B]">
              {unsyncedUserIds.size > 0
                ? `${unsyncedUserIds.size} linked from Users & Roles (ready to sync)`
                : kpiSummary.deactivatedCount > 0
                  ? `${kpiSummary.deactivatedCount} deactivated in archive`
                  : 'All staff synced with Users & Roles'}
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[#64748B]">Present Today</span>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F0FDF4] text-[#16A34A]">
                <UserCheck className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2 text-[26px] font-bold text-[#0F172A] tabular-nums">
              {kpiSummary.presentTodayCount}
            </div>
            <div className="mt-0.5 text-[12px] text-[#64748B] tabular-nums">
              Out of {kpiSummary.activeCount} active staff · {formatDate(todayKey)}
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[#64748B]">Pending Leaves</span>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FFFBEB] text-[#D97706]">
                <Calendar className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2 text-[26px] font-bold text-[#0F172A] tabular-nums">
              {kpiSummary.pendingLeavesCount}
            </div>
            <div className="mt-0.5 text-[12px] text-[#64748B]">
              {kpiSummary.pendingLeavesCount === 0
                ? 'All leave requests reviewed'
                : 'Awaiting manager / HR approval'}
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[#64748B]">Monthly Base Payroll (PKR)</span>
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FEF2F2] text-[#DC2626]">
                <Wallet className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-2 text-[24px] font-bold text-[#0F172A] tabular-nums truncate">
              {showSalaries
                ? `PKR ${kpiSummary.monthlyBasePayrollPkr.toLocaleString()}`
                : 'Restricted'}
            </div>
            <div className="mt-0.5 text-[12px] text-[#64748B]">
              Excludes variable per-vehicle commissions
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-[#E2E8F0] overflow-x-auto">
        {!isSelfOnly && (
          <button
            type="button"
            onClick={() => setActiveTab('directory')}
            className={`px-4 py-2.5 text-[14px] font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
              activeTab === 'directory'
                ? 'border-[#DC2626] text-[#DC2626]'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            Employees ({visibleRoster.length})
          </button>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('attendance')}
          className={`px-4 py-2.5 text-[14px] font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'attendance'
              ? 'border-[#DC2626] text-[#DC2626]'
              : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
          }`}
        >
          Attendance
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('leave')}
          className={`px-4 py-2.5 text-[14px] font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'leave'
              ? 'border-[#DC2626] text-[#DC2626]'
              : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
          }`}
        >
          Leave & Calendar ({kpiSummary.pendingLeavesCount})
        </button>
        {showSalaries && (
          <button
            type="button"
            onClick={() => setActiveTab('payroll')}
            className={`px-4 py-2.5 text-[14px] font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
              activeTab === 'payroll'
                ? 'border-[#DC2626] text-[#DC2626]'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            PKR Payroll
          </button>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('self')}
          className={`px-4 py-2.5 text-[14px] font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
            activeTab === 'self'
              ? 'border-[#DC2626] text-[#DC2626]'
              : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
          }`}
        >
          My Profile & Leave
        </button>
      </div>

      {/* DIRECTORY TAB */}
      {activeTab === 'directory' && !isSelfOnly && (
        <div className="space-y-4">
          {/* Search + Department + Status + Reset Filters Toolbar */}
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search employee name, EMP ID, email, role..."
                  className="auzio-input pl-9"
                />
              </div>

              <select
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
                aria-label="Filter by Department"
                className="auzio-input w-full sm:w-auto sm:min-w-[190px]"
              >
                <option value="all">All Departments</option>
                {STRICT_DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                aria-label="Filter by Status"
                className="auzio-input w-full sm:w-auto sm:min-w-[150px]"
              >
                <option value="all">All Statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Deactivated</option>
              </select>

              <button
                type="button"
                disabled={!hasActiveFilters}
                onClick={resetFilters}
                className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-[#E2E8F0] bg-white px-3.5 text-[13px] font-medium text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset Filters
              </button>

              {canZeroAllCommissions && (
                <button
                  type="button"
                  disabled={zeroingCommissions}
                  onClick={() => setZeroCommModalOpen(true)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-[#FDE68A] bg-[#FFFBEB] px-3.5 text-[13px] font-semibold text-[#92400E] hover:bg-[#FEF3C7] disabled:opacity-50 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Zero All Commissions
                </button>
              )}
            </div>
          </div>

          {filteredEmployees.length === 0 ? (
            <EmptyState
              icon={<Users className="h-6 w-6" />}
              title={hasActiveFilters ? 'No matching employees found' : 'No employees added yet'}
              description={
                hasActiveFilters
                  ? 'Try adjusting your search query, department, or status filters.'
                  : 'Add your team members here to automatically provision their portal logins, assign roles, and track attendance and payroll.'
              }
              actionLabel={
                hasActiveFilters ? 'Reset Filters' : canEdit ? 'Add First Employee' : undefined
              }
              onAction={hasActiveFilters ? resetFilters : canEdit ? openAddEmployee : undefined}
            />
          ) : (
            <div className="rounded-xl border border-[#E2E8F0] bg-white shadow-sm overflow-hidden">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2 text-[12px] text-[#64748B]">
                <span>
                  Showing <strong className="text-[#0F172A]">{filteredEmployees.length}</strong> of{' '}
                  <strong className="text-[#0F172A]">{visibleRoster.length}</strong> staff records
                </span>
                <span>Click any employee row to view full profile, commissions & documents</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[12px] font-semibold text-[#64748B]">
                    <tr>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Role & Dept</th>
                      <th className="px-4 py-3">Reports To</th>
                      <th className="px-4 py-3">Orders & Commission</th>
                      {showSalaries && <th className="px-4 py-3 text-right">Base Salary (PKR)</th>}
                      <th className="px-4 py-3">Status</th>
                      {canManageCommissions && <th className="px-4 py-3 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] text-[14px]">
                    {filteredEmployees.map((emp) => {
                      const priv = hrPrivateMap[emp.id];
                      const salPkr = priv?.baseSalaryPkr ?? emp.baseSalaryPkr ?? 0;
                      const perVehComm = Math.max(
                        0,
                        Math.round(emp.perVehicleCommissionPkr ?? emp.commissionPerVehicle ?? 0)
                      );
                      const perf = perfByEmpId[emp.id] || { ordersCount: 0, revenueUsd: 0 };
                      const earnedCommPkr = Math.max(
                        0,
                        Math.round(emp.commissionEarnedPkr ?? emp.commissionEarned ?? 0)
                      );
                      const isDeactivated = emp.status === 'inactive' || Boolean(emp.archived);
                      const protectedAccount = isProtectedEmployee(emp);

                      return (
                        <tr
                          key={emp.id}
                          onClick={() => setProfileEmpId(emp.id)}
                          className="hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                        >
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-[#0F172A]">{emp.fullName}</span>
                              <span className="rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[11px] font-semibold text-[#475569] tabular-nums">
                                {emp.employeeCode}
                              </span>
                              {unsyncedUserIds.has(emp.id) && (
                                <span className="rounded border border-[#BFDBFE] bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D4ED8]">
                                  Users & Roles
                                </span>
                              )}
                            </div>
                            <div className="text-[12px] text-[#64748B] mt-0.5">{emp.email}</div>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="font-medium text-[#0F172A]">
                              {getEmployeeDisplayRole(emp)}
                            </div>
                            <div className="text-[12px] text-[#64748B]">
                              {normalizeStrictDepartment(emp.department)}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-[#64748B] text-[13px]">
                            {emp.teamLeadName || '—'}
                          </td>
                          <td className="px-4 py-3.5 tabular-nums">
                            <div className="font-medium text-[#0F172A]">
                              {perf.ordersCount} closed
                            </div>
                            {showSalaries && (
                              <div
                                className={`text-[12px] ${
                                  earnedCommPkr > 0 ? 'text-[#16A34A] font-medium' : 'text-[#64748B]'
                                }`}
                              >
                                PKR {earnedCommPkr.toLocaleString()} earned ({perVehComm.toLocaleString()}/veh)
                                {emp.commissionTier && emp.commissionTier !== 'Standard'
                                  ? ` · ${emp.commissionTier}`
                                  : ''}
                              </div>
                            )}
                          </td>
                          {showSalaries && (
                            <td className="px-4 py-3.5 text-right font-semibold text-[#0F172A] tabular-nums">
                              PKR {salPkr.toLocaleString()}
                            </td>
                          )}
                          <td className="px-4 py-3.5">
                            <StatusBadge
                              tone={
                                isDeactivated ? 'red' : emp.status === 'on_leave' ? 'amber' : 'green'
                              }
                            >
                              {isDeactivated ? 'Deactivated' : emp.status === 'on_leave' ? 'On Leave' : 'Active'}
                            </StatusBadge>
                          </td>
                          {canManageCommissions && (
                            <td
                              className="px-4 py-3.5 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-1.5">
                                {canManageCommissions && (
                                  <button
                                    type="button"
                                    onClick={() => openEditEmployee(emp)}
                                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[12px] font-medium text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                                  >
                                    <Edit3 className="h-3.5 w-3.5" /> Edit
                                  </button>
                                )}
                                {canEdit &&
                                  (!isDeactivated ? (
                                    <button
                                      type="button"
                                      disabled={protectedAccount}
                                      onClick={() => {
                                        setDeactivateTarget(emp);
                                        setReassignRepUid('');
                                      }}
                                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#FDE68A] bg-white px-2.5 text-[12px] font-medium text-[#B45309] hover:bg-[#FFFBEB] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                    >
                                      <UserX className="h-3.5 w-3.5" /> Deactivate
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => void handleReactivateEmployee(emp)}
                                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#BBF7D0] bg-white px-2.5 text-[12px] font-medium text-[#15803D] hover:bg-[#F0FDF4] cursor-pointer"
                                    >
                                      <UserCheck className="h-3.5 w-3.5" /> Reactivate
                                    </button>
                                  ))}
                                {isSuperAdmin && !protectedAccount && (
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(emp)}
                                    title={`Permanently delete ${emp.fullName}`}
                                    aria-label={`Delete ${emp.fullName}`}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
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
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-[16px] font-semibold text-[#0F172A]">Daily Check-In / Check-Out</h3>
              <p className="text-[13px] text-[#64748B]">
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

          <div className="rounded-xl border border-[#E2E8F0] bg-white shadow-sm overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[12px] font-semibold text-[#64748B]">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Check In</th>
                  <th className="px-4 py-3">Check Out</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-[14px]">
                {attendanceRecords.slice(0, 50).map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-medium text-[#0F172A]">{a.employeeName}</td>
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
          <div className="rounded-xl border border-[#E2E8F0] bg-white shadow-sm overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[12px] font-semibold text-[#64748B]">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Dates</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Approval Stage</th>
                  {canApprove && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-[14px]">
                {leaveRequests.map((lr) => {
                  const emp = visibleRoster.find((e) => e.id === lr.employeeId);
                  return (
                    <tr key={lr.id}>
                      <td className="px-4 py-3 font-medium text-[#0F172A]">{lr.employeeName}</td>
                      <td className="px-4 py-3 capitalize">{lr.leaveType} ({lr.days}d)</td>
                      <td className="px-4 py-3 tabular-nums">
                        {formatDate(lr.startDate)} – {formatDate(lr.endDate)}
                      </td>
                      <td className="px-4 py-3 text-[#64748B]">{lr.reason}</td>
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
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#16A34A] px-2.5 text-[12px] font-semibold text-white mr-1.5 cursor-pointer"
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
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#16A34A] px-2.5 text-[12px] font-semibold text-white mr-1.5 cursor-pointer"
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
                              className="inline-flex h-8 items-center rounded-lg border border-[#FCA5A5] px-2.5 text-[12px] font-medium text-[#DC2626] cursor-pointer"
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
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <label className="text-[13px] font-semibold text-[#0F172A]">Payroll Month:</label>
              <input
                type="month"
                value={payrollMonth}
                onChange={(e) => setPayrollMonth(e.target.value)}
                className="auzio-input w-auto"
              />
            </div>
            <div className="text-[12px] text-[#64748B] tabular-nums">
              FX Rate Used: 1 USD = PKR {Math.round(fxPkrPerUsd)}
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-white shadow-sm overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[12px] font-semibold text-[#64748B]">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3 text-right">Base Salary (PKR)</th>
                  <th className="px-4 py-3 text-right">Vehicle Commission (PKR)</th>
                  <th className="px-4 py-3 text-right">Net Pay (PKR)</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-[14px]">
                {activeOnlyEmployees.map((emp) => {
                  const priv = hrPrivateMap[emp.id];
                  const basePkr = priv?.baseSalaryPkr ?? emp.baseSalaryPkr ?? 0;
                  const perf = perfByEmpId[emp.id] || { ordersCount: 0, revenueUsd: 0 };
                  // Automatic commission calculation from closed orders is disabled — uses explicit earned commission override only (defaults to 0)
                  const calculatedCommPkr = Math.max(
                    0,
                    Math.round(emp.commissionEarnedPkr ?? emp.commissionEarned ?? 0)
                  );
                  const existingRun = payrollRuns.find(
                    (r) => r.employeeId === emp.id && r.month === payrollMonth
                  );
                  const draftKey = `${payrollMonth}:${emp.id}`;
                  const hasDraftComm = payrollCommissionDrafts[draftKey] !== undefined;
                  const effectiveCommPkr = existingRun
                    ? existingRun.commissionPkr
                    : hasDraftComm
                      ? Math.max(0, Math.round(Number(payrollCommissionDrafts[draftKey]) || 0))
                      : calculatedCommPkr;
                  const effectiveNetPkr = existingRun
                    ? existingRun.netPayPkr
                    : basePkr + effectiveCommPkr;
                  const isEditingProcessed = existingRun && editingPayrollRunId === existingRun.id;

                  return (
                    <tr key={emp.id}>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#0F172A]">{emp.fullName}</div>
                        <div className="text-[12px] text-[#64748B]">
                          {emp.employeeCode} · {perf.ordersCount} closed order{perf.ordersCount === 1 ? '' : 's'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">PKR {basePkr.toLocaleString()}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {existingRun ? (
                          isEditingProcessed ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <input
                                type="number"
                                min={0}
                                step="1"
                                inputMode="numeric"
                                value={editingPayrollCommValue}
                                onChange={(e) => setEditingPayrollCommValue(e.target.value)}
                                className="w-28 h-8 rounded-lg border border-[#CBD5E1] bg-white px-2 text-right text-[13px] tabular-nums"
                              />
                              <button
                                type="button"
                                disabled={savingPayrollComm}
                                onClick={async () => {
                                  setSavingPayrollComm(true);
                                  try {
                                    await updatePayrollRunCommission({
                                      run: existingRun,
                                      commissionPkr: Number(editingPayrollCommValue) || 0,
                                      actorRole: currentRole,
                                      actorName: currentUser?.displayName || 'HR',
                                    });
                                    setEditingPayrollRunId(null);
                                    onToast(`Updated ${payrollMonth} commission for ${emp.fullName}`);
                                  } catch (err) {
                                    onToast(err instanceof Error ? err.message : 'Failed to update commission.');
                                  } finally {
                                    setSavingPayrollComm(false);
                                  }
                                }}
                                className="h-8 rounded-lg bg-[#DC2626] px-2.5 text-[11px] font-semibold text-white hover:bg-[#B91C1C] cursor-pointer disabled:opacity-60"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPayrollRunId(null)}
                                className="h-8 rounded-lg border border-[#E2E8F0] px-2 text-[11px] text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <span>PKR {effectiveCommPkr.toLocaleString()}</span>
                              {canManageCommissions && (
                                <button
                                  type="button"
                                  title="Edit payroll commission"
                                  onClick={() => {
                                    setEditingPayrollRunId(existingRun.id);
                                    setEditingPayrollCommValue(String(existingRun.commissionPkr || 0));
                                  }}
                                  className="p-1 rounded border border-[#E2E8F0] text-[#64748B] hover:text-[#DC2626] hover:border-[#DC2626] cursor-pointer"
                                >
                                  <Edit3 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          )
                        ) : canManageCommissions ? (
                          <div className="inline-flex items-center justify-end gap-1">
                            <span className="text-[11px] text-[#64748B]">PKR</span>
                            <input
                              type="number"
                              min={0}
                              step="1"
                              inputMode="numeric"
                              aria-label={`Commission PKR for ${emp.fullName}`}
                              value={
                                hasDraftComm
                                  ? payrollCommissionDrafts[draftKey]
                                  : String(calculatedCommPkr)
                              }
                              onChange={(e) =>
                                setPayrollCommissionDrafts((prev) => ({
                                  ...prev,
                                  [draftKey]: e.target.value,
                                }))
                              }
                              className="w-28 h-8 rounded-lg border border-[#CBD5E1] bg-white px-2 text-right text-[13px] font-medium text-[#0F172A] tabular-nums focus:border-[#0F172A] focus:outline-none"
                            />
                          </div>
                        ) : (
                          <>PKR {effectiveCommPkr.toLocaleString()}</>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        PKR {effectiveNetPkr.toLocaleString()}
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
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 text-[12px] font-medium text-[#0F172A] cursor-pointer"
                          >
                            <Printer className="h-3.5 w-3.5" /> Payslip PDF
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await runMonthlyPayrollAndPostExpense({
                                  month: payrollMonth,
                                  employee: emp,
                                  baseSalaryPkr: basePkr,
                                  commissionPkr: effectiveCommPkr,
                                  deductionsPkr: 0,
                                  fxPkrPerUsd,
                                  postToAccounts: true,
                                  actorRole: currentRole,
                                  actorName: currentUser?.displayName || 'HR',
                                });
                                onToast(`Processed ${payrollMonth} PKR payroll & posted to Accounts`);
                              } catch (err) {
                                onToast(
                                  err instanceof Error
                                    ? err.message
                                    : 'Failed to process payroll run.'
                                );
                              }
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#DC2626] px-3 text-[12px] font-semibold text-white hover:bg-[#B91C1C] cursor-pointer"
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
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm space-y-2 md:col-span-2">
            <h3 className="text-[16px] font-semibold text-[#0F172A]">My Employment Profile</h3>
            <div className="grid grid-cols-2 gap-3 text-[13px] pt-2">
              <div><span className="text-[#64748B]">Name:</span> <strong>{currentUser?.displayName}</strong></div>
              <div><span className="text-[#64748B]">Email:</span> <strong>{currentUser?.email}</strong></div>
              <div>
                <span className="text-[#64748B]">Department:</span>{' '}
                {myEmployee ? normalizeStrictDepartment(myEmployee.department) : currentUser?.department || '—'}
              </div>
              <div>
                <span className="text-[#64748B]">Role:</span>{' '}
                {myEmployee ? getEmployeeDisplayRole(myEmployee) : resolveStrictRoleOption(currentRole as PersistedUserRole).label}
              </div>
            </div>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-sm space-y-3">
            <h3 className="text-[16px] font-semibold text-[#0F172A]">Leave Balances</h3>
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

      {/* Slide-Over Employee Profile Drawer */}
      <HrEmployeeProfileDrawer
        employee={selectedProfileEmp}
        privateRecord={selectedProfileEmp ? hrPrivateMap[selectedProfileEmp.id] : undefined}
        orders={orders}
        attendanceRecords={attendanceRecords}
        leaveRequests={leaveRequests}
        payrollRuns={payrollRuns}
        showSalaries={showSalaries}
        canEdit={canEdit}
        isSuperAdmin={isSuperAdmin}
        isProtected={selectedProfileEmp ? isProtectedEmployee(selectedProfileEmp) : true}
        currentRole={currentRole}
        actorName={currentUser?.displayName || 'HR'}
        roleDisplayLabel={selectedProfileEmp ? getEmployeeDisplayRole(selectedProfileEmp) : ''}
        departmentDisplayLabel={
          selectedProfileEmp ? normalizeStrictDepartment(selectedProfileEmp.department) : ''
        }
        onClose={() => setProfileEmpId(null)}
        onEdit={(emp) => openEditEmployee(emp)}
        onRequestDelete={(emp) => setDeleteTarget(emp)}
        onToast={onToast}
      />

      {/* Centered Add/Edit Employee Modal (Two-Way Sync with Users & Roles) */}
      <SlideDrawer
        open={empDrawerOpen}
        onClose={() => setEmpDrawerOpen(false)}
        widthClass="max-w-2xl"
        title={
          editingEmp
            ? `Edit Employee — ${editingEmp.employeeCode}`
            : `Add Employee (${nextAutoEmployeeCode})`
        }
        subtitle={
          editingEmp
            ? 'Edit HR details, salary, commission tier, and status cleanly without affecting login credentials.'
            : 'Creates employee record in Human Resources and syncs automatically with Users & Roles.'
        }
        footer={
          <div className="flex w-full items-center justify-between gap-3">
            <div>
              {editingEmp && isSuperAdmin && !isProtectedEmployee(editingEmp) && (
                <button
                  type="button"
                  disabled={savingEmp}
                  onClick={() => setDeleteTarget(editingEmp)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 text-[13px] font-semibold text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" /> Delete Employee
                </button>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setEmpDrawerOpen(false)}
                className="auzio-btn-secondary"
              >
                Cancel
              </button>
              <button type="submit" form="hr-emp-form" disabled={savingEmp} className="auzio-btn-primary">
                {savingEmp ? 'Saving...' : editingEmp ? 'Save HR Details' : 'Create Employee'}
              </button>
            </div>
          </div>
        }
      >
        <form id="hr-emp-form" onSubmit={handleSaveEmployee} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Employee Number / ID *
              </label>
              <input
                type="text"
                value={employeeCodeInput}
                disabled={!canEditHr}
                onChange={(e) => setEmployeeCodeInput(e.target.value.toUpperCase())}
                placeholder="EMP-001"
                className="auzio-input font-mono font-semibold disabled:bg-[#F8FAFC] disabled:text-[#475569]"
              />
              <FieldError error={empErrors.employeeCode} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">Full Name *</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Bilal Ahmed"
                className="auzio-input"
              />
              <FieldError error={empErrors.fullName} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Work Email (name@domain.com) *
              </label>
              <input
                type="email"
                value={email}
                disabled={!canEditHr}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@auziotraders.com"
                className="auzio-input disabled:bg-[#F8FAFC]"
              />
              {editingEmp && (
                <p className="mt-1 text-[11px] text-[#64748B]">
                  Updates work email across Human Resources and Users &amp; Roles.
                </p>
              )}
              <FieldError error={empErrors.email} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Phone / WhatsApp {editingEmp ? '(+country code)' : '(+country code) *'}
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+92 300 1234567"
                className="auzio-input"
              />
              <FieldError error={empErrors.phone} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Department *
              </label>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value as StrictDepartment)}
                className="auzio-input"
              >
                {STRICT_DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <FieldError error={empErrors.department} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Role (Synced with Users &amp; Roles) *
              </label>
              <select
                value={selectedRoleLabel}
                onChange={(e) => handleRoleDropdownChange(e.target.value)}
                className="auzio-input"
              >
                {STRICT_ROLE_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.label}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <FieldError error={empErrors.role} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Attendance / Leave Status
              </label>
              <select
                value={empStatus}
                onChange={(e) => setEmpStatus(e.target.value as HrEmployee['status'])}
                className="auzio-input"
              >
                <option value="active">Active</option>
                <option value="on_leave">On Leave</option>
                <option value="inactive">Deactivated</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">Joining Date</label>
              <input
                type="date"
                value={joinedDate}
                onChange={(e) => setJoinedDate(e.target.value)}
                className="auzio-input"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Assigned Team Lead / Reporting Manager
              </label>
              <select
                value={teamLeadUid}
                onChange={(e) => setTeamLeadUid(e.target.value)}
                className="auzio-input"
              >
                <option value="">None / Direct to Owner</option>
                {teamLeads.map((t) => (
                  <option key={t.uid} value={t.uid}>
                    {t.displayName} ({t.role})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {showSalaries && (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[12px] font-semibold text-[#0F172A]">
                  Compensation, Commissions &amp; Banking (HR, Management &amp; Super Admin)
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPerVehicleCommissionInput('0');
                    setCommissionEarnedOverrideInput('0');
                    setCommissionRatePctInput('0');
                  }}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-2.5 text-[11px] font-semibold text-[#92400E] hover:bg-[#FEF3C7] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" /> Reset Commission to 0
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                    Base Salary (PKR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    inputMode="numeric"
                    value={baseSalaryInput}
                    onChange={(e) => setBaseSalaryInput(e.target.value)}
                    placeholder="120000"
                    className="auzio-input tabular-nums"
                  />
                  <FieldError error={empErrors.baseSalaryPkr} />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                    Commission Tier
                  </label>
                  <select
                    value={commissionTier}
                    onChange={(e) => setCommissionTier(e.target.value)}
                    className="auzio-input"
                  >
                    {COMMISSION_TIER_OPTIONS.map((tier) => (
                      <option key={tier} value={tier}>
                        {tier}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                    Commission Per Vehicle (PKR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    inputMode="numeric"
                    value={perVehicleCommissionInput}
                    onChange={(e) => setPerVehicleCommissionInput(e.target.value)}
                    placeholder="0"
                    className="auzio-input tabular-nums"
                  />
                  <FieldError error={empErrors.perVehicleCommissionPkr} />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                    Earned Commission Override (PKR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    inputMode="numeric"
                    value={commissionEarnedOverrideInput}
                    onChange={(e) => setCommissionEarnedOverrideInput(e.target.value)}
                    placeholder="0"
                    className="auzio-input tabular-nums"
                  />
                  <FieldError error={empErrors.commissionEarnedPkr} />
                </div>
                <div>
                  <label className="block text-[12px] text-[#64748B] mb-1">CNIC / National ID</label>
                  <input
                    type="text"
                    value={cnic}
                    onChange={(e) => setCnic(e.target.value)}
                    placeholder="35202-1234567-1"
                    className="auzio-input"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#64748B] mb-1">Bank Name</label>
                  <input
                    type="text"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="e.g. Meezan Bank / HBL"
                    className="auzio-input"
                  />
                </div>
                <div>
                  <label className="block text-[12px] text-[#64748B] mb-1">
                    Bank Account / IBAN
                  </label>
                  <input
                    type="text"
                    value={bankAccountNumber}
                    onChange={(e) => setBankAccountNumber(e.target.value)}
                    placeholder="PK36 MEZN 0002 1201 0123 4567"
                    className="auzio-input font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[12px] text-[#64748B] mb-1">Home Address</label>
                  <input
                    type="text"
                    value={homeAddress}
                    onChange={(e) => setHomeAddress(e.target.value)}
                    className="auzio-input"
                  />
                </div>
              </div>
              <p className="text-[11px] text-[#64748B]">
                Automatic commission calculation from closed orders is disabled. Commissions remain PKR 0 unless an Earned Commission Override is entered above.
              </p>
            </div>
          )}
        </form>
      </SlideDrawer>

      {/* Bulk Zero All Employee Commissions Confirmation Modal */}
      <ConfirmModal
        open={zeroCommModalOpen}
        title="Zero all employee commissions?"
        description="This will reset Commission Per Vehicle (PKR), Commission Rate (%), and Earned Commission (PKR) to 0 across all employee records in Human Resources. Base salaries, roles, reporting lines, and closed order counts will NOT be changed."
        confirmLabel="Zero All Commissions"
        danger={false}
        busy={zeroingCommissions}
        onCancel={() => {
          if (!zeroingCommissions) setZeroCommModalOpen(false);
        }}
        onConfirm={() => void handleConfirmZeroAllCommissions()}
      >
        <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[12px] text-[#92400E]">
          <strong>{visibleRoster.length}</strong> employee record(s) in the HR roster will have their
          commission fields set to <strong>PKR 0</strong>. You can manually update any employee&apos;s
          commission anytime from their Edit modal.
        </div>
      </ConfirmModal>

      {/* Super Admin Permanent Delete Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Permanently delete ${deleteTarget?.fullName || 'Employee'}?`}
        description="Permanent deletion will remove this employee from the HR directory and immediately revoke their login access in Users & Roles. This action cannot be undone."
        confirmLabel="Delete Permanently"
        danger={true}
        busy={deletingEmp}
        onCancel={() => {
          if (!deletingEmp) setDeleteTarget(null);
        }}
        onConfirm={() => void handleConfirmPermanentDelete()}
      >
        {deleteTarget && (
          <div className="space-y-3 text-[13px]">
            <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-[#991B1B]">
              <div className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {deleteTarget.fullName} ({deleteTarget.employeeCode})
              </div>
              <p className="mt-1 text-[12px]">
                {deleteTargetLinkedOrdersCount > 0
                  ? `${deleteTargetLinkedOrdersCount} linked historical order(s) will remain intact and display "Former Employee" as the assignee so financial reports stay accurate.`
                  : 'All linked Users & Roles login credentials and private HR records will be removed.'}
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div className="text-[12px] text-[#475569]">
                Want to preserve active payroll & attendance history instead?
              </div>
              <button
                type="button"
                disabled={deletingEmp}
                onClick={() => {
                  const emp = deleteTarget;
                  setDeleteTarget(null);
                  setDeactivateTarget(emp);
                  setReassignRepUid('');
                }}
                className="shrink-0 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-[12px] font-semibold text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
              >
                Use Deactivate
              </button>
            </div>
          </div>
        )}
      </ConfirmModal>

      {/* Deactivate Employee + Reassignment Modal */}
      <ConfirmModal
        open={Boolean(deactivateTarget)}
        title={`Deactivate ${deactivateTarget?.fullName || 'Employee'}?`}
        description="This immediately suspends their login while keeping their HR, payroll, and attendance history under the Deactivated filter. Move their leads, customers, and open orders to another rep:"
        confirmLabel="Deactivate & Reassign"
        danger={true}
        busy={deactivating}
        onCancel={() => setDeactivateTarget(null)}
        onConfirm={handleConfirmDeactivate}
      >
        <div>
          <label className="block text-[12px] font-medium text-[#64748B] mb-1">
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
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">Leave Type</label>
            <select value={leaveType} onChange={(e) => setLeaveType(e.target.value as 'annual' | 'sick' | 'casual')} className="auzio-input">
              <option value="annual">Annual Leave</option>
              <option value="sick">Sick Leave</option>
              <option value="casual">Casual Leave</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] text-[#64748B] mb-1">Start Date</label>
              <input type="date" value={leaveStart} onChange={(e) => setLeaveStart(e.target.value)} className="auzio-input" required />
            </div>
            <div>
              <label className="block text-[12px] text-[#64748B] mb-1">End Date</label>
              <input type="date" value={leaveEnd} onChange={(e) => setLeaveEnd(e.target.value)} className="auzio-input" required />
            </div>
          </div>
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">Reason *</label>
            <textarea rows={3} value={leaveReason} onChange={(e) => setLeaveReason(e.target.value)} className="w-full rounded-lg border border-[#E2E8F0] p-3 text-[14px]" required />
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
            <div className="border-b border-[#E2E8F0] pb-3">
              <div className="text-[18px] font-bold text-[#0F172A]">Auzio Traders — Monthly Payslip</div>
              <div className="text-[12px] text-[#64748B]">Period: {payslipPreview.month}</div>
            </div>
            <div className="space-y-2">
              <div className="flex justify-between"><span>Employee:</span> <strong>{payslipPreview.employeeName} ({payslipPreview.employeeCode})</strong></div>
              <div className="flex justify-between"><span>Base Salary:</span> <span className="tabular-nums">PKR {payslipPreview.baseSalaryPkr.toLocaleString()}</span></div>
              <div className="flex justify-between"><span>Vehicle Commission:</span> <span className="tabular-nums">PKR {payslipPreview.commissionPkr.toLocaleString()}</span></div>
              <div className="flex justify-between"><span>Deductions:</span> <span className="tabular-nums">PKR {payslipPreview.deductionsPkr.toLocaleString()}</span></div>
              <div className="flex justify-between border-t border-[#E2E8F0] pt-2 text-[16px] font-bold">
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
