import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Bell,
  Bot,
  Briefcase,
  Car,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Copy,
  CreditCard,
  Edit3,
  FileBarChart2,
  FileText,
  Gavel,
  Globe,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  Plus,
  Radio,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Ship,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminCmsPanel } from '../components/AdminCmsPanel';
import { AdminVehicleModal } from '../components/AdminVehicleModal';
import { StaffAuctionImportPanel } from '../components/StaffAuctionImportPanel';
import { AccountsFinancePanel } from '../components/admin/AccountsFinancePanel';
import { AdminSettingsPanel } from '../components/admin/AdminSettingsPanel';
import { AiAutomationPanel } from '../components/admin/AiAutomationPanel';
import { VehicleImage } from '../components/VehicleImage';
import { ApiIntegrationsPanel } from '../components/admin/ApiIntegrationsPanel';
import { CrmSalesPanel } from '../components/admin/CrmSalesPanel';
import { DocumentVaultPanel } from '../components/admin/DocumentVaultPanel';
import { ExecutiveDashboardPanel } from '../components/admin/ExecutiveDashboardPanel';
import { HrManagementPanel } from '../components/admin/HrManagementPanel';
import { LogisticsContainerPanel } from '../components/admin/LogisticsContainerPanel';
import {
  LiveNotificationToastStack,
  NotificationBellDropdown,
  type UnifiedNotificationEntry,
} from '../components/admin/NotificationBellAndToasts';
import { OrdersManagerPanel } from '../components/admin/OrdersManagerPanel';
import { ReportsPanel } from '../components/admin/ReportsPanel';
import { SalesRepDashboardPanel } from '../components/admin/SalesRepDashboardPanel';
import { TasksPanel } from '../components/admin/TasksPanel';
import { TeamMessagesPanel } from '../components/admin/TeamMessagesPanel';
import { UsersPermissionsPanel } from '../components/admin/UsersPermissionsPanel';
import { useRealtimeNotifications, type LiveToastItem } from '../hooks/useRealtimeNotifications';
import {
  ConfirmModal,
  EmptyState,
  PaginationBar,
  SlideDrawer,
  StatusBadge,
} from '../components/ui/DesignSystem';
import { OFFICIAL_LOGO_URL } from '../data/landingDefaults';
import {
  canRunBackups,
  canViewCostAndMargin,
  canViewHrSalaries,
  hasModulePermission,
  isManagerPlusRole,
  isOwnerRole,
  isStaffRole,
  isSuperAdminRole,
  ROLE_METADATA,
} from '../data/permissions';
import { formatMoney, getPortById, TRADE_MILESTONE_META } from '../data/ports';
import { saveVehicle } from '../services/firestoreService';
import {
  createConnectedExportOrder,
  decideVehicleReservation,
  exportFullOwnerBackupJson,
  generateNextStockCode,
  permanentlyDeleteSourcingRequest,
  permanentlyDeleteVehicle,
  requestVehicleReservation,
  subscribeBankingSettings,
  subscribeCmsVersions,
  subscribeContainers,
  subscribeHrAttendance,
  subscribeHrPrivate,
  subscribeKycSubmissions,
  subscribePayrollRuns,
  subscribeSalesPreviousWork,
  subscribeVehicleInternalCosts,
  updateSourcingRequestDetails,
} from '../services/enterpriseService';
import {
  formatUsdInCurrency,
  getDaysInStock,
  getVehicleFixedPriceJpy,
  parseCsvText,
} from '../utils/formatters';
import type {
  AccountStatus,
  AdminModuleKey,
  AisServiceStatusResponse,
  ApiIntegrationConfig,
  AuditLogEntry,
  BankingSettingsDoc,
  CmsVersionRecord,
  CompanySettings,
  ContainerShipment,
  CurrencyCode,
  CustomerTestimonial,
  DesignationLevel,
  ExchangeRateCacheDoc,
  ExportDocType,
  ExportDocument,
  ExportOrder,
  FinanceRecord,
  FinanceRecordStatus,
  HrAttendanceRecord,
  HrEmployee,
  HrLeaveRequest,
  HrPayrollRun,
  HrPrivateRecord,
  Inquiry,
  KycSubmission,
  LandingPageContent,
  LiveExchangeRateState,
  OrderMessage,
  OrderMilestone,
  PersistedUserRole,
  Quotation,
  RegisteredVessel,
  RolePermissionsMap,
  SalesPreviousWork,
  SalesTarget,
  SourcingOption,
  SourcingRequest,
  StaffInvitation,
  TeamChannelId,
  TeamChannelMessage,
  TeamTask,
  TradeOrderMilestone,
  UserProfile,
  UserRole,
  Vehicle,
  VehicleInternalCost,
} from '../types/portal';

type ConsoleSection =
  | 'dashboard'
  | 'crm'
  | 'sales'
  | 'inventory'
  | 'auctions'
  | 'orders'
  | 'logistics'
  | 'documents'
  | 'accounts'
  | 'reports'
  | 'hr'
  | 'tasks'
  | 'messages'
  | 'cms'
  | 'ai'
  | 'users'
  | 'integrations'
  | 'settings';

interface SystemHealthResponse {
  ok: boolean;
  overall: 'online' | 'degraded' | 'offline';
  services?: {
    exchangeRates?: { ok: boolean };
    aisStream?: { ok: boolean; state?: string; stoppedAfterFailures?: boolean };
    jpDirectDealers?: { ok: boolean; cachedCount?: number };
    geminiAi?: { ok: boolean };
  };
}

interface StaffConsoleViewProps {
  role: UserRole;
  staffProfile: UserProfile | null;
  currency: CurrencyCode;
  settings: CompanySettings;
  liveFx: LiveExchangeRateState;
  fxCache: ExchangeRateCacheDoc | null;
  integrationConfig: ApiIntegrationConfig;
  vessels: RegisteredVessel[];
  aisStatus: AisServiceStatusResponse | null;
  isLiveFirestoreMode: boolean;
  vehicles: Vehicle[];
  users: UserProfile[];
  sourcingRequests: SourcingRequest[];
  quotations: Quotation[];
  orders: ExportOrder[];
  messages: OrderMessage[];
  documents: ExportDocument[];
  auditLogs: AuditLogEntry[];
  inquiries: Inquiry[];
  financeRecords: FinanceRecord[];
  hrEmployees: HrEmployee[];
  hrLeaveRequests: HrLeaveRequest[];
  teamTasks: TeamTask[];
  teamMessages: TeamChannelMessage[];
  salesTargets: SalesTarget[];
  staffInvitations: StaffInvitation[];
  landingContent: LandingPageContent;
  testimonials: CustomerTestimonial[];
  onRefreshFx: () => Promise<void>;
  onSaveFxMargins: (
    globalMarginPct: number,
    currencyMargins: Record<string, number>
  ) => Promise<void>;
  onSaveIntegrationConfig: (next: ApiIntegrationConfig) => Promise<void>;
  onSaveVessel: (
    input: Omit<RegisteredVessel, 'id' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteVessel: (vesselId: string) => Promise<void>;
  onManualVesselUpdate: (params: {
    vessel: RegisteredVessel;
    manualStatus: string;
    manualLocationNote: string;
    etaManual: string;
    manualLatitude?: number | null;
    manualLongitude?: number | null;
  }) => Promise<void>;
  onAssignOrderToVessel: (order: ExportOrder, vessel: RegisteredVessel) => Promise<void>;
  onRefreshAisStatus: () => Promise<void>;
  onPersistLiveAisToFirestore: () => Promise<number>;
  onUpdateInquiry: (
    inquiryId: string,
    updates: { status: OrderMilestone; adminNotes: string }
  ) => Promise<void>;
  onAttachSourcingOption: (request: SourcingRequest, option: SourcingOption) => Promise<void>;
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
  onConvertQuoteToOrder: (quotation: Quotation) => Promise<void>;
  onPlaceAuctionBid: (
    order: ExportOrder,
    bidAmountUsd: number
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdateOrderLogistics: (params: {
    order: ExportOrder;
    milestone: TradeOrderMilestone;
    vesselName: string;
    voyageNumber: string;
    blNumber: string;
    etdDate: string;
    etaDate: string;
    scheduleIsEstimate: boolean;
  }) => Promise<void>;
  onPostOrderMessage: (params: {
    order: ExportOrder;
    body: string;
    isInternalStaffOnly: boolean;
  }) => Promise<void>;
  onArchiveVehicle: (vehicle: Vehicle) => Promise<void>;
  onDeleteVehicle: (vehicleId: string) => Promise<void>;
  onCreateDocument: (input: {
    orderId: string;
    orderNumber: string;
    customerId: string;
    title: string;
    docType: ExportDocType;
    fileName: string;
    fileUrl: string;
    isCustomerVisible: boolean;
    notes: string;
  }) => Promise<void>;
  onToggleDocVisibility: (docRecord: ExportDocument, nextVisible: boolean) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
  onUpdateUserRole: (
    uid: string,
    updates: {
      role: PersistedUserRole;
      verified: boolean;
      email?: string;
      assignedRepName: string;
      assignedRepEmail: string;
      department?: string;
      designationLevel?: DesignationLevel;
      employeeCode?: string;
      reportingManagerName?: string;
      accountStatus?: AccountStatus;
      twoFactorRequired?: boolean;
      permissions?: RolePermissionsMap;
    }
  ) => Promise<void>;
  onCreateStaffInvitation: (
    input: Omit<StaffInvitation, 'id' | 'status' | 'acceptedByUid' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onRevokeStaffInvitation: (inviteId: string) => Promise<void>;
  onCreateFinanceRecord: (
    input: Omit<FinanceRecord, 'id' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onUpdateFinanceStatus: (
    id: string,
    updates: { status: FinanceRecordStatus; reconciled: boolean; notes?: string }
  ) => Promise<void>;
  onDeleteFinanceRecord: (id: string) => Promise<void>;
  onSaveHrEmployee: (
    input: Omit<HrEmployee, 'id' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteHrEmployee: (id: string) => Promise<void>;
  onCreateHrLeave: (
    input: Omit<HrLeaveRequest, 'id' | 'status' | 'reviewedByName' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onReviewHrLeave: (
    id: string,
    status: 'approved' | 'rejected',
    reasonNote?: string
  ) => Promise<void>;
  onCreateTeamTask: (input: Omit<TeamTask, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdateTeamTaskStatus: (id: string, status: TeamTask['status']) => Promise<void>;
  onUpdateTeamTaskDetails: (
    id: string,
    updates: Partial<
      Pick<
        TeamTask,
        'title' | 'description' | 'department' | 'assignedToName' | 'priority' | 'status' | 'dueDate'
      >
    >
  ) => Promise<void>;
  onDeleteTeamTask: (id: string) => Promise<void>;
  onPostTeamMessage: (channel: TeamChannelId, body: string) => Promise<void>;
  onSaveSalesTarget: (
    input: Omit<SalesTarget, 'id' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteSalesTarget: (id: string) => Promise<void>;
  onSaveLandingContent: (next: LandingPageContent) => Promise<void>;
  onSaveTestimonial: (
    input: Omit<CustomerTestimonial, 'id' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteTestimonial: (id: string) => Promise<void>;
  onSaveSettings: (next: CompanySettings) => Promise<void>;
  onSaveBankingDetails: (next: CompanySettings, verificationReason: string) => Promise<void>;
  onSeedDatabase: () => Promise<void>;
  onClearSampleData: () => Promise<void>;
  onNotify: (msg: string) => void;
  onOpenStaffLogin: () => void;
  onExitConsole: () => void;
  onSignOut: () => void;
}

const INV_PAGE_SIZE = 25;

export function StaffConsoleView(props: StaffConsoleViewProps) {
  const {
    role,
    staffProfile,
    currency,
    settings,
    liveFx,
    fxCache,
    integrationConfig,
    vessels,
    aisStatus,
    vehicles,
    users,
    sourcingRequests,
    quotations,
    orders,
    messages,
    documents,
    auditLogs,
    inquiries,
    financeRecords,
    hrEmployees,
    hrLeaveRequests,
    teamTasks,
    teamMessages,
    salesTargets,
    staffInvitations,
    landingContent,
    testimonials,
    onRefreshFx,
    onSaveFxMargins,
    onSaveIntegrationConfig,
    onSaveVessel,
    onDeleteVessel,
    onManualVesselUpdate,
    onAssignOrderToVessel,
    onRefreshAisStatus,
    onPersistLiveAisToFirestore,
    onUpdateInquiry,
    onAttachSourcingOption,
    onCreateQuotation,
    onConvertQuoteToOrder,
    onPlaceAuctionBid,
    onArchiveVehicle,
    onUpdateUserRole,
    onCreateStaffInvitation,
    onRevokeStaffInvitation,
    onUpdateFinanceStatus,
    onReviewHrLeave,
    onCreateTeamTask,
    onUpdateTeamTaskDetails,
    onSaveSalesTarget,
    onDeleteSalesTarget,
    onSaveLandingContent,
    onSaveTestimonial,
    onDeleteTestimonial,
    onSaveSettings,
    onSaveBankingDetails,
    onNotify,
    onOpenStaffLogin,
    onExitConsole,
    onSignOut,
  } = props;

  const isAuthorizedStaff = isStaffRole(role);
  const isSuperAdmin = isSuperAdminRole(role, staffProfile);
  const can = (
    mod: AdminModuleKey,
    action: 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'export'
  ) => hasModulePermission(role, staffProfile, mod, action);
  const canEditInventory =
    isSuperAdmin ||
    can('inventory', 'edit') ||
    role === 'management' ||
    role === 'manager' ||
    role === 'sales_manager' ||
    role === 'operations' ||
    role === 'team_lead' ||
    role === 'sales';
  const canCreateInventory = can('inventory', 'create') || canEditInventory;

  const fxRates = liveFx.ok ? liveFx.rates : settings.exchangeRates;
  const fmt = (usd: number) => formatMoney(usd, 'JPY', fxRates);

  // Shell State & Universal Navigation History Stack
  const [activeSection, setActiveSectionState] = useState<ConsoleSection>('dashboard');
  const sectionHistoryRef = useRef<ConsoleSection[]>([]);

  const setActiveSection = useCallback((next: ConsoleSection) => {
    setActiveSectionState((prev) => {
      if (prev === next) return prev;
      sectionHistoryRef.current = [...sectionHistoryRef.current.slice(-24), prev];
      try {
        window.history.pushState({ auzioConsoleSection: next }, '');
      } catch {
        // Ignore history push failures in restricted iframe contexts
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onPopState = (ev: PopStateEvent) => {
      const target = (ev.state as { auzioConsoleSection?: ConsoleSection } | null)
        ?.auzioConsoleSection;
      if (target) {
        setActiveSectionState(target);
      } else if (sectionHistoryRef.current.length > 0) {
        const previous = sectionHistoryRef.current.pop();
        if (previous) setActiveSectionState(previous);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleBackNavigation = useCallback(() => {
    if (sectionHistoryRef.current.length > 0) {
      const previous = sectionHistoryRef.current.pop();
      if (previous && previous !== activeSection) {
        setActiveSectionState(previous);
        return;
      }
    }
    if (activeSection !== 'dashboard') {
      setActiveSectionState('dashboard');
      return;
    }
    if (window.history.length > 1) {
      window.history.back();
    } else {
      onExitConsole();
    }
  }, [activeSection, onExitConsole]);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [universalSearch, setUniversalSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [systemHealth, setSystemHealth] = useState<SystemHealthResponse | null>(null);
  const [pendingNotifOrderId, setPendingNotifOrderId] = useState<string | null>(null);
  const [pendingNotifChannel, setPendingNotifChannel] = useState<TeamChannelId | null>(null);
  const [pendingNotifDmUid, setPendingNotifDmUid] = useState<string | null>(null);
  const [salesRepExternalNav, setSalesRepExternalNav] = useState<{
    tab: 'leads' | 'orders' | 'customers';
    orderId?: string;
    nonce: number;
  } | null>(null);

  // Super Admin Permanent Delete & Edit states for Inventory & Auctions
  const [deletingVehicle, setDeletingVehicle] = useState<Vehicle | null>(null);
  const [deletingSourcingReq, setDeletingSourcingReq] = useState<SourcingRequest | null>(null);
  const [editingSourcingReq, setEditingSourcingReq] = useState<SourcingRequest | null>(null);
  const [srEditForm, setSrEditForm] = useState({
    customerName: '',
    customerCompany: '',
    make: '',
    model: '',
    yearMin: 2020,
    yearMax: 2024,
    mileageMaxKm: 60000,
    gradePref: '4.5',
    maxBudgetUsd: 18000,
    destinationCountry: 'United Kingdom',
    destinationPortId: 'southampton-uk',
    status: 'new' as SourcingRequest['status'],
    notes: '',
  });
  const [savingSourcingEdit, setSavingSourcingEdit] = useState(false);
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(`auzio_read_notif_${staffProfile?.uid || 'staff'}`);
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  // Enterprise Firestore Subscriptions (role-gated)
  const [containers, setContainers] = useState<ContainerShipment[]>([]);
  const [vehicleInternalCosts, setVehicleInternalCosts] = useState<
    Record<string, VehicleInternalCost>
  >({});
  const [hrPrivateMap, setHrPrivateMap] = useState<Record<string, HrPrivateRecord>>({});
  const [hrAttendance, setHrAttendance] = useState<HrAttendanceRecord[]>([]);
  const [payrollRuns, setPayrollRuns] = useState<HrPayrollRun[]>([]);
  const [kycSubmissions, setKycSubmissions] = useState<KycSubmission[]>([]);
  const [cmsVersions, setCmsVersions] = useState<CmsVersionRecord[]>([]);
  const [bankingSettings, setBankingSettings] = useState<BankingSettingsDoc | null>(null);
  const [salesPreviousWork, setSalesPreviousWork] = useState<SalesPreviousWork[]>([]);

  const canSubEnterprise = isAuthorizedStaff && role !== 'sales';
  const needsContainers =
    canSubEnterprise &&
    ['dashboard', 'orders', 'logistics', 'documents', 'accounts', 'reports', 'tasks'].includes(
      activeSection
    ) &&
    (can('logistics', 'view') || can('orders', 'view') || can('reports', 'view'));
  const needsInternalCosts =
    canSubEnterprise &&
    ['dashboard', 'inventory', 'accounts', 'reports'].includes(activeSection) &&
    canViewCostAndMargin(role);
  const needsHrSalaries =
    canSubEnterprise &&
    ['dashboard', 'hr', 'reports'].includes(activeSection) &&
    canViewHrSalaries(role, staffProfile);
  const needsHrAttendance =
    canSubEnterprise &&
    ['dashboard', 'hr', 'reports'].includes(activeSection) &&
    can('hr', 'view');
  const needsKyc =
    canSubEnterprise &&
    ['dashboard', 'crm', 'users'].includes(activeSection) &&
    (isManagerPlusRole(role) || role === 'accounts');
  const needsCms = canSubEnterprise && activeSection === 'cms' && can('cms', 'view');
  const needsBanking =
    canSubEnterprise &&
    ['settings', 'accounts', 'orders'].includes(activeSection) &&
    (can('banking', 'view') || isOwnerRole(role));
  const needsPrevWork =
    canSubEnterprise &&
    ['crm', 'sales'].includes(activeSection) &&
    (role === 'team_lead' || isManagerPlusRole(role) || role === 'hr');

  useEffect(() => {
    if (!needsContainers) return;
    return subscribeContainers(true, setContainers);
  }, [needsContainers]);

  useEffect(() => {
    if (!needsInternalCosts) return;
    return subscribeVehicleInternalCosts(true, setVehicleInternalCosts);
  }, [needsInternalCosts]);

  useEffect(() => {
    if (!needsHrSalaries) return;
    const unsubPrivate = subscribeHrPrivate(true, setHrPrivateMap);
    const unsubPayroll = subscribePayrollRuns(true, setPayrollRuns);
    return () => {
      unsubPrivate();
      unsubPayroll();
    };
  }, [needsHrSalaries]);

  useEffect(() => {
    if (!needsHrAttendance) return;
    const scopeUid =
      role === 'team_lead' ||
      role === 'operations' ||
      role === 'accounts' ||
      role === 'marketing'
        ? staffProfile?.uid
        : undefined;
    return subscribeHrAttendance(true, setHrAttendance, scopeUid);
  }, [needsHrAttendance, role, staffProfile?.uid]);

  useEffect(() => {
    if (!needsKyc) return;
    return subscribeKycSubmissions(true, setKycSubmissions);
  }, [needsKyc]);

  useEffect(() => {
    if (!needsCms) return;
    return subscribeCmsVersions(true, setCmsVersions);
  }, [needsCms]);

  useEffect(() => {
    if (!needsBanking) return;
    return subscribeBankingSettings(true, setBankingSettings);
  }, [needsBanking]);

  useEffect(() => {
    if (!needsPrevWork) return;
    return subscribeSalesPreviousWork(
      {
        enabled: true,
        repUid: staffProfile?.uid,
        canViewAll: isManagerPlusRole(role) || role === 'hr',
      },
      setSalesPreviousWork
    );
  }, [needsPrevWork, role, staffProfile?.uid]);

  // Real System Health Polling (/api/health/systems) — restricted away from sales rep view
  useEffect(() => {
    if (!isAuthorizedStaff || role === 'sales') return;
    let active = true;
    const fetchHealth = async () => {
      try {
        const res = await fetch('/api/health/systems');
        if (!res.ok) return;
        const data = (await res.json()) as SystemHealthResponse;
        if (active) setSystemHealth(data);
      } catch {
        if (active) setSystemHealth({ ok: false, overall: 'offline' });
      }
    };
    void fetchHealth();
    const timer = setInterval(() => void fetchHealth(), 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isAuthorizedStaff, role]);

  useEffect(() => {
    try {
      localStorage.setItem(
        `auzio_read_notif_${staffProfile?.uid || 'staff'}`,
        JSON.stringify(readNotificationIds.slice(-100))
      );
    } catch {
      // ignore
    }
  }, [readNotificationIds, staffProfile?.uid]);

  // AI prefill state
  const [aiPreset, setAiPreset] = useState<{
    tool: 'daily_report' | 'sales_followup' | 'document_extract' | 'business_chat';
    prompt: string;
  }>({
    tool: 'daily_report',
    prompt: '',
  });

  // Inventory State
  const [invSearch, setInvSearch] = useState('');
  const [invStatusFilter, setInvStatusFilter] = useState<
    'ALL' | 'available' | 'reserved' | 'sold' | 'archived'
  >('ALL');
  const [invMakeFilter, setInvMakeFilter] = useState('ALL');
  const [invSteeringFilter, setInvSteeringFilter] = useState('ALL');
  const [invPortFilter, setInvPortFilter] = useState('ALL');
  const [invPage, setInvPage] = useState(1);
  const [vehicleModalOpen, setVehicleModalOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [isImportMode, setIsImportMode] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);

  // Auctions & Sourcing State
  const [auctionSubTab, setAuctionSubTab] = useState<'import' | 'sourcing' | 'bidding'>('sourcing');
  const [optReqId, setOptReqId] = useState<string>('');
  const [optTitle, setOptTitle] = useState('');
  const [optHouse, setOptHouse] = useState('USS Tokyo');
  const [optLot, setOptLot] = useState('');
  const [optGrade, setOptGrade] = useState('4.5 / A');
  const [optMileage, setOptMileage] = useState(32000);
  const [optFob, setOptFob] = useState(19500);
  const [optNotes, setOptNotes] = useState('');
  const [bidOrderId, setBidOrderId] = useState(orders[0]?.id || '');
  const [bidAmountUsd, setBidAmountUsd] = useState(18000);
  const [bidGuardResult, setBidGuardResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [processingAuctionOutcome, setProcessingAuctionOutcome] = useState(false);

  // Grouped Sidebar Navigation
  const navGroups = useMemo(() => {
    const rawGroups: Array<{
      group: string;
      items: Array<{
        id: ConsoleSection;
        label: string;
        icon: typeof LayoutDashboard;
        moduleKey: AdminModuleKey;
        badge?: number;
      }>;
    }> = [
      {
        group: 'Sales',
        items: [
          { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, moduleKey: 'dashboard' },
          {
            id: 'crm',
            label: 'CRM & Leads',
            icon: Users,
            moduleKey: 'crm',
            badge: inquiries.filter((i) => !i.archived && i.status === 'received').length || undefined,
          },
          { id: 'inventory', label: 'Inventory', icon: Car, moduleKey: 'inventory' },
          {
            id: 'auctions',
            label: 'Auctions',
            icon: Gavel,
            moduleKey: 'auctions',
            badge: sourcingRequests.filter((r) => r.status === 'new').length || undefined,
          },
        ],
      },
      {
        group: 'Operations',
        items: [
          {
            id: 'orders',
            label: 'Orders',
            icon: Package,
            moduleKey: 'orders',
            badge:
              orders.filter((o) => !o.archived && o.milestone !== 'completed').length || undefined,
          },
          {
            id: 'logistics',
            label: 'Logistics',
            icon: Ship,
            moduleKey: 'logistics',
            badge:
              containers.filter((c) => !c.archived && c.stage !== 'delivered').length || undefined,
          },
          { id: 'documents', label: 'Documents', icon: FileText, moduleKey: 'documents' },
        ],
      },
      {
        group: 'Finance',
        items: [
          { id: 'accounts', label: 'Accounts', icon: CreditCard, moduleKey: 'accounts' },
          { id: 'reports', label: 'Reports', icon: FileBarChart2, moduleKey: 'reports' },
        ],
      },
      {
        group: 'Team',
        items: [
          {
            id: 'hr',
            label: 'Human Resources',
            icon: Briefcase,
            moduleKey: 'hr',
            badge: hrLeaveRequests.filter((l) => l.status === 'pending').length || undefined,
          },
          {
            id: 'tasks',
            label: 'Tasks',
            icon: CheckSquare,
            moduleKey: 'tasks',
            badge:
              teamTasks.filter((t) => !t.archived && t.status !== 'done').length || undefined,
          },
          { id: 'messages', label: 'Messages', icon: MessageSquare, moduleKey: 'messages' },
        ],
      },
      {
        group: 'Admin',
        items: [
          { id: 'cms', label: 'Website CMS', icon: Globe, moduleKey: 'cms' },
          { id: 'ai', label: 'AI Assistant', icon: Bot, moduleKey: 'ai' },
          { id: 'users', label: 'Users & Roles', icon: Shield, moduleKey: 'users' },
          {
            id: 'integrations',
            label: 'API Integrations',
            icon: Radio,
            moduleKey: 'api_integrations',
          },
          { id: 'settings', label: 'Settings', icon: Settings, moduleKey: 'settings' },
        ],
      },
    ];

    return rawGroups
      .map((g) => ({
        ...g,
        items: g.items.filter((item) => {
          if (item.id === 'integrations') {
            return can('api_integrations', 'view') || can('settings', 'view');
          }
          return can(item.moduleKey, 'view');
        }),
      }))
      .filter((g) => g.items.length > 0);
  }, [role, staffProfile, inquiries, sourcingRequests, orders, containers, hrLeaveRequests, teamTasks]);

  const flatNavItems = useMemo(() => navGroups.flatMap((g) => g.items), [navGroups]);

  // Strict RBAC Section Guard (prevents reaching unauthorized tabs via state or URL hash)
  useEffect(() => {
    if (!isAuthorizedStaff || flatNavItems.length === 0) return;
    const allowedIds = new Set(flatNavItems.map((i) => i.id));
    if (!allowedIds.has(activeSection)) {
      setActiveSection(flatNavItems[0].id);
      onNotify('Access restricted: redirected to your authorized workspace.');
    }
  }, [activeSection, flatNavItems, isAuthorizedStaff]);

  const handleDownloadFullBackup = async () => {
    if (!canRunBackups(role)) {
      onNotify('Only the Owner can run database backups.');
      return;
    }
    try {
      await exportFullOwnerBackupJson(role, staffProfile?.displayName || 'Owner');
      onNotify('Full JSON backup downloaded and permanently logged to Audit Trail.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Backup export failed.');
    }
  };

  // Universal Search Results across authorized modules
  const universalResults = useMemo(() => {
    const q = universalSearch.trim().toLowerCase();
    if (q.length < 2) return [];
    const results: Array<{
      id: string;
      category: string;
      title: string;
      subtitle: string;
      section: ConsoleSection;
      onSelect?: () => void;
    }> = [];

    if (can('orders', 'view')) {
      for (const o of orders) {
        if (
          o.orderNumber.toLowerCase().includes(q) ||
          o.trackingCode.toLowerCase().includes(q) ||
          o.vehicleTitle.toLowerCase().includes(q) ||
          o.customerCompany.toLowerCase().includes(q) ||
          o.blNumber.toLowerCase().includes(q)
        ) {
          results.push({
            id: `ord-${o.id}`,
            category: 'Order',
            title: `${o.orderNumber} — ${o.vehicleTitle}`,
            subtitle: `${o.customerCompany} · ${TRADE_MILESTONE_META[o.milestone]?.shortLabel}`,
            section: 'orders',
          });
        }
      }
    }

    if (can('inventory', 'view')) {
      for (const v of vehicles) {
        if (
          v.stockCode.toLowerCase().includes(q) ||
          v.make.toLowerCase().includes(q) ||
          v.model.toLowerCase().includes(q) ||
          v.chassisCode.toLowerCase().includes(q)
        ) {
          results.push({
            id: `veh-${v.id}`,
            category: 'Vehicle',
            title: `${v.stockCode} — ${v.year} ${v.make} ${v.model}`,
            subtitle: `${v.status.toUpperCase()} · ¥${getVehicleFixedPriceJpy(v, fxRates.JPY || 152).toLocaleString()}`,
            section: 'inventory',
            onSelect: () => setInvSearch(v.stockCode),
          });
        }
      }
    }

    if (can('crm', 'view')) {
      for (const inq of inquiries) {
        if (
          inq.buyerName.toLowerCase().includes(q) ||
          inq.trackingCode.toLowerCase().includes(q) ||
          inq.vehicleTitle.toLowerCase().includes(q)
        ) {
          results.push({
            id: `inq-${inq.id}`,
            category: 'Lead',
            title: `${inq.buyerName} — ${inq.vehicleTitle}`,
            subtitle: `${inq.trackingCode} · ${inq.destinationPortName}`,
            section: 'crm',
          });
        }
      }
    }

    if (can('accounts', 'view')) {
      for (const f of financeRecords) {
        if (
          f.referenceCode.toLowerCase().includes(q) ||
          f.counterpartyName.toLowerCase().includes(q)
        ) {
          results.push({
            id: `fin-${f.id}`,
            category: 'Finance',
            title: `${f.referenceCode} — ${f.counterpartyName}`,
            subtitle: `${f.type.toUpperCase()} · ${fmt(f.amountUsd)} (${f.status})`,
            section: 'accounts',
          });
        }
      }
    }

    return results.slice(0, 10);
  }, [universalSearch, orders, vehicles, inquiries, financeRecords, role, staffProfile]);

  // Real-time notifications derived from live App.tsx Firestore collections (zero duplicate listeners)
  const {
    liveItems,
    liveToasts,
    dismissToast: dismissLiveToast,
    soundEnabled,
    toggleSound,
    testSound,
  } = useRealtimeNotifications({
    enabled: isAuthorizedStaff && props.isLiveFirestoreMode,
    role,
    currentUser: staffProfile,
    scopedOrders: orders,
    inquiries,
    sourcingRequests,
    quotations,
    orderMessages: messages,
    teamMessages,
  });

  // Scoped Operational Summary Alerts + Real-Time Live Feed
  const notifications = useMemo<UnifiedNotificationEntry[]>(() => {
    const liveEntries: UnifiedNotificationEntry[] = liveItems.map((item) => ({
      id: item.id,
      kind: item.kind,
      category: item.category,
      title: item.title,
      detail: item.detail,
      timestampMs: item.timestampMs,
      section: item.destination,
      targetOrderId: item.targetOrderId,
      targetChannel: item.targetChannel,
      targetDmUid: item.targetDmUid,
      isLive: true,
    }));

    const summaryList: UnifiedNotificationEntry[] = [];

    const pendingReservations = vehicles.filter((v) => v.reservationStatus === 'pending');
    if (pendingReservations.length > 0 && isManagerPlusRole(role)) {
      summaryList.push({
        id: `n-res-${pendingReservations.length}`,
        kind: 'request',
        category: 'Inventory',
        title: `${pendingReservations.length} vehicle reservation request(s)`,
        detail: 'Review and approve or decline rep reservation requests in Inventory.',
        section: 'inventory',
      });
    }

    const pendingKyc = kycSubmissions.filter((k) => k.status === 'pending' || k.status === 'under_review');
    if (pendingKyc.length > 0 && (isManagerPlusRole(role) || role === 'accounts')) {
      summaryList.push({
        id: `n-kyc-${pendingKyc.length}`,
        kind: 'request',
        category: 'KYC Review',
        title: `${pendingKyc.length} customer KYC submission(s) pending`,
        detail: 'Review dealer ID & company registration in CRM → KYC Review.',
        section: 'crm',
      });
    }

    const newLeads = inquiries.filter((i) => !i.archived && i.status === 'received');
    if (newLeads.length > 0 && can('crm', 'view')) {
      summaryList.push({
        id: `n-leads-${newLeads.length}`,
        kind: 'request',
        category: 'CRM & Leads',
        title: `${newLeads.length} new buyer inquiry(s)`,
        detail: 'Follow up and issue CIF / UK landed quotations.',
        section: 'crm',
      });
    }

    const overdueFin = financeRecords.filter((f) => !f.archived && f.status === 'overdue');
    if (overdueFin.length > 0 && can('accounts', 'view')) {
      summaryList.push({
        id: `n-overdue-${overdueFin.length}`,
        kind: 'order',
        category: 'Accounts',
        title: `${overdueFin.length} overdue invoice(s)`,
        detail: 'Review 30/60/90 aging in Accounts.',
        section: 'accounts',
        urgent: true,
      });
    }

    const pendingLeaves = hrLeaveRequests.filter((l) => l.status === 'pending');
    if (pendingLeaves.length > 0 && can('hr', 'view')) {
      summaryList.push({
        id: `n-leaves-${pendingLeaves.length}`,
        kind: 'request',
        category: 'Human Resources',
        title: `${pendingLeaves.length} pending leave request(s)`,
        detail: 'Review in Human Resources → Leave.',
        section: 'hr',
      });
    }

    if (systemHealth?.services?.aisStream?.stoppedAfterFailures && can('api_integrations', 'view')) {
      summaryList.push({
        id: 'n-ais-stopped',
        kind: 'request',
        category: 'System Health',
        title: 'AISStream paused after 5 consecutive failures',
        detail: 'Check AISSTREAM_API_KEY and retry in API Integrations.',
        section: 'integrations',
        urgent: true,
      });
    }

    return [...liveEntries, ...summaryList];
  }, [
    liveItems,
    vehicles,
    kycSubmissions,
    inquiries,
    financeRecords,
    hrLeaveRequests,
    systemHealth,
    role,
    staffProfile,
  ]);

  const handleMarkAllNotificationsRead = useCallback(() => {
    setReadNotificationIds((prev) =>
      Array.from(new Set([...prev, ...notifications.map((n) => n.id)]))
    );
  }, [notifications]);

  const handleSelectNotification = useCallback(
    (item: UnifiedNotificationEntry | LiveToastItem) => {
      setReadNotificationIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
      setNotificationsOpen(false);
      if ('toastId' in item) {
        dismissLiveToast(item.toastId);
      }

      const targetSection = 'section' in item ? item.section : item.destination;

      if (role === 'sales') {
        if (item.targetOrderId || targetSection === 'orders') {
          setSalesRepExternalNav({
            tab: 'orders',
            orderId: item.targetOrderId,
            nonce: Date.now(),
          });
        } else {
          setSalesRepExternalNav({
            tab: 'leads',
            nonce: Date.now(),
          });
        }
        return;
      }

      if (item.targetOrderId) {
        setPendingNotifOrderId(item.targetOrderId);
        setActiveSection('orders');
        return;
      }

      if (targetSection === 'messages') {
        if (item.targetDmUid) {
          setPendingNotifDmUid(item.targetDmUid);
          setPendingNotifChannel(null);
        } else if (item.targetChannel) {
          setPendingNotifChannel(item.targetChannel);
          setPendingNotifDmUid(null);
        }
        setActiveSection('messages');
        return;
      }

      setActiveSection(targetSection as ConsoleSection);
    },
    [role, dismissLiveToast]
  );

  // Inventory counts & filtering
  const invCounts = useMemo(() => {
    return {
      all: vehicles.length,
      available: vehicles.filter((v) => !v.archived && v.status === 'available').length,
      reserved: vehicles.filter((v) => !v.archived && v.status === 'reserved').length,
      sold: vehicles.filter((v) => !v.archived && v.status === 'sold').length,
      archived: vehicles.filter((v) => v.archived || v.status === 'archived').length,
    };
  }, [vehicles]);

  const invMakes = useMemo(
    () => Array.from(new Set(vehicles.map((v) => v.make).filter(Boolean))).sort(),
    [vehicles]
  );

  const filteredVehicles = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return vehicles.filter((v) => {
      if (invStatusFilter === 'archived') {
        if (!v.archived && v.status !== 'archived') return false;
      } else if (invStatusFilter !== 'ALL') {
        if (v.archived || v.status !== invStatusFilter) return false;
      }
      if (invMakeFilter !== 'ALL' && v.make !== invMakeFilter) return false;
      if (invSteeringFilter !== 'ALL' && v.steering !== invSteeringFilter) return false;
      if (invPortFilter !== 'ALL' && v.originPort !== invPortFilter) return false;
      if (!q) return true;
      return (
        v.stockCode.toLowerCase().includes(q) ||
        v.make.toLowerCase().includes(q) ||
        v.model.toLowerCase().includes(q) ||
        v.chassisCode.toLowerCase().includes(q)
      );
    });
  }, [vehicles, invSearch, invStatusFilter, invMakeFilter, invSteeringFilter, invPortFilter]);

  const pagedVehicles = useMemo(
    () => filteredVehicles.slice((invPage - 1) * INV_PAGE_SIZE, invPage * INV_PAGE_SIZE),
    [filteredVehicles, invPage]
  );

  const handleInventoryCsvImport = async (file: File | null) => {
    if (!file) return;
    setImportingCsv(true);
    try {
      const text = await file.text();
      const rows = parseCsvText(text);
      if (rows.length === 0) {
        onNotify('CSV file has no vehicle rows.');
        return;
      }
      let created = 0;
      const workingVehicles = [...vehicles];
      for (const row of rows) {
        const make = (row.make || row.Make || '').trim();
        const model = (row.model || row.Model || '').trim();
        if (!make || !model) continue;
        const stockCode = (row.stockCode || row.stock_code || '').trim() || generateNextStockCode(workingVehicles);
        const year = Number(row.year || row.Year) || new Date().getFullYear() - 3;
        const rawJpy = Number(row.fobPriceJpy || row.price_jpy || row.jpy || 0);
        const fobPriceUsd =
          rawJpy > 0
            ? Math.round(rawJpy / 152)
            : Number(row.fobPriceUsd || row.price_usd || row.fob || 0) || 12000;
        const fobPriceJpy = rawJpy > 0 ? Math.round(rawJpy) : Math.round(fobPriceUsd * 152);
        const mileageKm = Number(row.mileageKm || row.mileage || 0) || 45000;
        const chassisCode = (row.chassisCode || row.chassis || 'TBD-000000').trim().toUpperCase();
        await saveVehicle({
          stockCode,
          listingType: 'auzio_stock',
          auctionDate: '',
          status: 'available',
          featured: false,
          make,
          model,
          trim: (row.trim || '').trim(),
          year,
          bodyType: 'SUV',
          mileageKm,
          engineCc: Number(row.engineCc || 2000) || 2000,
          fuelType: 'Petrol',
          transmission: 'Automatic',
          drivetrain: '4WD',
          steering: 'RHD',
          exteriorColor: (row.color || 'White').trim(),
          chassisCode,
          originPort: 'Yokohama',
          volumeM3: 15,
          fobPriceJpy,
          fobPriceUsd,
          sellingCurrency: 'JPY',
          showOnWebsite: true,
          images: [],
          features: [],
          auctionReport: {
            auctionHouse: 'Direct Stock',
            lotNumber: stockCode,
            exteriorGrade: '4.5',
            interiorGrade: 'A',
            inspectionDate: new Date().toISOString().slice(0, 10),
            inspectorNotes: '',
            mechanicalStatus: {
              engine: 'Good',
              transmission: 'Good',
              suspension: 'Good',
              airConditioning: 'Good',
              frame: 'Clean',
            },
            panelMarks: {},
          },
        });
        workingVehicles.push({ stockCode } as Vehicle);
        created += 1;
      }
      onNotify(`Imported ${created} vehicle(s) from CSV into Inventory.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleShareVehicleSpec = async (v: Vehicle) => {
    const exactJpy = getVehicleFixedPriceJpy(v, fxRates.JPY || 152);
    const specText = [
      `${settings.companyName || 'Auzio Traders'} — Vehicle Specification`,
      `Stock #: ${v.stockCode}`,
      `Vehicle: ${v.year} ${v.make} ${v.model} ${v.trim || ''}`.trim(),
      `Chassis: ${v.chassisCode} | Mileage: ${v.mileageKm.toLocaleString()} km`,
      `Engine: ${v.engineCc.toLocaleString()}cc | ${v.fuelType} | ${v.transmission} | ${v.steering}`,
      `Grade: ${v.auctionReport?.exteriorGrade || '—'} / ${v.auctionReport?.interiorGrade || '—'}`,
      `Selling Price (JPY): ¥${exactJpy.toLocaleString()}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(specText);
      onNotify(`Copied customer spec sheet for ${v.stockCode} (internal cost excluded).`);
    } catch {
      onNotify('Could not copy spec sheet to clipboard.');
    }
  };

  const handleMarkAuctionWon = async (order: ExportOrder) => {
    setProcessingAuctionOutcome(true);
    try {
      // 1. Auto-add won vehicle to Inventory as Reserved if not already present
      const existingVeh = vehicles.find(
        (v) => v.stockCode === order.vehicleStockCode || v.id === order.vehicleId
      );
      let linkedVehicleId = existingVeh?.id || '';
      if (!existingVeh) {
        const stockCode = order.vehicleStockCode || generateNextStockCode(vehicles);
        linkedVehicleId = await saveVehicle({
          stockCode,
          listingType: 'auction_listing',
          auctionDate: new Date().toISOString().slice(0, 10),
          status: 'reserved',
          featured: false,
          make: order.vehicleTitle.split(' ')[1] || 'Japanese',
          model: order.vehicleTitle.split(' ').slice(2).join(' ') || order.vehicleTitle,
          trim: '',
          year: Number(order.vehicleTitle.split(' ')[0]) || new Date().getFullYear() - 3,
          bodyType: 'SUV',
          mileageKm: 0,
          engineCc: 2000,
          fuelType: 'Petrol',
          transmission: 'Automatic',
          drivetrain: '4WD',
          steering: 'RHD',
          exteriorColor: 'TBC',
          chassisCode: 'AUCTION-WON',
          originPort: 'Yokohama',
          volumeM3: 15,
          fobPriceUsd: order.fobUsd || order.authorizedMaxBidUsd,
          sellingCurrency: 'JPY',
          showOnWebsite: false,
          images: [],
          features: [],
          auctionReport: {
            auctionHouse: 'Japan Auction',
            lotNumber: stockCode,
            exteriorGrade: '4.5',
            interiorGrade: 'A',
            inspectionDate: new Date().toISOString().slice(0, 10),
            inspectorNotes: `Won for order ${order.orderNumber}`,
            mechanicalStatus: {
              engine: 'Pending Inspection',
              transmission: 'Pending Inspection',
              suspension: 'Pending Inspection',
              airConditioning: 'Pending Inspection',
              frame: 'Pending Inspection',
            },
            panelMarks: {},
          },
        });
      }

      // 2. Advance order to vehicle_purchased via logistics handler
      await props.onUpdateOrderLogistics({
        order,
        milestone: 'vehicle_purchased',
        vesselName: order.vesselName,
        voyageNumber: order.voyageNumber,
        blNumber: order.blNumber,
        etdDate: order.etdDate,
        etaDate: order.etaDate,
        scheduleIsEstimate: order.scheduleIsEstimate,
      });

      onNotify(
        `Auction WON recorded for ${order.orderNumber}. Vehicle ${linkedVehicleId ? 'reserved in Inventory' : 'linked'} and order advanced to Vehicle Purchased.`
      );
    } finally {
      setProcessingAuctionOutcome(false);
    }
  };

  const handleMarkAuctionLost = async (order: ExportOrder) => {
    setProcessingAuctionOutcome(true);
    try {
      await props.onPostOrderMessage({
        order,
        body: `Auction Update: Lot ${order.vehicleStockCode} exceeded authorized max bid ceiling (${fmt(order.authorizedMaxBidUsd)}) and was marked Lost. We will shortlist alternative units for your review.`,
        isInternalStaffOnly: false,
      });
      onNotify(`Auction marked Lost for ${order.orderNumber} and customer notified.`);
    } finally {
      setProcessingAuctionOutcome(false);
    }
  };

  const handleDashboardQuickAction = (actionId: string) => {
    setQuickMenuOpen(false);
    switch (actionId) {
      case 'add_vehicle':
      case 'publish_vehicle':
        if (can('inventory', 'create')) {
          setEditingVehicle(null);
          setIsImportMode(false);
          setActiveSection('inventory');
          setVehicleModalOpen(true);
        } else {
          setActiveSection('inventory');
        }
        break;
      case 'add_customer':
      case 'add_lead':
        setActiveSection('crm');
        break;
      case 'create_quotation':
        setActiveSection('crm');
        break;
      case 'create_order':
        setActiveSection('orders');
        break;
      case 'proforma_invoice':
      case 'commercial_invoice':
      case 'record_payment':
      case 'record_expense':
        setActiveSection('accounts');
        break;
      case 'create_shipment':
        setActiveSection('logistics');
        break;
      case 'auction_bid':
        setActiveSection('auctions');
        break;
      case 'add_employee':
        setActiveSection('hr');
        break;
      case 'create_user':
        setActiveSection('users');
        break;
      case 'upload_document':
        setActiveSection('documents');
        break;
      case 'create_announcement':
      case 'update_website':
        setActiveSection('cms');
        break;
      case 'generate_report':
        setActiveSection('reports');
        break;
      default:
        setActiveSection('dashboard');
    }
  };

  // Account Suspension Lockout
  if (staffProfile?.accountStatus === 'suspended') {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
        <div className="max-w-md w-full auzio-card p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-[#DC2626] text-white flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h1 className="text-[20px] font-bold text-[#111827]">Account Access Deactivated</h1>
          <p className="text-[14px] text-[#6B7280]">
            Your Auzio Traders staff account has been deactivated. All internal dashboard and database permissions have been revoked.
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
            <button type="button" onClick={onSignOut} className="auzio-btn-primary">
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
            <button type="button" onClick={onExitConsole} className="auzio-btn-secondary">
              Return to Website
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Non-staff fallback
  if (!isAuthorizedStaff) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
        <div className="max-w-md w-full auzio-card p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-[#0B1B33] text-white flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6 text-[#C8102E]" />
          </div>
          <h1 className="text-[20px] font-bold text-[#111827]">Auzio Traders Staff Console</h1>
          <p className="text-[14px] text-[#6B7280]">
            This workspace is restricted to authorized Auzio Traders team members. Please sign in with your staff account.
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
            <button type="button" onClick={onOpenStaffLogin} className="auzio-btn-primary">
              <Lock className="w-4 h-4" />
              Sign In
            </button>
            <button type="button" onClick={onExitConsole} className="auzio-btn-secondary">
              Return to Website
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeNavMeta = flatNavItems.find((n) => n.id === activeSection) || flatNavItems[0];
  const activeNavGroup = navGroups.find((g) => g.items.some((i) => i.id === activeSection));
  const roleLabel = role !== 'visitor' ? ROLE_METADATA[role]?.label || role : 'Staff';
  const healthOverall = systemHealth?.overall || (props.isLiveFirestoreMode && liveFx.ok ? 'online' : 'degraded');
  const staffInitials = (staffProfile?.displayName || 'Team Member')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'AT';

  // Sales Executive / Sales Rep: Zero-sidebar single-page workspace with unified 56px top nav bar
  if (role === 'sales') {
    return (
      <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
        <SalesRepDashboardPanel
          role={role}
          staffProfile={staffProfile}
          currency={currency}
          fxRates={fxRates}
          settings={settings}
          users={users}
          vehicles={vehicles}
          orders={orders}
          documents={documents}
          quotations={quotations}
          inquiries={inquiries}
          sourcingRequests={sourcingRequests}
          salesTargets={salesTargets}
          financeRecords={financeRecords}
          onNotify={onNotify}
          onExitConsole={onExitConsole}
          onSignOut={onSignOut}
          staffInitials={staffInitials}
          externalNavRequest={salesRepExternalNav}
          notificationBell={
            <NotificationBellDropdown
              open={notificationsOpen}
              onToggle={() => setNotificationsOpen((o) => !o)}
              onClose={() => setNotificationsOpen(false)}
              notifications={notifications}
              readIds={readNotificationIds}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onSelectNotification={handleSelectNotification}
              soundEnabled={soundEnabled}
              onToggleSound={toggleSound}
              onTestSound={testSound}
              compact={true}
            />
          }
        />
        <LiveNotificationToastStack
          toasts={liveToasts}
          onDismiss={dismissLiveToast}
          onSelect={handleSelectNotification}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A]">
      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-xs lg:hidden"
        />
      )}

      {/* Refined 220px Light Rail Sidebar (Linear / Stripe aesthetic) */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen flex flex-col bg-white text-slate-700 border-r border-slate-200 transition-all duration-200 shrink-0 ${
          sidebarCollapsed ? 'lg:w-[68px]' : 'lg:w-[220px]'
        } w-[220px] ${mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand Header (56px aligned with top bar) */}
        <div className="h-14 px-3 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onExitConsole}
            title={`Return to ${settings.companyName || 'Auzio Traders'} website`}
            className="flex items-center gap-2 min-w-0 cursor-pointer hover:opacity-80 transition-opacity text-left bg-transparent border-0 p-0"
          >
            <img
              src={settings.logoUrl || OFFICIAL_LOGO_URL}
              alt={settings.companyName || 'Auzio Traders'}
              className={`${sidebarCollapsed ? 'h-6 w-6' : 'h-7 w-auto max-w-[92px]'} object-contain shrink-0`}
            />
            {!sidebarCollapsed && (
              <div className="leading-tight truncate">
                <div className="text-[13.5px] font-semibold tracking-tight text-slate-900 truncate">
                  {settings.companyName || 'Auzio Traders'}
                </div>
              </div>
            )}
          </button>
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            aria-label="Close menu"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="hidden lg:flex p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? (
              <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
            ) : (
              <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
            )}
          </button>
        </div>

        {/* Grouped Light Rail Navigation */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3.5 space-y-5">
          {navGroups.map((grp) => (
            <div key={grp.group} className="space-y-0.5">
              {!sidebarCollapsed && (
                <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {grp.group}
                </div>
              )}
              {grp.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={sidebarCollapsed ? item.label : undefined}
                    onClick={() => {
                      setActiveSection(item.id);
                      setMobileSidebarOpen(false);
                    }}
                    className={`w-full h-9 flex items-center justify-between gap-2 px-2.5 rounded-lg text-[13.5px] transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-slate-100 text-slate-900 font-medium'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-normal'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${isActive ? 'text-slate-900' : 'text-slate-400'}`}
                        strokeWidth={1.75}
                      />
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!sidebarCollapsed && item.badge ? (
                      <span className="px-1.5 py-0.5 text-[11px] font-medium rounded-full bg-rose-50 text-rose-700 border border-rose-200 tabular-nums leading-none">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom User Card (Clean Light Surface) */}
        <div className="p-2.5 border-t border-slate-200 space-y-2 shrink-0 bg-white">
          <div className={`flex items-center gap-2.5 px-2 py-2 rounded-lg bg-slate-50 border border-slate-200/80 ${sidebarCollapsed ? 'justify-center' : ''}`}>
            <span className="w-7 h-7 rounded-full bg-slate-900 text-white text-[11px] font-semibold flex items-center justify-center shrink-0">
              {staffInitials}
            </span>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="text-[12.5px] font-semibold text-slate-900 truncate">
                  {staffProfile?.displayName || 'Team Member'}
                </div>
                <div className="text-[11px] text-slate-500 truncate">{roleLabel}</div>
              </div>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onExitConsole}
              title="Return to Public Website"
              className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-2 text-[12px] font-medium text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              {!sidebarCollapsed && <span>Website</span>}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              title="Sign Out"
              aria-label="Sign Out"
              className="w-8 h-8 inline-flex items-center justify-center text-slate-500 hover:text-rose-600 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 rounded-lg cursor-pointer transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* 56px White Architectural Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={handleBackNavigation}
              title="Go back to previous view"
              aria-label="Go back"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[12px] font-medium text-slate-700 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.75} />
              <span className="hidden sm:inline">Back</span>
            </button>
            <div className="min-w-0 flex items-center gap-1.5 text-[13.5px] truncate">
              {activeNavGroup && (
                <>
                  <span className="text-slate-400 font-medium hidden sm:inline">
                    {activeNavGroup.group}
                  </span>
                  <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                    /
                  </span>
                </>
              )}
              <h1 className="text-[15px] font-semibold tracking-tight text-slate-900 leading-tight truncate">
                {activeNavMeta?.label || 'Dashboard'}
              </h1>
            </div>
          </div>

          {/* Center: Global Search (max-width 420px) */}
          <div className="relative flex-1 max-w-[420px] hidden md:block">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.75} />
            <input
              type="text"
              value={universalSearch}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => setUniversalSearch(e.target.value)}
              placeholder="Search orders, chassis, leads, invoices..."
              className="h-9 w-full pl-9 pr-3 rounded-lg border border-slate-200 bg-slate-50/80 text-[13px] text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-slate-400 focus:outline-none transition-colors"
            />
            {searchFocused && universalSearch.trim().length >= 2 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden z-50">
                {universalResults.length === 0 ? (
                  <div className="p-4 text-[13px] text-slate-500 text-center">
                    No matching records for &ldquo;{universalSearch}&rdquo;
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                    {universalResults.map((res) => (
                      <button
                        key={res.id}
                        type="button"
                        onMouseDown={() => {
                          setActiveSection(res.section);
                          res.onSelect?.();
                          setUniversalSearch('');
                          setSearchFocused(false);
                        }}
                        className="w-full text-left px-4 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-slate-900 truncate">
                            {res.title}
                          </div>
                          <div className="text-[12px] text-slate-500 truncate">{res.subtitle}</div>
                        </div>
                        <span className="text-[11px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md shrink-0">
                          {res.category}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Controls: Single Primary Red CTA, Notifications, User Avatar */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setQuickMenuOpen((o) => !o);
                  setNotificationsOpen(false);
                  setProfileMenuOpen(false);
                }}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
              >
                <Plus className="w-4 h-4" strokeWidth={2} />
                <span className="hidden sm:inline">Quick Action</span>
              </button>
              {quickMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 w-56 bg-white border border-slate-200 rounded-xl shadow-lg z-50 overflow-hidden text-[13px]">
                  {[
                    { id: 'add_vehicle', label: 'Add Vehicle to Stock', mod: 'inventory' as AdminModuleKey, act: 'create' as const },
                    { id: 'add_lead', label: 'CRM & Leads', mod: 'crm' as AdminModuleKey, act: 'view' as const },
                    { id: 'create_quotation', label: 'Create Quotation', mod: 'sales' as AdminModuleKey, act: 'create' as const },
                    { id: 'create_order', label: 'New Export Order', mod: 'orders' as AdminModuleKey, act: 'create' as const },
                    { id: 'create_shipment', label: 'New Container Shipment', mod: 'logistics' as AdminModuleKey, act: 'edit' as const },
                    { id: 'record_payment', label: 'Invoice / Payment', mod: 'accounts' as AdminModuleKey, act: 'create' as const },
                    { id: 'upload_document', label: 'Upload Export Document', mod: 'documents' as AdminModuleKey, act: 'create' as const },
                  ]
                    .filter((item) => can(item.mod, item.act))
                    .map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleDashboardQuickAction(item.id)}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-[#F7F8FA] text-[#111827] font-medium cursor-pointer"
                      >
                        {item.label}
                      </button>
                    ))}
                </div>
              )}
            </div>

            {/* Real-Time Notifications Bell & Sound Controls */}
            <NotificationBellDropdown
              open={notificationsOpen}
              onToggle={() => {
                setNotificationsOpen((o) => !o);
                setProfileMenuOpen(false);
                setQuickMenuOpen(false);
              }}
              onClose={() => setNotificationsOpen(false)}
              notifications={notifications}
              readIds={readNotificationIds}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onSelectNotification={handleSelectNotification}
              soundEnabled={soundEnabled}
              onToggleSound={toggleSound}
              onTestSound={testSound}
            />

            {/* Subtle System Status (Dot + Text) */}
            <button
              type="button"
              onClick={() => {
                if (can('api_integrations', 'view') || can('settings', 'view')) {
                  setActiveSection('integrations');
                }
              }}
              className="hidden xl:inline-flex items-center gap-1.5 px-2.5 h-10 rounded-[10px] text-[13px] font-medium text-[#6B7280] hover:text-[#111827] hover:bg-[#F7F8FA] cursor-pointer"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  healthOverall === 'online'
                    ? 'bg-[#16A34A]'
                    : healthOverall === 'degraded'
                      ? 'bg-[#D97706]'
                      : 'bg-[#DC2626]'
                }`}
              />
              <span>
                {healthOverall === 'online'
                  ? 'Online'
                  : healthOverall === 'degraded'
                    ? 'Degraded'
                    : 'Offline'}
              </span>
            </button>

            {/* User Avatar Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen((o) => !o);
                  setNotificationsOpen(false);
                  setQuickMenuOpen(false);
                }}
                className="flex items-center gap-2 h-10 pl-2 pr-3 rounded-[10px] border border-[#E5E7EB] hover:bg-[#F7F8FA] cursor-pointer"
              >
                <span className="w-7 h-7 rounded-full bg-[#0B1B33] text-white text-[12px] font-semibold flex items-center justify-center">
                  {staffInitials}
                </span>
                <span className="hidden sm:inline text-[13px] font-semibold text-[#111827] max-w-[110px] truncate">
                  {staffProfile?.displayName || 'Staff'}
                </span>
              </button>
              {profileMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-60 bg-white border border-[#E5E7EB] rounded-xl shadow-xl z-50 overflow-hidden text-[13px]">
                  <div className="px-4 py-3 border-b border-[#E5E7EB]">
                    <div className="font-semibold text-[#111827] truncate">
                      {staffProfile?.displayName}
                    </div>
                    <div className="text-[12px] text-[#6B7280] truncate">{staffProfile?.email}</div>
                    <div className="text-[12px] font-semibold text-[#C8102E] mt-0.5">{roleLabel}</div>
                  </div>
                  {can('settings', 'view') && (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setActiveSection('settings');
                      }}
                      className="w-full text-left px-4 py-2.5 hover:bg-[#F7F8FA] text-[#111827] cursor-pointer"
                    >
                      Settings &amp; Audit Log
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onExitConsole();
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#F7F8FA] text-[#111827] cursor-pointer"
                  >
                    Return to Public Website
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onSignOut();
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#FEF2F2] text-[#DC2626] font-semibold border-t border-[#E5E7EB] cursor-pointer"
                  >
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Workspace (Full-width max-w-[1600px], balanced 24px padding, #F8FAFC canvas) */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          {/* 1. DASHBOARD */}
          {activeSection === 'dashboard' && (
            <ExecutiveDashboardPanel
              role={role}
              staffProfile={staffProfile}
              currency={currency}
              fxRates={fxRates}
              settings={settings}
              liveFx={liveFx}
              aisStatus={aisStatus}
              integrationConfig={integrationConfig}
              isLiveFirestoreMode={props.isLiveFirestoreMode}
              vehicles={vehicles}
              users={users}
              sourcingRequests={sourcingRequests}
              quotations={quotations}
              orders={orders}
              inquiries={inquiries}
              financeRecords={financeRecords}
              hrEmployees={hrEmployees}
              leaveRequests={hrLeaveRequests}
              teamTasks={teamTasks}
              salesTargets={salesTargets}
              vessels={vessels}
              containers={containers}
              documents={documents}
              auditLogs={auditLogs}
              testimonials={testimonials}
              landingContent={landingContent}
              approvalHandlers={{
                onApprovePayment: async (rec) => {
                  await onUpdateFinanceStatus(rec.id, {
                    status: 'reconciled',
                    reconciled: true,
                    notes: `${rec.notes ? `${rec.notes} | ` : ''}Approved by ${staffProfile?.displayName || 'Finance'}`,
                  });
                },
                onRejectPayment: async (rec, reason) => {
                  await onUpdateFinanceStatus(rec.id, {
                    status: 'overdue',
                    reconciled: false,
                    notes: `REJECTED (${new Date().toISOString().slice(0, 10)}): ${reason}`,
                  });
                },
                onApproveLeave: async (req) => {
                  await onReviewHrLeave(req.id, 'approved');
                },
                onRejectLeave: async (req, reason) => {
                  await onReviewHrLeave(req.id, 'rejected', reason);
                },
                onApproveCustomerVerification: async (u) => {
                  await onUpdateUserRole(u.uid, {
                    role: u.role,
                    verified: true,
                    assignedRepName: u.assignedRepName || staffProfile?.displayName || '',
                    assignedRepEmail: u.assignedRepEmail || staffProfile?.email || '',
                    accountStatus: 'active',
                  });
                },
                onRejectCustomerVerification: async (u, reason) => {
                  await onUpdateUserRole(u.uid, {
                    role: u.role,
                    verified: false,
                    assignedRepName: u.assignedRepName || '',
                    assignedRepEmail: u.assignedRepEmail || '',
                    accountStatus: 'suspended',
                  });
                  onNotify(`Verification rejected for ${u.displayName}: ${reason}`);
                },
                onApproveTestimonial: async (t) => {
                  await onSaveTestimonial(
                    {
                      customerName: t.customerName,
                      country: t.country,
                      vehiclePurchased: t.vehiclePurchased,
                      photoUrl: t.photoUrl,
                      rating: t.rating,
                      reviewText: t.reviewText,
                      verified: true,
                      approved: true,
                    },
                    t.id
                  );
                },
                onRejectTestimonial: async (t, reason) => {
                  await onDeleteTestimonial(t.id);
                  onNotify(`Review archived: ${reason}`);
                },
                onConvertApprovedQuote: async (q) => {
                  await onConvertQuoteToOrder(q);
                },
                onRequestApprovalInfo: async (title, details, assignee) => {
                  await onCreateTeamTask({
                    title: title.slice(0, 140),
                    description: details.slice(0, 800),
                    department: 'Management',
                    assignedToName: assignee || staffProfile?.displayName || 'Operations',
                    priority: 'high',
                    status: 'todo',
                    dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
                    createdByUid: staffProfile?.uid || 'admin',
                    createdByName: staffProfile?.displayName || 'Staff',
                  });
                  onNotify(`Follow-up task created for "${title}".`);
                },
              }}
              onCreateTask={onCreateTeamTask}
              onUpdateTaskDetails={onUpdateTeamTaskDetails}
              onRefreshDashboard={async () => {
                await Promise.allSettled([onRefreshFx(), onRefreshAisStatus()]);
                onNotify('Dashboard synced with live feeds.');
              }}
              onRefreshFx={onRefreshFx}
              onRefreshAis={onRefreshAisStatus}
              onNavigateSection={(sec, opts) => {
                if (opts?.search && sec === 'inventory') setInvSearch(opts.search);
                setActiveSection(sec as ConsoleSection);
              }}
              onQuickAction={handleDashboardQuickAction}
              onGenerateDailyAiReport={() => {
                setAiPreset({
                  tool: 'daily_report',
                  prompt:
                    'Generate today’s Daily Business Report covering pending quotations, orders, shipping pipeline, and top 3 priorities.',
                });
                setActiveSection('ai');
              }}
              onDownloadBackup={() => void handleDownloadFullBackup()}
            />
          )}

          {/* 2. CRM & LEADS */}
          {activeSection === 'crm' && (
            <CrmSalesPanel
              mode="crm"
              currentRole={role}
              currentUser={staffProfile}
              kycSubmissions={kycSubmissions}
              onToast={onNotify}
              currency={currency}
              fxRates={fxRates}
              users={users}
              inquiries={inquiries}
              sourcingRequests={sourcingRequests}
              quotations={quotations}
              orders={orders}
              documents={documents}
              vehicles={vehicles}
              salesTargets={salesTargets}
              financeRecords={financeRecords}
              companySettings={settings}
              canCreate={can('crm', 'create')}
              canEdit={can('crm', 'edit')}
              canDelete={can('crm', 'delete')}
              canExport={can('crm', 'export')}
              onUpdateInquiry={onUpdateInquiry}
              onCreateQuotation={onCreateQuotation}
              onConvertQuoteToOrder={onConvertQuoteToOrder}
              onSaveSalesTarget={onSaveSalesTarget}
              onDeleteSalesTarget={onDeleteSalesTarget}
              onOpenAiFollowup={(prompt) => {
                setAiPreset({ tool: 'sales_followup', prompt });
                setActiveSection('ai');
              }}
            />
          )}

          {/* 3. SALES */}
          {activeSection === 'sales' && (
            <CrmSalesPanel
              mode="sales"
              currentRole={role}
              currentUser={staffProfile}
              onToast={onNotify}
              currency={currency}
              fxRates={fxRates}
              users={users}
              inquiries={inquiries}
              sourcingRequests={sourcingRequests}
              quotations={quotations}
              orders={orders}
              vehicles={vehicles}
              salesTargets={salesTargets}
              canCreate={can('sales', 'create')}
              canEdit={can('sales', 'edit')}
              canDelete={can('sales', 'delete')}
              canExport={can('sales', 'export')}
              onUpdateInquiry={onUpdateInquiry}
              onCreateQuotation={onCreateQuotation}
              onConvertQuoteToOrder={onConvertQuoteToOrder}
              onSaveSalesTarget={onSaveSalesTarget}
              onDeleteSalesTarget={onDeleteSalesTarget}
              onOpenAiFollowup={(prompt) => {
                setAiPreset({ tool: 'sales_followup', prompt });
                setActiveSection('ai');
              }}
            />
          )}

          {/* 4. INVENTORY */}
          {activeSection === 'inventory' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-[24px] font-bold text-[#111827] tracking-tight">Inventory</h2>
                  <p className="text-[14px] text-[#6B7280] mt-0.5">
                    Yard stock, days-in-stock tracking, UK landed estimates, and reservation approvals.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canCreateInventory && (
                    <>
                      <label className="auzio-btn-secondary cursor-pointer">
                        <Upload className="w-4 h-4" />
                        <span>{importingCsv ? 'Importing...' : 'CSV Bulk Import'}</span>
                        <input
                          type="file"
                          accept=".csv,text/csv"
                          onChange={(e) => void handleInventoryCsvImport(e.target.files?.[0] || null)}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingVehicle(null);
                          setIsImportMode(false);
                          setVehicleModalOpen(true);
                        }}
                        className="auzio-btn-primary"
                      >
                        <Plus className="w-4 h-4" />
                        Add Vehicle
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Status Tabs with Real Counts */}
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'ALL', label: `All (${invCounts.all})` },
                    { id: 'available', label: `Available (${invCounts.available})` },
                    { id: 'reserved', label: `Reserved (${invCounts.reserved})` },
                    { id: 'sold', label: `Sold (${invCounts.sold})` },
                    { id: 'archived', label: `Archived (${invCounts.archived})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setInvStatusFilter(t.id);
                      setInvPage(1);
                    }}
                    className={`px-3.5 py-2 text-[13px] font-semibold rounded-lg cursor-pointer ${
                      invStatusFilter === t.id
                        ? 'bg-[#0B1B33] text-white'
                        : 'bg-white border border-[#E5E7EB] text-[#6B7280] hover:text-[#111827]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Filters Row */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search className="w-4 h-4 text-[#6B7280] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={invSearch}
                    onChange={(e) => {
                      setInvSearch(e.target.value);
                      setInvPage(1);
                    }}
                    placeholder="Search stock code, make, model, chassis..."
                    className="auzio-input w-full pl-10"
                  />
                </div>
                <select
                  value={invMakeFilter}
                  onChange={(e) => {
                    setInvMakeFilter(e.target.value);
                    setInvPage(1);
                  }}
                  className="auzio-input"
                >
                  <option value="ALL">All Makes</option>
                  {invMakes.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <select
                  value={invSteeringFilter}
                  onChange={(e) => {
                    setInvSteeringFilter(e.target.value);
                    setInvPage(1);
                  }}
                  className="auzio-input"
                >
                  <option value="ALL">All Steering</option>
                  <option value="RHD">RHD (UK)</option>
                  <option value="LHD">LHD</option>
                </select>
                <select
                  value={invPortFilter}
                  onChange={(e) => {
                    setInvPortFilter(e.target.value);
                    setInvPage(1);
                  }}
                  className="auzio-input"
                >
                  <option value="ALL">All JP Ports</option>
                  {['Yokohama', 'Nagoya', 'Osaka', 'Kobe', 'Hakata'].map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              {filteredVehicles.length === 0 ? (
                <EmptyState
                  icon={<Car className="w-6 h-6" />}
                  title="No vehicles match your filters"
                  description="Add a vehicle to yard stock or adjust your status and make filters."
                  actionLabel={canCreateInventory ? 'Add Vehicle' : undefined}
                  onAction={
                    canCreateInventory
                      ? () => {
                          setEditingVehicle(null);
                          setIsImportMode(false);
                          setVehicleModalOpen(true);
                        }
                      : undefined
                  }
                />
              ) : (
                <div className="auzio-card overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[13px]">
                      <thead className="bg-[#F7F8FA] border-b border-[#E5E7EB] text-[12px] text-[#6B7280] sticky top-0">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Vehicle</th>
                          <th className="px-4 py-3 font-semibold">Port &amp; Age</th>
                          <th className="px-4 py-3 font-semibold">Specs</th>
                          <th className="px-4 py-3 font-semibold text-right">Selling Price (JPY ¥)</th>
                          <th className="px-4 py-3 font-semibold">Status</th>
                          <th className="px-4 py-3 font-semibold text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E7EB]">
                        {pagedVehicles.map((v) => {
                          const days = getDaysInStock(v.createdAt);
                          const exactJpy = getVehicleFixedPriceJpy(v, fxRates.JPY || 152);
                          const pendingRes = v.reservationStatus === 'pending';
                          return (
                            <tr
                              key={v.id}
                              onClick={() => {
                                if (!canEditInventory) return;
                                setEditingVehicle(v);
                                setIsImportMode(false);
                                setVehicleModalOpen(true);
                              }}
                              title={canEditInventory ? `Click to edit ${v.stockCode}` : undefined}
                              className={`hover:bg-[#F7F8FA] transition-colors ${canEditInventory ? 'cursor-pointer' : ''}`}
                            >
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-3">
                                  {v.images[0] ? (
                                    <div className="w-14 h-10 rounded-md overflow-hidden border border-[#E5E7EB] shrink-0">
                                      <VehicleImage
                                        src={v.images[0]}
                                        alt={v.model}
                                        className="w-full h-full object-cover"
                                      />
                                    </div>
                                  ) : (
                                    <div className="w-14 h-10 rounded-md bg-[#F7F8FA] border border-[#E5E7EB] flex items-center justify-center text-[#6B7280] shrink-0">
                                      <Car className="w-4 h-4" />
                                    </div>
                                  )}
                                  <div>
                                    <div className="text-[12px] font-semibold text-[#C8102E] tabular-nums">
                                      {v.stockCode}
                                      {v.showOnWebsite === false && (
                                        <span className="ml-1.5 text-[#6B7280] font-normal">(Hidden)</span>
                                      )}
                                    </div>
                                    <div className="font-semibold text-[#111827]">
                                      {v.year} {v.make} {v.model}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-3 text-[12px] text-[#6B7280]">
                                <div className="font-medium text-[#111827]">{v.originPort}</div>
                                <div className="tabular-nums">
                                  {days !== null ? `${days}d in stock` : '—'}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-[12px] text-[#6B7280] tabular-nums">
                                <div>{v.mileageKm.toLocaleString()} km · {v.steering}</div>
                                <div>Grade {v.auctionReport?.exteriorGrade || '—'} · {v.chassisCode}</div>
                              </td>
                              <td className="px-4 py-3 text-right tabular-nums">
                                <div className="font-bold text-[#111827]">
                                  ¥{exactJpy.toLocaleString()}
                                </div>
                              </td>
                              <td className="px-4 py-3 space-y-1">
                                <StatusBadge
                                  label={v.archived ? 'Archived' : v.status}
                                  tone={
                                    v.archived
                                      ? 'neutral'
                                      : v.status === 'available'
                                        ? 'green'
                                        : v.status === 'reserved'
                                          ? 'amber'
                                          : 'blue'
                                  }
                                />
                                {pendingRes && (
                                  <div className="text-[11px] text-[#D97706] font-semibold">
                                    Res. req by {v.reservationRequestedByName || 'Sales Rep'}
                                  </div>
                                )}
                              </td>
                              <td
                                className="px-4 py-3 text-right"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => void handleShareVehicleSpec(v)}
                                    title="Copy customer spec sheet (no cost)"
                                    className="p-1.5 text-[#6B7280] hover:text-[#111827] hover:bg-slate-100 rounded-md cursor-pointer"
                                  >
                                    <Copy className="w-4 h-4" />
                                  </button>

                                  {/* Reservation holds for sales reps are handled inside the dedicated Sales Rep workspace */}

                                  {pendingRes && isManagerPlusRole(role) && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          await decideVehicleReservation({
                                            vehicle: v,
                                            approve: true,
                                            actorName: staffProfile?.displayName || 'Manager',
                                            actorRole: role,
                                          });
                                          onNotify(`Approved reservation for ${v.stockCode}.`);
                                        }}
                                        className="px-2 py-1 text-[11px] font-semibold bg-[#16A34A] text-white rounded cursor-pointer"
                                      >
                                        Approve Hold
                                      </button>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          await decideVehicleReservation({
                                            vehicle: v,
                                            approve: false,
                                            actorName: staffProfile?.displayName || 'Manager',
                                            actorRole: role,
                                          });
                                          onNotify(`Declined reservation for ${v.stockCode}.`);
                                        }}
                                        className="px-2 py-1 text-[11px] font-semibold bg-red-50 text-[#DC2626] border border-red-200 rounded cursor-pointer"
                                      >
                                        Decline
                                      </button>
                                    </>
                                  )}

                                  {canEditInventory && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingVehicle(v);
                                        setIsImportMode(false);
                                        setVehicleModalOpen(true);
                                      }}
                                      title="Edit vehicle"
                                      aria-label={`Edit ${v.stockCode}`}
                                      className="p-1.5 text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100 rounded-md cursor-pointer"
                                    >
                                      <Edit3 className="w-4 h-4" />
                                    </button>
                                  )}

                                  {canEditInventory && (
                                    <button
                                      type="button"
                                      onClick={() => void onArchiveVehicle(v)}
                                      title={v.status === 'archived' ? 'Restore vehicle' : 'Archive vehicle'}
                                      aria-label={v.status === 'archived' ? `Restore ${v.stockCode}` : `Archive ${v.stockCode}`}
                                      className="p-1.5 text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100 rounded-md cursor-pointer"
                                    >
                                      <Archive className="w-4 h-4" />
                                    </button>
                                  )}

                                  {isSuperAdmin && (
                                    <button
                                      type="button"
                                      onClick={() => setDeletingVehicle(v)}
                                      title="Delete vehicle permanently"
                                      aria-label={`Delete ${v.stockCode}`}
                                      className="p-1.5 text-[#DC2626] hover:bg-red-50 rounded-md cursor-pointer"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar
                    page={invPage}
                    pageSize={INV_PAGE_SIZE}
                    totalItems={filteredVehicles.length}
                    onPageChange={setInvPage}
                  />
                </div>
              )}
            </div>
          )}

          {/* 5. AUCTIONS */}
          {activeSection === 'auctions' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-[24px] font-bold text-[#111827] tracking-tight">Auctions</h2>
                  <p className="text-[14px] text-[#6B7280] mt-0.5">
                    Source auction lots, enforce Max Bid Ceilings, and convert Won auctions straight into Inventory &amp; Orders.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { id: 'sourcing', label: `Sourcing Requests (${sourcingRequests.length})` },
                    { id: 'bidding', label: 'Bid Ceiling & Outcomes' },
                    { id: 'import', label: 'Live Auction Feed' },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setAuctionSubTab(t.id as 'import' | 'sourcing' | 'bidding')}
                      className={`px-3.5 py-2 text-[13px] font-semibold rounded-lg cursor-pointer ${
                        auctionSubTab === t.id
                          ? 'bg-[#0B1B33] text-white'
                          : 'bg-white text-[#6B7280] border border-[#E5E7EB]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {auctionSubTab === 'import' && (
                <div className="auzio-card p-5">
                  <StaffAuctionImportPanel
                    currency={currency}
                    settings={settings}
                    onImportLot={(lot) => {
                      setEditingVehicle(lot);
                      setIsImportMode(true);
                      setVehicleModalOpen(true);
                    }}
                  />
                </div>
              )}

              {auctionSubTab === 'bidding' && (
                <div className="max-w-2xl bg-white border border-slate-200 rounded-xl shadow-xs p-6 space-y-5">
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-rose-600 uppercase tracking-wider">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Enforced Max Bid Ceiling Guard &amp; Auction Outcome</span>
                  </div>
                  <p className="text-[13px] text-slate-600 leading-relaxed">
                    Any proposed bid exceeding the buyer&apos;s authorized ceiling is blocked automatically and logged. Marking an auction <strong className="text-slate-900">Won</strong> automatically reserves the vehicle in Inventory and advances the Order to <em>Vehicle Purchased</em>.
                  </p>
                  <div className="space-y-4">
                    <div>
                      <label className="block text-[12px] font-medium text-slate-600 mb-1">Target Export Order</label>
                      <select
                        value={bidOrderId}
                        onChange={(e) => {
                          setBidOrderId(e.target.value);
                          setBidGuardResult(null);
                        }}
                        className="auzio-input"
                      >
                        <option value="">Select Order...</option>
                        {orders
                          .filter((o) => !o.archived)
                          .map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.orderNumber} — {o.vehicleTitle} (Max Ceiling: ¥
                              {Math.round(o.authorizedMaxBidUsd * (fxRates.JPY || 152)).toLocaleString()})
                            </option>
                          ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[12px] font-medium text-slate-600 mb-1">
                        Proposed Auction Bid (USD Equiv.)
                      </label>
                      <input
                        type="number"
                        min={500}
                        step="any"
                        value={bidAmountUsd}
                        onChange={(e) => setBidAmountUsd(Number(e.target.value))}
                        className="auzio-input tabular-nums font-semibold"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        disabled={!can('auctions', 'approve') || !bidOrderId}
                        onClick={async () => {
                          const target = orders.find((o) => o.id === bidOrderId);
                          if (!target) return;
                          const res = await onPlaceAuctionBid(target, bidAmountUsd);
                          setBidGuardResult({
                            ok: res.ok,
                            text: res.ok
                              ? `Bid approved within ceiling and logged.`
                              : res.error || 'Bid blocked.',
                          });
                        }}
                        className="auzio-btn-primary flex-1"
                      >
                        Validate &amp; Submit Bid
                      </button>
                      <button
                        type="button"
                        disabled={!can('auctions', 'approve') || !bidOrderId || processingAuctionOutcome}
                        onClick={() => {
                          const target = orders.find((o) => o.id === bidOrderId);
                          if (target) void handleMarkAuctionWon(target);
                        }}
                        className="auzio-btn-secondary border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                      >
                        Mark Won
                      </button>
                      <button
                        type="button"
                        disabled={!can('auctions', 'approve') || !bidOrderId || processingAuctionOutcome}
                        onClick={() => {
                          const target = orders.find((o) => o.id === bidOrderId);
                          if (target) void handleMarkAuctionLost(target);
                        }}
                        className="auzio-btn-secondary"
                      >
                        Mark Lost
                      </button>
                    </div>
                    {bidGuardResult && (
                      <div
                        className={`p-3.5 rounded-lg text-[12.5px] flex items-start gap-2 border ${
                          bidGuardResult.ok
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                        }`}
                      >
                        {bidGuardResult.ok ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                        )}
                        <span>{bidGuardResult.text}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {auctionSubTab === 'sourcing' && (
                <div className="space-y-4">
                  {sourcingRequests.length === 0 ? (
                    <EmptyState
                      icon={<Gavel className="w-6 h-6" />}
                      title="No sourcing requests yet"
                      description="Customer vehicle requests submitted from the website or Customer Portal appear here."
                    />
                  ) : (
                    sourcingRequests.map((req) => (
                      <div key={req.id} className="auzio-card p-5 space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E7EB] pb-3">
                          <div>
                            <div className="text-[12px] font-semibold text-[#C8102E] tabular-nums">
                              {req.requestCode} · {req.customerCompany} ({req.customerName})
                            </div>
                            <h3 className="text-[16px] font-semibold text-[#111827] mt-0.5">
                              {req.yearMin}–{req.yearMax} {req.make} {req.model} (Qty {req.quantity})
                            </h3>
                            <div className="text-[12px] text-[#6B7280] mt-1 tabular-nums">
                              Max Budget: <strong className="text-[#111827]">{fmt(req.maxBudgetUsd)}</strong> ·
                              Max {req.mileageMaxKm.toLocaleString()} km · Grade {req.gradePref} ·
                              Port: {getPortById(req.destinationPortId).name}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <StatusBadge label={req.status.replace('_', ' ')} tone="blue" />
                            {isSuperAdmin && (
                              <>
                                <button
                                  type="button"
                                  title="Edit sourcing request"
                                  onClick={() => {
                                    setEditingSourcingReq(req);
                                    setSrEditForm({
                                      customerName: req.customerName || '',
                                      customerCompany: req.customerCompany || '',
                                      make: req.make || '',
                                      model: req.model || '',
                                      yearMin: req.yearMin || 2020,
                                      yearMax: req.yearMax || 2024,
                                      mileageMaxKm: req.mileageMaxKm || 60000,
                                      gradePref: req.gradePref || '4.5',
                                      maxBudgetUsd: req.maxBudgetUsd || 0,
                                      destinationCountry: req.destinationCountry || 'United Kingdom',
                                      destinationPortId: req.destinationPortId || 'southampton-uk',
                                      status: req.status,
                                      notes: req.notes || '',
                                    });
                                  }}
                                  className="p-1.5 rounded-md text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100 cursor-pointer"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  title="Delete sourcing request permanently"
                                  onClick={() => setDeletingSourcingReq(req)}
                                  className="p-1.5 rounded-md text-[#DC2626] hover:bg-red-50 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {req.options.length > 0 && (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            {req.options.map((o) => (
                              <div
                                key={o.id}
                                className="p-3 bg-[#F7F8FA] border border-[#E5E7EB] rounded-lg text-[12px] space-y-1"
                              >
                                <div className="flex justify-between font-semibold text-[#111827]">
                                  <span>{o.title}</span>
                                  <span className="text-[#C8102E] tabular-nums">{fmt(o.estFobUsd)}</span>
                                </div>
                                <div className="text-[#6B7280] tabular-nums">
                                  {o.auctionHouse} Lot #{o.lotNumber} · Grade {o.grade} ·{' '}
                                  {o.mileageKm.toLocaleString()} km
                                </div>
                                <p className="text-[#111827]">{o.translatedNotes}</p>
                              </div>
                            ))}
                          </div>
                        )}

                        {can('auctions', 'edit') &&
                          (optReqId === req.id ? (
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                await onAttachSourcingOption(req, {
                                  id: `opt-${Date.now()}`,
                                  title: optTitle,
                                  auctionHouse: optHouse,
                                  lotNumber: optLot,
                                  grade: optGrade,
                                  mileageKm: Number(optMileage),
                                  estFobUsd: Number(optFob),
                                  translatedNotes: optNotes,
                                });
                                setOptReqId('');
                                setOptTitle('');
                                setOptLot('');
                                setOptNotes('');
                              }}
                              className="p-4 bg-[#F7F8FA] border border-[#E5E7EB] rounded-lg space-y-3"
                            >
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <input
                                  type="text"
                                  required
                                  value={optTitle}
                                  onChange={(e) => setOptTitle(e.target.value)}
                                  placeholder="Vehicle Title *"
                                  className="auzio-input"
                                />
                                <input
                                  type="text"
                                  value={optHouse}
                                  onChange={(e) => setOptHouse(e.target.value)}
                                  placeholder="Auction House"
                                  className="auzio-input"
                                />
                                <input
                                  type="text"
                                  required
                                  value={optLot}
                                  onChange={(e) => setOptLot(e.target.value)}
                                  placeholder="Lot Number *"
                                  className="auzio-input"
                                />
                                <input
                                  type="text"
                                  value={optGrade}
                                  onChange={(e) => setOptGrade(e.target.value)}
                                  placeholder="Grade (4.5 / A)"
                                  className="auzio-input"
                                />
                                <input
                                  type="number"
                                  value={optMileage}
                                  onChange={(e) => setOptMileage(Number(e.target.value))}
                                  placeholder="Mileage km"
                                  className="auzio-input tabular-nums"
                                />
                                <input
                                  type="number"
                                  value={optFob}
                                  onChange={(e) => setOptFob(Number(e.target.value))}
                                  placeholder="Est FOB USD"
                                  className="auzio-input tabular-nums"
                                />
                              </div>
                              <textarea
                                rows={2}
                                required
                                value={optNotes}
                                onChange={(e) => setOptNotes(e.target.value)}
                                placeholder="Translated auction sheet notes..."
                                className="auzio-input w-full"
                              />
                              <div className="flex gap-2">
                                <button type="submit" className="auzio-btn-primary">
                                  Send Option to Buyer
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setOptReqId('')}
                                  className="auzio-btn-secondary"
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          ) : (
                            <div className="flex flex-wrap items-center gap-3">
                              <button
                                type="button"
                                onClick={() => setOptReqId(req.id)}
                                className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#C8102E] hover:underline cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                Attach Shortlisted Option
                              </button>
                              {can('orders', 'create') && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await createConnectedExportOrder({
                                      existingOrders: orders,
                                      existingFinance: financeRecords,
                                      customerId: req.customerId,
                                      customerName: req.customerName,
                                      customerCompany: req.customerCompany,
                                      vehicleTitle: `${req.yearMax} ${req.make} ${req.model}`,
                                      vehicleStockCode: req.requestCode,
                                      listingType: 'auction_listing',
                                      destinationCountry: req.destinationCountry || 'United Kingdom',
                                      destinationPortId: req.destinationPortId,
                                      destinationPortName: getPortById(req.destinationPortId).name,
                                      shippingMethod: 'roro',
                                      currency,
                                      fobUsd: req.maxBudgetUsd,
                                      freightUsd: 1450,
                                      inspectionUsd: 285,
                                      insuranceUsd: 180,
                                      authorizedMaxBidUsd: req.maxBudgetUsd,
                                      assignedRepUid: staffProfile?.uid || '',
                                      assignedRepName: staffProfile?.displayName || 'Staff',
                                      actorName: staffProfile?.displayName || 'Staff',
                                      actorRole: role,
                                      invoicePrefix: settings.invoicePrefix || 'AUZ-INV',
                                    });
                                    onNotify(`Created connected Export Order & Proforma from ${req.requestCode}.`);
                                  }}
                                  className="text-[12px] font-semibold text-[#0B1B33] hover:underline cursor-pointer"
                                >
                                  Convert Request → Order
                                </button>
                              )}
                            </div>
                          ))}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {/* 6. ORDERS */}
          {activeSection === 'orders' && (
            <OrdersManagerPanel
              orders={orders}
              vehicles={vehicles}
              users={users}
              financeRecords={financeRecords}
              messages={messages}
              documents={documents}
              containers={containers}
              companySettings={settings}
              currency={currency}
              rates={fxRates}
              currentUser={staffProfile}
              currentRole={role}
              canCreateOrder={can('orders', 'create')}
              canAdvanceMilestone={can('orders', 'edit')}
              initialSelectedOrderId={pendingNotifOrderId}
              onConsumedInitialOrderId={() => setPendingNotifOrderId(null)}
              onToast={onNotify}
            />
          )}

          {/* 7. LOGISTICS (CONTAINERS & SHIPMENTS) */}
          {activeSection === 'logistics' && (
            <LogisticsContainerPanel
              containers={containers}
              orders={orders}
              users={users}
              financeRecords={financeRecords}
              companySettings={settings}
              currency={currency}
              rates={fxRates}
              currentUser={staffProfile}
              currentRole={role}
              canEdit={can('logistics', 'edit')}
              onToast={onNotify}
            />
          )}

          {/* 8. DOCUMENTS VAULT */}
          {activeSection === 'documents' && (
            <DocumentVaultPanel
              documents={documents}
              orders={orders}
              containers={containers}
              users={users}
              financeRecords={financeRecords}
              currentUser={staffProfile}
              currentRole={role}
              canUpload={can('documents', 'create')}
              onToast={onNotify}
            />
          )}

          {/* 9. ACCOUNTS & FINANCE */}
          {activeSection === 'accounts' && (
            <AccountsFinancePanel
              financeRecords={financeRecords}
              orders={orders}
              containers={containers}
              vehicleInternalCosts={vehicleInternalCosts}
              companySettings={settings}
              currency={currency}
              rates={fxRates}
              currentUser={staffProfile}
              currentRole={role}
              canEdit={can('accounts', 'edit')}
              canApprove={can('accounts', 'approve')}
              canExport={can('accounts', 'export')}
              onToast={onNotify}
            />
          )}

          {/* 10. REPORTS */}
          {activeSection === 'reports' && (
            <ReportsPanel
              vehicles={vehicles}
              vehicleInternalCosts={vehicleInternalCosts}
              orders={orders}
              containers={containers}
              financeRecords={financeRecords}
              employees={hrEmployees}
              currency={currency}
              rates={fxRates}
              currentUser={staffProfile}
              currentRole={role}
              onToast={onNotify}
            />
          )}

          {/* 11. HUMAN RESOURCES */}
          {activeSection === 'hr' && (
            <HrManagementPanel
              employees={hrEmployees}
              hrPrivateMap={hrPrivateMap}
              attendanceRecords={hrAttendance}
              leaveRequests={hrLeaveRequests}
              payrollRuns={payrollRuns}
              users={users}
              orders={orders}
              rates={fxRates}
              currentUser={staffProfile}
              currentRole={role}
              canEdit={can('hr', 'edit')}
              canApprove={can('hr', 'approve')}
              onToast={onNotify}
            />
          )}

          {/* 12. TASKS */}
          {activeSection === 'tasks' && (
            <TasksPanel
              tasks={teamTasks}
              users={users}
              orders={orders}
              containers={containers}
              currentUser={staffProfile}
              currentRole={role}
              onToast={onNotify}
            />
          )}

          {/* 13. TEAM MESSAGES */}
          {activeSection === 'messages' && (
            <TeamMessagesPanel
              messages={teamMessages}
              users={users}
              currentUser={staffProfile}
              currentRole={role}
              initialChannel={pendingNotifChannel}
              initialDmPeerUid={pendingNotifDmUid}
              onConsumedInitialThread={() => {
                setPendingNotifChannel(null);
                setPendingNotifDmUid(null);
              }}
              onToast={onNotify}
            />
          )}

          {/* 14. WEBSITE CMS */}
          {activeSection === 'cms' && (
            <AdminCmsPanel
              landingContent={landingContent}
              companySettings={settings}
              cmsVersions={cmsVersions}
              testimonials={testimonials}
              currentUser={staffProfile}
              currentRole={role}
              onSaveLandingContent={onSaveLandingContent}
              onSaveCompanySettings={onSaveSettings}
              onSaveTestimonial={onSaveTestimonial}
              onDeleteTestimonial={onDeleteTestimonial}
              onOpenSettings={can('settings', 'view') ? () => setActiveSection('settings') : undefined}
              onToast={onNotify}
            />
          )}

          {/* 15. AI ASSISTANT */}
          {activeSection === 'ai' && (
            <AiAutomationPanel
              key={`${aiPreset.tool}-${aiPreset.prompt.slice(0, 20)}`}
              role={role}
              currentUser={staffProfile}
              companySettings={settings}
              vehicles={vehicles}
              users={users}
              sourcingRequests={sourcingRequests}
              quotations={quotations}
              orders={orders}
              inquiries={inquiries}
              financeRecords={financeRecords}
              initialTool={aiPreset.tool}
              initialPrompt={aiPreset.prompt}
            />
          )}

          {/* 16. USERS & ROLES */}
          {activeSection === 'users' && (
            <UsersPermissionsPanel
              users={users}
              staffInvitations={staffInvitations}
              currentUserUid={staffProfile?.uid}
              currentUserEmail={staffProfile?.email}
              currentUser={staffProfile}
              currentRole={role}
              canCreate={can('users', 'create')}
              canEdit={can('users', 'edit')}
              onUpdateUser={onUpdateUserRole}
              onCreateInvitation={onCreateStaffInvitation}
              onRevokeInvitation={onRevokeStaffInvitation}
              onToast={onNotify}
            />
          )}

          {/* 17. API INTEGRATIONS */}
          {activeSection === 'integrations' && (
            <ApiIntegrationsPanel
              role={role}
              canEditSettings={can('api_integrations', 'edit') || can('settings', 'edit')}
              canEditLogistics={can('logistics', 'edit')}
              liveFx={liveFx}
              fxCache={fxCache}
              integrationConfig={integrationConfig}
              vessels={vessels}
              aisStatus={aisStatus}
              orders={orders}
              onRefreshFx={onRefreshFx}
              onSaveFxMargins={onSaveFxMargins}
              onSaveIntegrationConfig={onSaveIntegrationConfig}
              onSaveVessel={onSaveVessel}
              onDeleteVessel={onDeleteVessel}
              onManualVesselUpdate={onManualVesselUpdate}
              onAssignOrderToVessel={onAssignOrderToVessel}
              onRefreshAisStatus={onRefreshAisStatus}
              onPersistLiveAisToFirestore={onPersistLiveAisToFirestore}
              onNotify={onNotify}
            />
          )}

          {/* 18. SETTINGS */}
          {activeSection === 'settings' && (
            <AdminSettingsPanel
              role={role}
              currentUser={staffProfile}
              settings={settings}
              bankingSettings={bankingSettings}
              liveFx={liveFx}
              auditLogs={auditLogs}
              canEditSettings={can('settings', 'edit')}
              canViewBanking={can('banking', 'view')}
              canEditBanking={can('banking', 'edit')}
              canExport={canRunBackups(role)}
              onRefreshFx={() => void onRefreshFx()}
              onSaveCompanyProfile={onSaveSettings}
              onSaveBankingDetails={onSaveBankingDetails}
              onDownloadFullBackup={() => void handleDownloadFullBackup()}
              onToast={onNotify}
            />
          )}
        </main>
      </div>

      {/* Centered Vehicle Add / Edit Popup Modal */}
      {vehicleModalOpen && (
        <AdminVehicleModal
          key={editingVehicle?.id || 'new-vehicle'}
          vehicle={editingVehicle}
          existingVehicles={vehicles}
          jpyRate={fxRates.JPY && fxRates.JPY > 0 ? fxRates.JPY : 152}
          actorRole={role}
          actorName={staffProfile?.displayName || 'Staff'}
          isImportMode={isImportMode}
          onClose={() => {
            setVehicleModalOpen(false);
            setEditingVehicle(null);
            setIsImportMode(false);
          }}
          onSaved={(msg) => {
            setVehicleModalOpen(false);
            setEditingVehicle(null);
            setIsImportMode(false);
            onNotify(msg);
          }}
        />
      )}

      {/* Super Admin Permanent Delete Vehicle Confirmation */}
      <ConfirmModal
        open={Boolean(deletingVehicle)}
        title="Delete Vehicle Permanently?"
        description={
          deletingVehicle
            ? `Permanently delete ${deletingVehicle.stockCode} (${deletingVehicle.year} ${deletingVehicle.make} ${deletingVehicle.model}) from Firestore? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Vehicle"
        danger
        onCancel={() => setDeletingVehicle(null)}
        onConfirm={async () => {
          if (!deletingVehicle) return;
          try {
            await permanentlyDeleteVehicle({
              vehicle: deletingVehicle,
              actorRole: role,
              actorName: staffProfile?.displayName || 'Super Admin',
            });
            onNotify(`Deleted vehicle ${deletingVehicle.stockCode}.`);
            setDeletingVehicle(null);
          } catch (err) {
            onNotify(err instanceof Error ? err.message : 'Failed to delete vehicle.');
          }
        }}
      />

      {/* Super Admin Permanent Delete Sourcing Request Confirmation */}
      <ConfirmModal
        open={Boolean(deletingSourcingReq)}
        title="Delete Sourcing Request?"
        description={
          deletingSourcingReq
            ? `Permanently delete ${deletingSourcingReq.requestCode} (${deletingSourcingReq.make} ${deletingSourcingReq.model} for ${deletingSourcingReq.customerName})? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Request"
        danger
        onCancel={() => setDeletingSourcingReq(null)}
        onConfirm={async () => {
          if (!deletingSourcingReq) return;
          try {
            await permanentlyDeleteSourcingRequest({
              request: deletingSourcingReq,
              actorRole: role,
              actorName: staffProfile?.displayName || 'Super Admin',
            });
            onNotify(`Deleted sourcing request ${deletingSourcingReq.requestCode}.`);
            setDeletingSourcingReq(null);
          } catch (err) {
            onNotify(err instanceof Error ? err.message : 'Failed to delete sourcing request.');
          }
        }}
      />

      {/* Super Admin Edit Sourcing Request Drawer */}
      <SlideDrawer
        open={Boolean(editingSourcingReq)}
        onClose={() => setEditingSourcingReq(null)}
        title={
          editingSourcingReq
            ? `Edit Sourcing Request · ${editingSourcingReq.requestCode}`
            : 'Edit Sourcing Request'
        }
        subtitle="Super Admin full edit access"
        widthClass="max-w-lg"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingSourcingReq(null)}
              className="auzio-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingSourcingEdit}
              onClick={async () => {
                if (!editingSourcingReq) return;
                setSavingSourcingEdit(true);
                try {
                  await updateSourcingRequestDetails({
                    request: editingSourcingReq,
                    updates: srEditForm,
                    actorRole: role,
                    actorName: staffProfile?.displayName || 'Super Admin',
                  });
                  onNotify(`Updated sourcing request ${editingSourcingReq.requestCode}.`);
                  setEditingSourcingReq(null);
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : 'Failed to update request.');
                } finally {
                  setSavingSourcingEdit(false);
                }
              }}
              className="auzio-btn-primary"
            >
              {savingSourcingEdit ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">
                Customer Name
              </label>
              <input
                type="text"
                value={srEditForm.customerName}
                onChange={(e) => setSrEditForm((f) => ({ ...f, customerName: e.target.value }))}
                className="auzio-input w-full"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">
                Company
              </label>
              <input
                type="text"
                value={srEditForm.customerCompany}
                onChange={(e) => setSrEditForm((f) => ({ ...f, customerCompany: e.target.value }))}
                className="auzio-input w-full"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">Make</label>
              <input
                type="text"
                value={srEditForm.make}
                onChange={(e) => setSrEditForm((f) => ({ ...f, make: e.target.value }))}
                className="auzio-input w-full"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">Model</label>
              <input
                type="text"
                value={srEditForm.model}
                onChange={(e) => setSrEditForm((f) => ({ ...f, model: e.target.value }))}
                className="auzio-input w-full"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">Year Min</label>
              <input
                type="number"
                value={srEditForm.yearMin}
                onChange={(e) => setSrEditForm((f) => ({ ...f, yearMin: Number(e.target.value) }))}
                className="auzio-input w-full tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">Year Max</label>
              <input
                type="number"
                value={srEditForm.yearMax}
                onChange={(e) => setSrEditForm((f) => ({ ...f, yearMax: Number(e.target.value) }))}
                className="auzio-input w-full tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">
                Max Budget (USD)
              </label>
              <input
                type="number"
                value={srEditForm.maxBudgetUsd}
                onChange={(e) =>
                  setSrEditForm((f) => ({ ...f, maxBudgetUsd: Number(e.target.value) }))
                }
                className="auzio-input w-full tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">Status</label>
              <select
                value={srEditForm.status}
                onChange={(e) =>
                  setSrEditForm((f) => ({
                    ...f,
                    status: e.target.value as SourcingRequest['status'],
                  }))
                }
                className="auzio-input w-full"
              >
                <option value="new">New</option>
                <option value="options_sent">Options Sent</option>
                <option value="quoted">Quoted</option>
                <option value="approved">Approved</option>
                <option value="closed">Closed</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">Notes</label>
            <textarea
              rows={3}
              value={srEditForm.notes}
              onChange={(e) => setSrEditForm((f) => ({ ...f, notes: e.target.value }))}
              className="auzio-input w-full"
            />
          </div>
        </div>
      </SlideDrawer>

      {/* Bottom-Right Real-Time Notification Toasts (Auto-dismiss after 5 seconds) */}
      <LiveNotificationToastStack
        toasts={liveToasts}
        onDismiss={dismissLiveToast}
        onSelect={handleSelectNotification}
      />
    </div>
  );
}
