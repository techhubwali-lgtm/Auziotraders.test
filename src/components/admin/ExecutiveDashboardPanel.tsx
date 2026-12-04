import {
  Activity,
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpRight,
  BarChart3,
  Briefcase,
  Calendar,
  Car,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  DollarSign,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Globe,
  History,
  LayoutGrid,
  Lock,
  PackagePlus,
  Printer,
  RefreshCw,
  Ship,
  SlidersHorizontal,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { OFFICIAL_LOGO_URL } from '../../data/landingDefaults';
import { canViewCompanyProfit, hasModulePermission, ROLE_METADATA } from '../../data/permissions';
import type {
  AisServiceStatusResponse,
  ApiIntegrationConfig,
  AuditLogEntry,
  CompanySettings,
  ContainerShipment,
  CurrencyCode,
  CustomerTestimonial,
  ExportDocument,
  ExportOrder,
  FinanceRecord,
  HrEmployee,
  HrLeaveRequest,
  Inquiry,
  LandingPageContent,
  LiveExchangeRateState,
  Quotation,
  RegisteredVessel,
  SalesTarget,
  SourcingRequest,
  TeamTask,
  UserProfile,
  UserRole,
  Vehicle,
} from '../../types/portal';
import {
  DashboardApprovalsTasks,
  type ApprovalActionHandlers,
} from './dashboard/DashboardApprovalsTasks';
import { DashboardFinancialSales } from './dashboard/DashboardFinancialSales';
import { DashboardHealthInsights } from './dashboard/DashboardHealthInsights';
import { DashboardOperationsPanel } from './dashboard/DashboardOperationsPanel';
import {
  computeDashboardAnalytics,
  downloadDashboardCsv,
  downloadDashboardExcel,
  parseRecordDateMs,
  resolveDateRange,
  type DateRangePreset,
  type KpiMetricItem,
} from './dashboard/dashboardMetrics';

type DashboardSectionId =
  | 'kpis'
  | 'approvals'
  | 'financial'
  | 'sales'
  | 'crm_pipeline'
  | 'recent_orders'
  | 'logistics'
  | 'tasks'
  | 'website'
  | 'ai_insights'
  | 'system_health'
  | 'audit_logs';

const DEFAULT_SECTION_ORDER: DashboardSectionId[] = [
  'kpis',
  'financial',
  'approvals',
  'recent_orders',
  'sales',
  'crm_pipeline',
  'logistics',
  'tasks',
  'website',
  'ai_insights',
  'system_health',
  'audit_logs',
];

const SECTION_LABELS: Record<DashboardSectionId, string> = {
  kpis: 'Business KPI Summary',
  approvals: 'Pending Approvals Center',
  financial: 'Financial Intelligence & Cash Flow',
  sales: 'Sales Performance Analytics',
  crm_pipeline: 'CRM Sales Pipeline & Follow-Ups',
  recent_orders: 'Recent Export Orders',
  logistics: 'Logistics & Global Vessel Map',
  tasks: 'Task & Reminder Management',
  website: 'Website Performance Overview',
  ai_insights: 'Executive Business Insights',
  system_health: 'API & System Health Monitor',
  audit_logs: 'Recent Activity & Audit Trail',
};

type DashboardViewTab =
  | 'overview'
  | 'financial'
  | 'sales_crm'
  | 'operations'
  | 'approvals_tasks'
  | 'health_ai'
  | 'all';

type KpiGroupKey = 'financial' | 'sales' | 'crm' | 'inventory' | 'logistics' | 'hr' | 'all';

interface ExecutiveDashboardPanelProps {
  role: UserRole;
  staffProfile: UserProfile | null;
  currency: CurrencyCode;
  fxRates: Record<string, number>;
  settings: CompanySettings;
  liveFx: LiveExchangeRateState;
  aisStatus: AisServiceStatusResponse | null;
  integrationConfig: ApiIntegrationConfig;
  isLiveFirestoreMode: boolean;
  vehicles: Vehicle[];
  users: UserProfile[];
  sourcingRequests: SourcingRequest[];
  quotations: Quotation[];
  orders: ExportOrder[];
  inquiries: Inquiry[];
  financeRecords: FinanceRecord[];
  hrEmployees: HrEmployee[];
  leaveRequests: HrLeaveRequest[];
  teamTasks: TeamTask[];
  salesTargets: SalesTarget[];
  vessels: RegisteredVessel[];
  containers?: ContainerShipment[];
  documents: ExportDocument[];
  auditLogs: AuditLogEntry[];
  testimonials: CustomerTestimonial[];
  landingContent: LandingPageContent;
  approvalHandlers: ApprovalActionHandlers;
  onCreateTask: (input: Omit<TeamTask, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdateTaskDetails: (
    id: string,
    updates: Partial<
      Pick<
        TeamTask,
        'title' | 'description' | 'department' | 'assignedToName' | 'priority' | 'status' | 'dueDate'
      >
    >
  ) => Promise<void>;
  onRefreshDashboard: () => Promise<void>;
  onRefreshFx: () => Promise<void>;
  onRefreshAis: () => Promise<void>;
  onNavigateSection: (section: string, opts?: { filter?: string; search?: string }) => void;
  onQuickAction: (actionId: string) => void;
  onGenerateDailyAiReport: () => void;
  onDownloadBackup: () => void;
}

const DATE_PRESET_OPTIONS: Array<{ value: DateRangePreset; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'this_week', label: 'This Week' },
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'this_quarter', label: 'This Quarter' },
  { value: 'this_year', label: 'This Year' },
  { value: 'custom', label: 'Custom Range' },
];

const TOP_QUICK_ACTIONS = [
  { id: 'add_vehicle', label: 'Add Vehicle', icon: Car },
  { id: 'create_quotation', label: 'Create Quotation', icon: FilePlus2 },
  { id: 'create_order', label: 'New Export Order', icon: PackagePlus },
  { id: 'record_payment', label: 'Record Payment', icon: CreditCard },
];

function MiniSparkline({ data, tone }: { data: number[]; tone?: KpiMetricItem['tone'] }) {
  if (!data || data.length < 2 || data.every((v) => v === 0)) return null;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const span = Math.max(1, max - min);
  const points = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * 56;
      const y = 18 - ((v - min) / span) * 16;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const stroke =
    tone === 'rose'
      ? '#DC2626'
      : tone === 'amber'
      ? '#D97706'
      : tone === 'indigo'
      ? '#4F46E5'
      : tone === 'sky'
      ? '#0284C7'
      : '#16A34A';

  return (
    <svg width="56" height="20" viewBox="0 0 56 20" className="shrink-0 overflow-visible">
      <polyline fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" points={points} />
    </svg>
  );
}

function getKpiIconMeta(item: KpiMetricItem, groupKey: string) {
  const toneStyles: Record<string, string> = {
    emerald: 'bg-emerald-50 text-emerald-600 border-emerald-100',
    rose: 'bg-rose-50 text-[#DC2626] border-rose-100',
    amber: 'bg-amber-50 text-amber-600 border-amber-100',
    indigo: 'bg-indigo-50 text-indigo-600 border-indigo-100',
    sky: 'bg-sky-50 text-sky-600 border-sky-100',
    slate: 'bg-slate-100 text-[#0F172A] border-slate-200',
  };

  const badgeClass = toneStyles[item.tone || 'slate'] || toneStyles.slate;

  if (groupKey === 'sales') return { Icon: TrendingUp, badgeClass };
  if (groupKey === 'crm') return { Icon: Users, badgeClass };
  if (groupKey === 'inventory') return { Icon: Car, badgeClass };
  if (groupKey === 'logistics') return { Icon: Ship, badgeClass };
  if (groupKey === 'hr') return { Icon: Briefcase, badgeClass };
  if (item.label.toLowerCase().includes('bank') || item.label.toLowerCase().includes('balance')) {
    return { Icon: Wallet, badgeClass };
  }
  return { Icon: DollarSign, badgeClass };
}

export function ExecutiveDashboardPanel({
  role,
  staffProfile,
  currency: defaultCurrency,
  fxRates,
  settings,
  liveFx,
  aisStatus,
  integrationConfig,
  isLiveFirestoreMode,
  vehicles: rawVehicles,
  users: rawUsers,
  sourcingRequests: rawSourcingRequests,
  quotations: rawQuotations,
  orders: rawOrders,
  inquiries: rawInquiries,
  financeRecords: rawFinanceRecords,
  hrEmployees: rawHrEmployees,
  leaveRequests,
  teamTasks: rawTeamTasks,
  salesTargets,
  vessels,
  containers: rawContainers = [],
  documents: rawDocuments,
  auditLogs,
  testimonials,
  landingContent,
  approvalHandlers,
  onCreateTask,
  onUpdateTaskDetails,
  onRefreshDashboard,
  onRefreshFx,
  onRefreshAis,
  onNavigateSection,
  onQuickAction,
}: ExecutiveDashboardPanelProps) {
  const vehicles = useMemo(
    () => rawVehicles.filter((v) => v.status !== 'archived' && !(v as { archived?: boolean }).archived),
    [rawVehicles]
  );
  const users = useMemo(() => rawUsers.filter((u) => !u.archived), [rawUsers]);
  const sourcingRequests = useMemo(
    () => rawSourcingRequests.filter((s) => !(s as { archived?: boolean }).archived),
    [rawSourcingRequests]
  );
  const quotations = useMemo(
    () => rawQuotations.filter((q) => !(q as { archived?: boolean }).archived),
    [rawQuotations]
  );
  const orders = useMemo(() => rawOrders.filter((o) => !o.archived), [rawOrders]);
  const inquiries = useMemo(() => rawInquiries.filter((i) => !i.archived), [rawInquiries]);
  const financeRecords = useMemo(
    () => rawFinanceRecords.filter((f) => !f.archived && f.status !== 'reversed'),
    [rawFinanceRecords]
  );
  const hrEmployees = useMemo(() => rawHrEmployees.filter((e) => !e.archived), [rawHrEmployees]);
  const teamTasks = useMemo(() => rawTeamTasks.filter((t) => !t.archived), [rawTeamTasks]);
  const containers = useMemo(() => rawContainers.filter((c) => !c.archived), [rawContainers]);
  const documents = useMemo(() => rawDocuments.filter((d) => !d.archived), [rawDocuments]);

  const canSeeProfit = canViewCompanyProfit(role, staffProfile);
  const canSeeAccounts = hasModulePermission(role, staffProfile, 'accounts', 'view');
  const canApproveAccounts = hasModulePermission(role, staffProfile, 'accounts', 'edit');
  const canSeeHr = hasModulePermission(role, staffProfile, 'hr', 'view');
  const canApproveHr = hasModulePermission(role, staffProfile, 'hr', 'approve');
  const canApproveUsers = hasModulePermission(role, staffProfile, 'users', 'edit');
  const canApproveCms = hasModulePermission(role, staffProfile, 'cms', 'edit');
  const canConvertSales = hasModulePermission(role, staffProfile, 'orders', 'create');
  const canViewAudit =
    hasModulePermission(role, staffProfile, 'settings', 'view') ||
    role === 'admin' ||
    role === 'management';
  const canManageIntegrations = hasModulePermission(role, staffProfile, 'settings', 'edit');

  const [dashCurrency, setDashCurrency] = useState<CurrencyCode>(defaultCurrency);
  useEffect(() => {
    setDashCurrency(defaultCurrency);
  }, [defaultCurrency]);

  const availableCurrencies = useMemo(() => {
    const priority = ['JPY', 'USD', 'GBP', 'PKR', 'EUR', 'AUD', 'CAD', 'AED', 'KES', 'ZAR', 'NZD'];
    const allKeys = Object.keys(fxRates || {});
    const set = new Set<string>([...priority.filter((c) => c === 'USD' || fxRates[c]), ...allKeys]);
    return Array.from(set);
  }, [fxRates]);

  const [datePreset, setDatePreset] = useState<DateRangePreset>('this_month');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));

  const resolvedRange = useMemo(
    () => resolveDateRange(datePreset, customStart, customEnd),
    [datePreset, customStart, customEnd]
  );

  const [viewTab, setViewTab] = useState<DashboardViewTab>('overview');
  const [kpiGroup, setKpiGroup] = useState<KpiGroupKey>('financial');
  const [showAllKpisInGroup, setShowAllKpisInGroup] = useState(false);

  const [refreshing, setRefreshing] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [printReportOpen, setPrintReportOpen] = useState(false);

  const prefKey = `auzio_superadmin_layout_v2_${staffProfile?.uid || 'default'}`;
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [compactMode, setCompactMode] = useState(false);
  const [sectionOrder, setSectionOrder] = useState<DashboardSectionId[]>(() => {
    try {
      const saved = localStorage.getItem(prefKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { order?: DashboardSectionId[] };
        if (Array.isArray(parsed.order) && parsed.order.length === DEFAULT_SECTION_ORDER.length) {
          return parsed.order;
        }
      }
    } catch {
      // ignore
    }
    return DEFAULT_SECTION_ORDER;
  });
  const [hiddenSections, setHiddenSections] = useState<DashboardSectionId[]>(() => {
    try {
      const saved = localStorage.getItem(prefKey);
      if (saved) {
        const parsed = JSON.parse(saved) as { hidden?: DashboardSectionId[] };
        if (Array.isArray(parsed.hidden)) return parsed.hidden;
      }
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        prefKey,
        JSON.stringify({ order: sectionOrder, hidden: hiddenSections, compactMode })
      );
    } catch {
      // ignore storage quota
    }
  }, [prefKey, sectionOrder, hiddenSections, compactMode]);

  const moveSection = (id: DashboardSectionId, dir: -1 | 1) => {
    setSectionOrder((prev) => {
      const idx = prev.indexOf(id);
      const nextIdx = idx + dir;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const toggleSectionVisibility = (id: DashboardSectionId) => {
    setHiddenSections((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const resetLayout = () => {
    setSectionOrder(DEFAULT_SECTION_ORDER);
    setHiddenSections([]);
    setCompactMode(false);
  };

  const analytics = useMemo(
    () =>
      computeDashboardAnalytics({
        range: resolvedRange,
        currency: dashCurrency,
        fxRates,
        canSeeProfit,
        canSeeAccounts,
        canSeeHr,
        vehicles,
        users,
        sourcingRequests,
        quotations,
        orders,
        inquiries,
        financeRecords,
        hrEmployees,
        leaveRequests,
        teamTasks,
        salesTargets,
        vessels,
        containers,
        documents,
      }),
    [
      resolvedRange,
      dashCurrency,
      fxRates,
      canSeeProfit,
      canSeeAccounts,
      canSeeHr,
      vehicles,
      users,
      sourcingRequests,
      quotations,
      orders,
      inquiries,
      financeRecords,
      hrEmployees,
      leaveRequests,
      teamTasks,
      salesTargets,
      vessels,
      containers,
      documents,
    ]
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshDashboard();
    } finally {
      setTimeout(() => setRefreshing(false), 300);
    }
  };

  const isSectionVisibleInView = (id: DashboardSectionId): boolean => {
    if (hiddenSections.includes(id)) return false;
    if (viewTab === 'all') return true;
    if (viewTab === 'financial') return ['kpis', 'financial'].includes(id);
    if (viewTab === 'sales_crm') return ['sales', 'crm_pipeline'].includes(id);
    if (viewTab === 'operations') return ['recent_orders', 'logistics'].includes(id);
    if (viewTab === 'approvals_tasks') return ['approvals', 'tasks'].includes(id);
    if (viewTab === 'health_ai') return ['website', 'ai_insights', 'system_health', 'audit_logs'].includes(id);
    return true;
  };

  const kpiGroups: Array<{
    key: Exclude<KpiGroupKey, 'all'>;
    label: string;
    icon: typeof DollarSign;
    items: KpiMetricItem[];
  }> = [
    { key: 'financial', label: 'Financial', icon: DollarSign, items: analytics.financialKpis },
    { key: 'sales', label: 'Sales', icon: TrendingUp, items: analytics.salesKpis },
    { key: 'crm', label: 'CRM & Customers', icon: Users, items: analytics.crmKpis },
    { key: 'inventory', label: 'Inventory & Auctions', icon: Car, items: analytics.inventoryKpis },
    { key: 'logistics', label: 'Orders & Logistics', icon: Ship, items: analytics.logisticsKpis },
    { key: 'hr', label: 'Human Resources', icon: Briefcase, items: analytics.hrKpis },
  ];

  const renderKpiCard = (item: KpiMetricItem, groupKey: string) => {
    const isPositive = item.deltaPct !== null && item.deltaPct > 0;
    const isNegative = item.deltaPct !== null && item.deltaPct < 0;
    const { Icon, badgeClass } = getKpiIconMeta(item, groupKey);

    return (
      <button
        key={item.id}
        type="button"
        onClick={() =>
          onNavigateSection(item.targetSection, item.filterKey ? { filter: item.filterKey } : undefined)
        }
        className={`text-left rounded-xl border border-[#E2E8F0] bg-white shadow-sm hover:border-[#CBD5E1] hover:shadow transition-all cursor-pointer flex flex-col justify-between ${
          compactMode ? 'p-4' : 'p-5'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[12px] font-medium text-[#64748B] leading-snug truncate">
              {item.label}
            </div>
            {refreshing ? (
              <div className="h-7 w-28 rounded bg-slate-100 animate-pulse mt-2" />
            ) : (
              <div
                className={`font-bold tabular-nums tracking-tight truncate mt-1.5 ${
                  compactMode ? 'text-xl' : 'text-2xl'
                } ${item.restricted ? 'text-[#94A3B8] text-sm font-medium' : 'text-[#0F172A]'}`}
              >
                {item.formattedValue}
              </div>
            )}
          </div>
          <div
            className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${badgeClass}`}
          >
            {item.restricted ? (
              <Lock className="w-4 h-4 text-[#64748B]" strokeWidth={1.75} />
            ) : (
              <Icon className="w-4 h-4" strokeWidth={1.75} />
            )}
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
          <div className="text-[12px] truncate">
            {item.deltaPct !== null ? (
              <span
                className={`inline-flex items-center gap-0.5 font-semibold tabular-nums ${
                  isPositive
                    ? 'text-emerald-600'
                    : isNegative
                    ? 'text-[#DC2626]'
                    : 'text-[#64748B]'
                }`}
              >
                {isPositive ? (
                  <ArrowUpRight className="w-3.5 h-3.5" />
                ) : isNegative ? (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                ) : null}
                {isPositive ? '+' : ''}
                {item.deltaPct}%
                <span className="font-normal text-[#64748B] ml-1">vs {resolvedRange.prevLabel}</span>
              </span>
            ) : (
              <span className="text-[#64748B] truncate">
                {item.deltaHint || resolvedRange.label}
              </span>
            )}
          </div>
          <MiniSparkline data={item.sparkline} tone={item.tone} />
        </div>
      </button>
    );
  };

  const renderKpiSection = () => {
    if (hiddenSections.includes('kpis')) return null;
    const visibleGroups =
      kpiGroup === 'all' ? kpiGroups : kpiGroups.filter((g) => g.key === kpiGroup);

    return (
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {kpiGroups.map((g) => {
              const Icon = g.icon;
              const isActive = kpiGroup === g.key;
              return (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => {
                    setKpiGroup(g.key);
                    setShowAllKpisInGroup(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-[#0F172A] text-white shadow-xs'
                      : 'bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {g.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setKpiGroup(kpiGroup === 'all' ? 'financial' : 'all')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                kpiGroup === 'all'
                  ? 'bg-[#DC2626] text-white'
                  : 'bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              {kpiGroup === 'all' ? 'All 6 Groups' : 'All Groups'}
            </button>
          </div>
          <span className="text-xs tabular-nums text-[#64748B]">
            Period: <strong className="font-semibold text-[#0F172A]">{resolvedRange.label}</strong> · vs{' '}
            {resolvedRange.prevLabel}
          </span>
        </div>

        <div className="space-y-5">
          {visibleGroups.map((g) => {
            const hasOverflow = kpiGroup !== 'all' && g.items.length > 8;
            const displayedItems =
              hasOverflow && !showAllKpisInGroup ? g.items.slice(0, 8) : g.items;

            return (
              <div key={g.key} className="space-y-3">
                {kpiGroup === 'all' && (
                  <h4 className="text-xs font-semibold text-[#64748B]">{g.label} Overview</h4>
                )}
                {/* Uniform 4-Column Enterprise KPI Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  {displayedItems.map((item) => renderKpiCard(item, g.key))}
                </div>
                {hasOverflow && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setShowAllKpisInGroup((v) => !v)}
                      className="text-xs font-semibold text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                    >
                      {showAllKpisInGroup
                        ? 'Show 8 primary metrics (2 rows)'
                        : `Show all ${g.items.length} ${g.label.toLowerCase()} metrics (+${g.items.length - 8})`}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  const renderOrderedSection = (id: DashboardSectionId) => {
    if (!isSectionVisibleInView(id)) return null;

    if (id === 'kpis') {
      return <div key={id}>{renderKpiSection()}</div>;
    }

    if (id === 'approvals' || id === 'tasks') {
      return (
        <DashboardApprovalsTasks
          key={id}
          staffProfile={staffProfile}
          currency={dashCurrency}
          fxRates={fxRates}
          canApproveAccounts={canApproveAccounts}
          canApproveHr={canApproveHr}
          canApproveUsers={canApproveUsers}
          canApproveCms={canApproveCms}
          canConvertSales={canConvertSales}
          financeRecords={financeRecords}
          leaveRequests={leaveRequests}
          users={users}
          quotations={quotations}
          sourcingRequests={sourcingRequests}
          orders={orders}
          testimonials={testimonials}
          teamTasks={teamTasks}
          hrEmployees={hrEmployees}
          showQuickActions={false}
          showApprovals={id === 'approvals'}
          showTasks={id === 'tasks'}
          approvalHandlers={approvalHandlers}
          onCreateTask={onCreateTask}
          onUpdateTaskDetails={onUpdateTaskDetails}
          onQuickAction={onQuickAction}
          onNavigateSection={(sec) => onNavigateSection(sec)}
        />
      );
    }

    if (id === 'financial' || id === 'sales' || id === 'crm_pipeline') {
      return (
        <DashboardFinancialSales
          key={id}
          analytics={analytics}
          orders={orders}
          currency={dashCurrency}
          fxRates={fxRates}
          canSeeProfit={canSeeProfit}
          canSeeAccounts={canSeeAccounts}
          showFinancial={id === 'financial'}
          showSales={id === 'sales'}
          showCrmPipeline={id === 'crm_pipeline'}
          onNavigateSection={onNavigateSection}
        />
      );
    }

    if (id === 'recent_orders' || id === 'logistics') {
      return (
        <DashboardOperationsPanel
          key={id}
          analytics={analytics}
          orders={orders}
          vehicles={vehicles}
          users={users}
          quotations={quotations}
          financeRecords={financeRecords}
          vessels={vessels}
          aisStatus={aisStatus}
          currency={dashCurrency}
          fxRates={fxRates}
          showRecentOrders={id === 'recent_orders'}
          showLogistics={id === 'logistics'}
          onRefreshAis={onRefreshAis}
          onNavigateSection={onNavigateSection}
        />
      );
    }

    return (
      <DashboardHealthInsights
        key={id}
        analytics={analytics}
        range={resolvedRange}
        currency={dashCurrency}
        isLiveFirestoreMode={isLiveFirestoreMode}
        liveFx={liveFx}
        aisStatus={aisStatus}
        integrationConfig={integrationConfig}
        vehicles={vehicles}
        users={users}
        inquiries={inquiries}
        testimonials={testimonials}
        landingContent={landingContent}
        auditLogs={auditLogs}
        canViewAudit={canViewAudit}
        canManageIntegrations={canManageIntegrations}
        showWebsite={id === 'website'}
        showAiInsights={id === 'ai_insights'}
        showHealth={id === 'system_health'}
        showAuditLogs={id === 'audit_logs'}
        onRefreshFx={onRefreshFx}
        onRefreshAis={onRefreshAis}
        onNavigateSection={(sec) => onNavigateSection(sec)}
      />
    );
  };

  const roleMeta = ROLE_METADATA[role === 'visitor' ? 'sales' : role];
  const recentAuditSlice = useMemo(() => auditLogs.slice(0, 6), [auditLogs]);

  return (
    <div className="space-y-6">
      {/* ===================================================================== */}
      {/* CLEAN LIGHT EXECUTIVE HEADER & CONSOLIDATED CONTROLS */}
      {/* ===================================================================== */}
      <div className="bg-white rounded-2xl p-5 sm:p-6 border border-[#E2E8F0] shadow-sm space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] font-medium">
              <span>{roleMeta?.label || 'Super Admin'} Dashboard</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {isLiveFirestoreMode ? 'Cloud Firestore Connected' : 'Local Mode'}
              </span>
            </div>
            <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[#0F172A] mt-1">
              Welcome back, {staffProfile?.displayName || 'Administrator'}
            </h2>
            <p className="text-sm text-[#64748B] mt-0.5">
              Executive overview across Finance, Sales, KYC Approvals, Orders, and Global Logistics.
            </p>
          </div>

          {/* Right Consolidated Controls: Currency, Date Filter Dropdown, Refresh, Customize, Export Report */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              aria-label="Dashboard Currency"
              value={dashCurrency}
              onChange={(e) => setDashCurrency(e.target.value)}
              className="h-10 px-3 text-xs tabular-nums font-semibold rounded-lg bg-white border border-[#E2E8F0] text-[#0F172A] hover:border-[#CBD5E1] focus:outline-none focus:ring-2 focus:ring-[#DC2626]/20 focus:border-[#DC2626] cursor-pointer"
            >
              {availableCurrencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <div className="relative inline-flex items-center">
              <Calendar className="w-3.5 h-3.5 text-[#64748B] pointer-events-none absolute left-3" />
              <select
                aria-label="Date Range Filter"
                value={datePreset}
                onChange={(e) => setDatePreset(e.target.value as DateRangePreset)}
                className="h-10 pl-8 pr-8 text-xs font-semibold rounded-lg bg-white border border-[#E2E8F0] text-[#0F172A] hover:border-[#CBD5E1] focus:outline-none focus:ring-2 focus:ring-[#DC2626]/20 focus:border-[#DC2626] cursor-pointer"
              >
                {DATE_PRESET_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              title="Refresh dashboard telemetry"
              className="inline-flex items-center justify-center gap-1.5 h-10 px-3 text-xs font-semibold rounded-lg bg-white border border-[#E2E8F0] hover:bg-[#F8FAFC] text-[#0F172A] cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#64748B] ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => setCustomizeOpen((o) => !o)}
              title="Customize layout"
              className={`inline-flex items-center justify-center gap-1.5 h-10 px-3 text-xs font-semibold rounded-lg border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                customizeOpen
                  ? 'bg-[#F8FAFC] border-[#0F172A] text-[#0F172A]'
                  : 'bg-white border-[#E2E8F0] hover:bg-[#F8FAFC] text-[#0F172A]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#64748B]" />
              <span className="hidden sm:inline">Customize</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setExportMenuOpen((o) => !o)}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-4 text-xs font-semibold rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white shadow-xs cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Report</span>
              </button>
              {exportMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 bg-white text-[#0F172A] border border-[#E2E8F0] rounded-xl shadow-lg z-40 overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      downloadDashboardCsv({
                        companySettings: settings,
                        adminName: staffProfile?.displayName || 'Administrator',
                        range: resolvedRange,
                        currency: dashCurrency,
                        analytics,
                      });
                      setExportMenuOpen(false);
                    }}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-[#F8FAFC] flex items-center gap-2 cursor-pointer font-medium"
                  >
                    <FileText className="w-4 h-4 text-[#64748B]" />
                    Export CSV Spreadsheet
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      downloadDashboardExcel({
                        companySettings: settings,
                        adminName: staffProfile?.displayName || 'Administrator',
                        range: resolvedRange,
                        currency: dashCurrency,
                        analytics,
                      });
                      setExportMenuOpen(false);
                    }}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-[#F8FAFC] flex items-center gap-2 cursor-pointer font-medium"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    Export Excel (.xls)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      setPrintReportOpen(true);
                    }}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-[#F8FAFC] flex items-center gap-2 cursor-pointer border-t border-[#E2E8F0] font-medium"
                  >
                    <Printer className="w-4 h-4 text-[#DC2626]" />
                    Printable / PDF Report
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Custom Date Picker Row (Only shown when Custom Range is chosen) */}
        {datePreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[#E2E8F0] text-xs">
            <span className="font-semibold text-[#64748B]">Custom Range:</span>
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E8F0] text-[#0F172A] tabular-nums"
            />
            <span className="text-[#64748B]">to</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-white border border-[#E2E8F0] text-[#0F172A] tabular-nums"
            />
          </div>
        )}

        {/* Compact 4-Action Horizontal Quick Toolbar (Decluttered from 18-button block) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E2E8F0]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[#64748B] mr-1">Quick Actions:</span>
            {TOP_QUICK_ACTIONS.map((qa) => {
              const Icon = qa.icon;
              return (
                <button
                  key={qa.id}
                  type="button"
                  onClick={() => onQuickAction(qa.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-white hover:border-[#CBD5E1] text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Icon className="w-3.5 h-3.5 text-[#64748B]" />
                  <span>{qa.label}</span>
                </button>
              );
            })}
          </div>

          <span className="text-xs text-[#64748B] hidden md:inline">
            Use <strong className="font-semibold text-[#0F172A]">+ Quick Action</strong> in top bar for all workflows
          </span>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* EXECUTIVE WORKSPACE VIEW TABS (Crimson Active Indicator) */}
      {/* ===================================================================== */}
      <div className="flex flex-wrap items-center gap-1 border-b border-[#E2E8F0]">
        {(
          [
            ['overview', 'Command Overview', LayoutGrid],
            ['financial', 'Financial Intelligence', DollarSign],
            ['sales_crm', 'Sales & CRM Pipeline', BarChart3],
            ['operations', 'Orders & Logistics', Ship],
            ['approvals_tasks', 'Approvals & Tasks', ClipboardCheck],
            ['health_ai', 'System & Audit', Activity],
            ['all', 'All Sections', Globe],
          ] as const
        ).map(([id, label, Icon]) => {
          const isActive = viewTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setViewTab(id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold cursor-pointer transition-colors border-b-2 -mb-px whitespace-nowrap shrink-0 ${
                isActive
                  ? 'border-[#DC2626] text-[#DC2626]'
                  : 'border-transparent text-[#64748B] hover:text-[#0F172A] hover:border-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          );
        })}
      </div>

      {/* ===================================================================== */}
      {/* WIDGET CUSTOMIZATION PANEL (Crisp White Surface) */}
      {/* ===================================================================== */}
      {customizeOpen && (
        <div className="bg-white border border-[#E2E8F0] shadow-sm rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[#0F172A]">
                Customize Dashboard Layout & Widget Order
              </h4>
              <p className="text-xs text-[#64748B]">
                Preferences save automatically for {staffProfile?.displayName || 'your account'}
              </p>
            </div>
            <div className="flex items-center gap-2.5 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#0F172A] font-medium">
                <input
                  type="checkbox"
                  checked={compactMode}
                  onChange={(e) => setCompactMode(e.target.checked)}
                />
                Compact KPI Density
              </label>
              <button
                type="button"
                onClick={resetLayout}
                className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-slate-100 text-[#0F172A] font-semibold cursor-pointer"
              >
                Reset Default
              </button>
              <button
                type="button"
                onClick={() => setCustomizeOpen(false)}
                className="p-1.5 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {sectionOrder.map((secId, index) => {
              const hidden = hiddenSections.includes(secId);
              return (
                <div
                  key={secId}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-xs"
                >
                  <span
                    className={`font-semibold truncate ${
                      hidden ? 'line-through text-[#94A3B8]' : 'text-[#0F172A]'
                    }`}
                  >
                    {index + 1}. {SECTION_LABELS[secId]}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => moveSection(secId, -1)}
                      disabled={index === 0}
                      className="p-1 rounded hover:bg-white disabled:opacity-30 cursor-pointer text-[#64748B]"
                      title="Move up"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveSection(secId, 1)}
                      disabled={index === sectionOrder.length - 1}
                      className="p-1 rounded hover:bg-white disabled:opacity-30 cursor-pointer text-[#64748B]"
                      title="Move down"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSectionVisibility(secId)}
                      className="p-1 rounded hover:bg-white cursor-pointer"
                      title={hidden ? 'Show widget' : 'Hide widget'}
                    >
                      {hidden ? (
                        <EyeOff className="w-3.5 h-3.5 text-[#94A3B8]" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-emerald-600" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* PRIMARY VIEW: COMMAND OVERVIEW (4-COL KPIs + 65%/35% ASYMMETRIC SPLIT) */}
      {/* ===================================================================== */}
      {viewTab === 'overview' ? (
        <div className="space-y-6">
          {/* Top 4-Column Uniform KPI Grid */}
          {renderKpiSection()}

          {/* Asymmetric 65% Left / 35% Right Enterprise Split Layout */}
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,65%)_minmax(0,35%)] gap-6 items-start">
            {/* LEFT COLUMN (65%): Financial Intelligence Charts + Recent Activity */}
            <div className="space-y-6 min-w-0">
              {!hiddenSections.includes('financial') && canSeeAccounts && (
                <DashboardFinancialSales
                  analytics={analytics}
                  orders={orders}
                  currency={dashCurrency}
                  fxRates={fxRates}
                  canSeeProfit={canSeeProfit}
                  canSeeAccounts={canSeeAccounts}
                  showFinancial
                  showSales={false}
                  showCrmPipeline={false}
                  overviewCompact
                  onNavigateSection={onNavigateSection}
                />
              )}

              {!hiddenSections.includes('recent_orders') && (
                <DashboardOperationsPanel
                  analytics={analytics}
                  orders={orders}
                  vehicles={vehicles}
                  users={users}
                  quotations={quotations}
                  financeRecords={financeRecords}
                  vessels={vessels}
                  aisStatus={aisStatus}
                  currency={dashCurrency}
                  fxRates={fxRates}
                  showRecentOrders
                  showLogistics={false}
                  onRefreshAis={onRefreshAis}
                  onNavigateSection={onNavigateSection}
                />
              )}

              {/* Compact Recent Activity Feed */}
              {!hiddenSections.includes('audit_logs') && canViewAudit && (
                <section className="bg-white border border-[#E2E8F0] shadow-sm rounded-2xl p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <History className="w-4 h-4 text-[#DC2626]" />
                        <h3 className="text-base font-bold text-[#0F172A] tracking-tight">
                          Recent Activity
                        </h3>
                      </div>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        Latest audit events & team actions recorded across modules
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setViewTab('health_ai')}
                      className="text-xs font-semibold text-[#DC2626] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                    >
                      View Full Audit Log
                    </button>
                  </div>

                  {recentAuditSlice.length === 0 ? (
                    <div className="p-5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#64748B] text-center">
                      No recent activity events logged yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden">
                      {recentAuditSlice.map((log) => {
                        const ms = parseRecordDateMs(log.createdAt);
                        return (
                          <div
                            key={log.id}
                            className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-white hover:bg-[#F8FAFC] transition-colors text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-[#0F172A]">{log.action}</span>
                                <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
                                <span className="text-[#64748B] truncate">{log.actorEmail}</span>
                              </div>
                              <div className="text-[#64748B] truncate mt-0.5">{log.summary}</div>
                            </div>
                            <div className="text-[11px] tabular-nums text-[#64748B] shrink-0">
                              {ms ? new Date(ms).toLocaleString() : 'Logged'}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}
            </div>

            {/* RIGHT COLUMN (35%): Pending Approvals Center Stacked Cleanly */}
            <div className="space-y-6 min-w-0 xl:sticky xl:top-22">
              {!hiddenSections.includes('approvals') && (
                <DashboardApprovalsTasks
                  staffProfile={staffProfile}
                  currency={dashCurrency}
                  fxRates={fxRates}
                  canApproveAccounts={canApproveAccounts}
                  canApproveHr={canApproveHr}
                  canApproveUsers={canApproveUsers}
                  canApproveCms={canApproveCms}
                  canConvertSales={canConvertSales}
                  financeRecords={financeRecords}
                  leaveRequests={leaveRequests}
                  users={users}
                  quotations={quotations}
                  sourcingRequests={sourcingRequests}
                  orders={orders}
                  testimonials={testimonials}
                  teamTasks={teamTasks}
                  hrEmployees={hrEmployees}
                  showQuickActions={false}
                  showApprovals
                  showTasks={false}
                  compactStack
                  approvalHandlers={approvalHandlers}
                  onCreateTask={onCreateTask}
                  onUpdateTaskDetails={onUpdateTaskDetails}
                  onQuickAction={onQuickAction}
                  onNavigateSection={(sec) => onNavigateSection(sec)}
                />
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6">{sectionOrder.map(renderOrderedSection)}</div>
      )}

      {/* ===================================================================== */}
      {/* PRINTABLE / SAVE-AS-PDF EXECUTIVE REPORT MODAL */}
      {/* ===================================================================== */}
      {printReportOpen && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-xs overflow-y-auto p-4 sm:p-8 flex justify-center">
          <div className="bg-white text-[#0F172A] rounded-2xl max-w-4xl w-full p-6 sm:p-8 space-y-6 shadow-2xl border border-[#E2E8F0] h-fit">
            <div className="flex items-start justify-between gap-4 border-b border-[#E2E8F0] pb-4">
              <div className="flex items-center gap-3">
                <span className="h-12 w-[112px] flex items-center justify-center overflow-hidden shrink-0">
                  <img
                    src={OFFICIAL_LOGO_URL}
                    alt="Auzio Traders"
                    className="w-[106px] max-w-none h-auto object-contain"
                  />
                </span>
                <div>
                  <h3 className="text-lg font-bold text-[#0F172A]">
                    {settings.companyName || 'AUZIO TRADERS'} — Executive Dashboard Report
                  </h3>
                  <div className="text-xs text-[#64748B]">
                    Date Range: <strong className="text-[#0F172A]">{resolvedRange.label}</strong> · Currency:{' '}
                    <strong className="text-[#0F172A]">{dashCurrency}</strong> · Generated:{' '}
                    {new Date().toLocaleString()} · By: {staffProfile?.displayName || 'Super Admin'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#DC2626] hover:bg-[#B91C1C] text-white rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPrintReportOpen(false)}
                  className="p-2 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {kpiGroups.map((g) => (
                <div key={g.key} className="border border-[#E2E8F0] rounded-xl p-4 space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#64748B] border-b border-[#E2E8F0] pb-1.5">
                    {g.label} Overview
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {g.items
                      .filter((k) => !k.restricted)
                      .map((k) => (
                        <div key={k.id} className="flex items-center justify-between gap-2">
                          <span className="text-[#64748B]">{k.label}</span>
                          <span className="font-bold tabular-nums text-[#0F172A]">
                            {k.formattedValue}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#64748B] border-t border-[#E2E8F0] pt-3">
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Verified live Firestore telemetry · Confidential management document
              </span>
              <span>{settings.officeAddress}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
