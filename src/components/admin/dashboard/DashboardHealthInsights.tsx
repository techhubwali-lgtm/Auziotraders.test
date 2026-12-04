import {
  Activity,
  AlertCircle,
  Bot,
  CheckCircle2,
  Database,
  ExternalLink,
  Globe,
  HardDrive,
  History,
  Info,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { auth } from '../../../lib/firebase';
import type {
  AisServiceStatusResponse,
  ApiIntegrationConfig,
  AuditLogEntry,
  CurrencyCode,
  CustomerTestimonial,
  Inquiry,
  LandingPageContent,
  LiveExchangeRateState,
  UserProfile,
  Vehicle,
} from '../../../types/portal';
import {
  parseRecordDateMs,
  type ComputedDashboardAnalytics,
  type ResolvedDateRange,
} from './dashboardMetrics';

interface DashboardHealthInsightsProps {
  analytics: ComputedDashboardAnalytics;
  range: ResolvedDateRange;
  currency: CurrencyCode;
  isLiveFirestoreMode: boolean;
  liveFx: LiveExchangeRateState;
  aisStatus: AisServiceStatusResponse | null;
  integrationConfig: ApiIntegrationConfig;
  vehicles: Vehicle[];
  users: UserProfile[];
  inquiries: Inquiry[];
  testimonials: CustomerTestimonial[];
  landingContent: LandingPageContent;
  auditLogs: AuditLogEntry[];
  canViewAudit: boolean;
  canManageIntegrations: boolean;
  showWebsite: boolean;
  showHealth: boolean;
  showAiInsights: boolean;
  showAuditLogs: boolean;
  onRefreshFx: () => Promise<void>;
  onRefreshAis: () => Promise<void>;
  onNavigateSection: (section: string) => void;
}

interface ServiceCheckState {
  status: 'healthy' | 'degraded' | 'offline' | 'unconfigured' | 'checking';
  detail: string;
  checkedAt?: string;
}

export function DashboardHealthInsights({
  analytics,
  range,
  currency,
  isLiveFirestoreMode,
  liveFx,
  aisStatus,
  integrationConfig,
  vehicles,
  users,
  inquiries,
  testimonials,
  landingContent,
  auditLogs,
  canViewAudit,
  canManageIntegrations,
  showWebsite,
  showHealth,
  showAiInsights,
  showAuditLogs,
  onRefreshFx,
  onRefreshAis,
  onNavigateSection,
}: DashboardHealthInsightsProps) {
  const [auditSearch, setAuditSearch] = useState('');
  const [auditModule, setAuditModule] = useState('ALL');

  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [auctionHealth, setAuctionHealth] = useState<ServiceCheckState>({
    status: 'healthy',
    detail: 'Live proxy available — click Test Connection to probe',
  });
  const [aisTestMsg, setAisTestMsg] = useState<string>('');
  const [showErrorLogs, setShowErrorLogs] = useState(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiBriefing, setAiBriefing] = useState<string>('');
  const [aiGeneratedAt, setAiGeneratedAt] = useState<string>('');

  const websiteStats = useMemo(() => {
    const customers = users.filter((u) => u.role === 'customer' || u.role === 'dealer');
    const publishedVehicles = vehicles.filter((v) => v.status === 'available');
    const dealerStock = publishedVehicles.filter((v) => v.listingType === 'partner_stock');
    const auctionPublished = publishedVehicles.filter((v) => v.listingType === 'auction_listing');
    const convertedInq = inquiries.filter((i) =>
      ['deposit_confirmed', 'inspection_passed', 'vessel_booked', 'shipped'].includes(i.status)
    ).length;
    const convRate =
      inquiries.length > 0 ? Number(((convertedInq / inquiries.length) * 100).toFixed(1)) : null;
    const pendingTestimonials = testimonials.filter((t) => !t.approved).length;
    return {
      registeredCustomers: customers.length,
      totalInquiries: inquiries.length,
      publishedVehicles: publishedVehicles.length,
      dealerStockCount: dealerStock.length,
      auctionPublishedCount: auctionPublished.length,
      inquiryConversionPct: convRate,
      pendingTestimonials,
      approvedTestimonials: testimonials.filter((t) => t.approved).length,
      promoBannerEnabled: landingContent.promoBannerEnabled,
    };
  }, [users, vehicles, inquiries, testimonials, landingContent]);

  const auditTargets = useMemo(() => {
    const set = new Set<string>();
    for (const a of auditLogs) {
      if (a.targetType) set.add(a.targetType);
    }
    return ['ALL', ...Array.from(set)];
  }, [auditLogs]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs
      .filter((a) => {
        if (auditModule !== 'ALL' && a.targetType !== auditModule) return false;
        if (q) {
          const hay =
            `${a.id} ${a.actorEmail} ${a.actorRole} ${a.action} ${a.targetType} ${a.targetId} ${a.summary}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .slice(0, 25);
  }, [auditLogs, auditSearch, auditModule]);

  const testAuctionConnection = async () => {
    setTestingKey('auction');
    try {
      const resp = await fetch('/api/auction/status');
      const data = await resp.json();
      setAuctionHealth({
        status: data.ok && data.reachable ? 'healthy' : 'degraded',
        detail:
          data.message || `${data.makesCount || 0} makes · ${data.totalEstimatedLots || 0} lots`,
        checkedAt: new Date().toLocaleTimeString(),
      });
    } catch {
      setAuctionHealth({
        status: 'offline',
        detail: 'Unable to reach /api/auction/status',
        checkedAt: new Date().toLocaleTimeString(),
      });
    } finally {
      setTestingKey(null);
    }
  };

  const testFxConnection = async () => {
    setTestingKey('fx');
    try {
      await onRefreshFx();
    } finally {
      setTestingKey(null);
    }
  };

  const testAisConnection = async () => {
    setTestingKey('ais');
    try {
      await onRefreshAis();
      const token = await auth.currentUser?.getIdToken().catch(() => '');
      const resp = await fetch('/api/ais/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({}),
      });
      const data = await resp.json();
      setAisTestMsg(
        data.message || (data.ok ? 'AIS handshake verified' : data.error || 'Check AIS key')
      );
    } catch {
      setAisTestMsg('AIS test request failed.');
    } finally {
      setTestingKey(null);
    }
  };

  const generateExecutiveAiInsights = async () => {
    setAiLoading(true);
    setAiError('');
    try {
      const token = await auth.currentUser?.getIdToken().catch(() => '');
      const snapshotSummary = {
        dateRange: range.label,
        currency,
        recognizedRevenueUsd: analytics.accountingSummary.recognizedRevenueUsd,
        verifiedPaymentsUsd: analytics.accountingSummary.verifiedPaymentsUsd,
        totalExpensesUsd: analytics.accountingSummary.totalExpensesUsd,
        outstandingReceivablesUsd: analytics.accountingSummary.outstandingReceivablesUsd,
        outstandingPayablesUsd: analytics.accountingSummary.outstandingPayablesUsd,
        delayedShipmentsCount: analytics.delayedShipments.length,
        overdueFollowUps: analytics.followUps.filter((f) => f.isOverdue).length,
        topMarkets: analytics.revenueByCountry.slice(0, 4),
        topSalespeople: analytics.salespersonPerformance.slice(0, 4).map((s) => ({
          name: s.staffName,
          sales: s.confirmedSales,
          revenueUsd: s.revenueUsd,
        })),
        crmPipeline: analytics.crmPipeline.map((p) => ({ stage: p.label, count: p.count })),
      };

      const resp = await fetch('/api/admin/ai-assist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          task: 'daily_report',
          prompt:
            'Provide a concise Super Admin executive briefing structured into exactly 3 sections: (1) VERIFIED FACTS from the provided metrics, (2) OPERATIONAL RISKS & OVERDUE ALERTS, and (3) RECOMMENDED MANAGEMENT ACTIONS. Clearly distinguish facts from recommendations and never invent numbers not present in the snapshot.',
          contextSummary: JSON.stringify(snapshotSummary),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.text) {
        throw new Error(data.error || 'AI service unavailable.');
      }
      setAiBriefing(data.text);
      setAiGeneratedAt(new Date().toLocaleTimeString());
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate AI executive insights.');
    } finally {
      setAiLoading(false);
    }
  };

  const serviceRows = [
    {
      key: 'auth',
      name: 'Firebase Authentication',
      icon: ShieldCheck,
      status: auth.currentUser ? 'healthy' : 'degraded',
      detail: auth.currentUser
        ? `Signed in (${auth.currentUser.emailVerified ? 'Verified session' : 'Unverified email'})`
        : 'Local / guest session active',
      lastSync: 'Live session',
      actionLabel: null,
      onAction: undefined,
    },
    {
      key: 'firestore',
      name: 'Cloud Firestore Database',
      icon: Database,
      status: isLiveFirestoreMode ? 'healthy' : 'offline',
      detail: isLiveFirestoreMode
        ? `Real-time listeners active · ${vehicles.length} vehicles · ${users.length} profiles`
        : 'Not connected to live cloud mode',
      lastSync: 'Real-time stream',
      actionLabel: null,
      onAction: undefined,
    },
    {
      key: 'storage',
      name: 'Firebase Storage / Document Vault',
      icon: HardDrive,
      status: isLiveFirestoreMode ? 'healthy' : 'unconfigured',
      detail: 'External document URLs & Firestore vault metadata active',
      lastSync: 'On-demand',
      actionLabel: null,
      onAction: undefined,
    },
    {
      key: 'fx',
      name: 'ExchangeRate-API (open.er-api.com)',
      icon: Globe,
      status: liveFx.ok ? (liveFx.stale ? 'degraded' : 'healthy') : 'offline',
      detail: liveFx.ok
        ? `${liveFx.supportedCount || Object.keys(liveFx.rates || {}).length} currencies · Source: ${liveFx.source || 'live_api'}`
        : liveFx.error || 'Exchange rate sync unavailable',
      lastSync: liveFx.updatedAt ? new Date(liveFx.updatedAt).toLocaleString() : 'Never',
      actionLabel: 'Retry Sync',
      onAction: testFxConnection,
    },
    {
      key: 'ais',
      name: 'Vessel Tracking (AISStream & Global AIS)',
      icon: Wifi,
      status: aisStatus?.connected
        ? 'healthy'
        : aisStatus?.configured
        ? 'degraded'
        : 'unconfigured',
      detail:
        aisTestMsg ||
        (aisStatus
          ? `State: ${aisStatus.state} · ${aisStatus.trackedVesselCount} tracked vessels`
          : 'Awaiting AIS status probe'),
      lastSync: aisStatus?.lastSyncAt
        ? new Date(aisStatus.lastSyncAt).toLocaleString()
        : 'Not synced',
      actionLabel: 'Test Connection',
      onAction: testAisConnection,
    },
    {
      key: 'auction',
      name: 'Live Japanese Auction Feed',
      icon: Activity,
      status: auctionHealth.status,
      detail: auctionHealth.detail,
      lastSync: auctionHealth.checkedAt || 'Ready',
      actionLabel: 'Test Connection',
      onAction: testAuctionConnection,
    },
    {
      key: 'dealer_stock',
      name: 'External Dealer Stock Integration',
      icon: HardDrive,
      status: websiteStats.dealerStockCount > 0 ? 'healthy' : 'unconfigured',
      detail:
        websiteStats.dealerStockCount > 0
          ? `${websiteStats.dealerStockCount} partner dealer units active`
          : 'No partner dealer feed records synced yet',
      lastSync: 'Managed in Inventory',
      actionLabel: null,
      onAction: undefined,
    },
  ];

  return (
    <div className="space-y-6">
      {/* ===================================================================== */}
      {/* WEBSITE PERFORMANCE OVERVIEW */}
      {/* ===================================================================== */}
      {showWebsite && (
        <section className="bg-white border border-[#E2E8F0] shadow-sm rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#DC2626]" />
                <h3 className="text-base font-bold text-[#0F172A] tracking-tight">
                  Website Performance &amp; Public Storefront
                </h3>
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">
                Live inventory visibility, buyer inquiries, testimonials &amp; CMS quick controls
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigateSection('cms')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer"
              >
                Manage Website CMS <ExternalLink className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection('inventory')}
                className="px-3 py-1.5 text-xs font-semibold text-[#0F172A] bg-[#F8FAFC] border border-[#E2E8F0] hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Featured Vehicles
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <div className="text-[11px] font-medium text-[#64748B]">Registered Buyers</div>
              <div className="text-xl font-bold text-[#0F172A] tabular-nums mt-1">
                {websiteStats.registeredCustomers}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <div className="text-[11px] font-medium text-[#64748B]">Website Inquiries</div>
              <div className="text-xl font-bold text-[#0F172A] tabular-nums mt-1">
                {websiteStats.totalInquiries}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <div className="text-[11px] font-medium text-[#64748B]">Published Vehicles</div>
              <div className="text-xl font-bold text-emerald-700 tabular-nums mt-1">
                {websiteStats.publishedVehicles}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <div className="text-[11px] font-medium text-[#64748B]">Auction Listings</div>
              <div className="text-xl font-bold text-[#0F172A] tabular-nums mt-1">
                {websiteStats.auctionPublishedCount}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <div className="text-[11px] font-medium text-[#64748B]">Inquiry Conversion</div>
              <div className="text-xl font-bold text-[#0F172A] tabular-nums mt-1">
                {websiteStats.inquiryConversionPct !== null
                  ? `${websiteStats.inquiryConversionPct}%`
                  : '—'}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <div className="text-[11px] font-medium text-[#64748B]">Pending Reviews</div>
              <div className="text-xl font-bold text-[#DC2626] tabular-nums mt-1">
                {websiteStats.pendingTestimonials}
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#64748B]">
            <Info className="w-4 h-4 text-[#64748B] shrink-0 mt-0.5" />
            <div>
              <strong className="text-[#0F172A]">
                Website Visitors &amp; Most-Viewed Vehicles (Configuration Required):
              </strong>{' '}
              Google Analytics / GA4 Measurement ID is not configured yet, so visitor pageview
              telemetry is not shown. Promo Banner is currently{' '}
              <strong className="text-[#0F172A]">
                {websiteStats.promoBannerEnabled ? 'ACTIVE' : 'OFF'}
              </strong>{' '}
              · Approved Testimonials:{' '}
              <strong className="text-[#0F172A]">{websiteStats.approvedTestimonials}</strong>.
            </div>
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* AI BUSINESS INSIGHTS & API SYSTEM HEALTH */}
      {/* ===================================================================== */}
      {(showAiInsights || showHealth) && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {showAiInsights && (
            <section className="bg-white border border-[#E2E8F0] shadow-sm rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#DC2626]" />
                      <h3 className="text-base font-bold text-[#0F172A] tracking-tight">
                        Executive Business Insights
                      </h3>
                    </div>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Read-only analysis of live authorized records · Never alters database records
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => void generateExecutiveAiInsights()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 rounded-lg cursor-pointer shrink-0"
                  >
                    <Bot className={`w-3.5 h-3.5 ${aiLoading ? 'animate-pulse' : ''}`} />
                    {aiLoading ? 'Analyzing...' : aiBriefing ? 'Refresh Briefing' : 'Generate Briefing'}
                  </button>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs space-y-1.5">
                  <div className="text-[11px] font-bold text-emerald-700">
                    Verified Database Facts ({range.label})
                  </div>
                  <ul className="space-y-1 text-[#0F172A]">
                    <li>
                      • Overdue follow-ups requiring action:{' '}
                      <strong>{analytics.followUps.filter((f) => f.isOverdue).length}</strong> · Delayed shipments:{' '}
                      <strong>{analytics.delayedShipments.length}</strong>
                    </li>
                    <li>
                      • Open customer receivables:{' '}
                      <strong className="tabular-nums">
                        ${analytics.accountingSummary.outstandingReceivablesUsd.toLocaleString()}
                      </strong>{' '}
                      · Supplier payables:{' '}
                      <strong className="tabular-nums">
                        ${analytics.accountingSummary.outstandingPayablesUsd.toLocaleString()}
                      </strong>
                    </li>
                    <li>
                      • Leading export market:{' '}
                      <strong>{analytics.revenueByCountry[0]?.country || 'No orders yet'}</strong>
                      {analytics.revenueByCountry[0]
                        ? ` (${analytics.revenueByCountry[0].units} units)`
                        : ''}
                    </li>
                  </ul>
                </div>

                {aiError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-[#DC2626] text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    {aiError}
                  </div>
                )}

                {aiBriefing ? (
                  <div className="p-3.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-xs text-[#0F172A] whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                    <div className="text-[11px] font-bold text-[#DC2626] mb-1.5">
                      Executive Synthesis · Generated {aiGeneratedAt}
                    </div>
                    {aiBriefing}
                  </div>
                ) : (
                  <div className="p-4 rounded-xl border border-dashed border-[#CBD5E1] text-xs text-[#64748B] text-center">
                    Click <strong className="text-[#0F172A]">Generate Briefing</strong> to run an executive summary covering sales performance, overdue risks, and recommended actions.
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => onNavigateSection('ai')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#DC2626] hover:underline cursor-pointer"
                >
                  Open Full Operations Assistant <ExternalLink className="w-3 h-3" />
                </button>
              </div>
            </section>
          )}

          {showHealth && (
            <section className="bg-white border border-[#E2E8F0] shadow-sm rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[#DC2626]" />
                    <h3 className="text-base font-bold text-[#0F172A] tracking-tight">
                      API &amp; System Health Monitor
                    </h3>
                  </div>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Real service diagnostics · Private credentials stay strictly server-side
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowErrorLogs((s) => !s)}
                    className="px-2.5 py-1.5 text-xs font-semibold text-[#0F172A] bg-white border border-[#E2E8F0] hover:bg-[#F8FAFC] rounded-lg cursor-pointer"
                  >
                    {showErrorLogs
                      ? 'Hide Logs'
                      : `View Logs (${(integrationConfig.errorLogs || []).length})`}
                  </button>
                  {canManageIntegrations && (
                    <button
                      type="button"
                      onClick={() => onNavigateSection('integrations')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F172A] hover:bg-slate-100 rounded-lg cursor-pointer"
                    >
                      Integrations <ExternalLink className="w-3 h-3 text-[#64748B]" />
                    </button>
                  )}
                </div>
              </div>

              <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden">
                {serviceRows.map((svc) => {
                  const Icon = svc.icon;
                  const isHealthy = svc.status === 'healthy';
                  const isDegraded = svc.status === 'degraded' || svc.status === 'unconfigured';
                  return (
                    <div
                      key={svc.key}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-white hover:bg-[#F8FAFC]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isHealthy
                              ? 'text-emerald-600'
                              : isDegraded
                              ? 'text-amber-600'
                              : 'text-[#DC2626]'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-[#0F172A] flex items-center gap-1.5">
                            {svc.name}
                            {isHealthy ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <WifiOff className="w-3.5 h-3.5 text-[#DC2626]" />
                            )}
                          </div>
                          <div className="text-[11px] text-[#64748B] truncate">{svc.detail}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="hidden sm:inline text-[10px] tabular-nums text-[#64748B]">
                          {svc.lastSync}
                        </span>
                        {svc.actionLabel && svc.onAction && (
                          <button
                            type="button"
                            disabled={testingKey === svc.key}
                            onClick={() => void svc.onAction?.()}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] bg-[#F8FAFC] border border-[#E2E8F0] hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <RefreshCw
                              className={`w-3 h-3 text-[#64748B] ${
                                testingKey === svc.key ? 'animate-spin' : ''
                              }`}
                            />
                            {svc.actionLabel}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {showErrorLogs && (
                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F172A] tabular-nums text-[11px] max-h-40 overflow-y-auto space-y-1">
                  {(integrationConfig.errorLogs || []).length === 0 ? (
                    <div className="text-[#64748B]">No recent API integration error logs recorded.</div>
                  ) : (
                    (integrationConfig.errorLogs || []).slice(0, 15).map((log) => (
                      <div key={log.id} className="flex gap-2">
                        <span className="text-[#64748B] shrink-0">{log.timestamp.slice(0, 19)}</span>
                        <span className="text-[#DC2626] font-semibold uppercase shrink-0">
                          [{log.provider}]
                        </span>
                        <span className="truncate">{log.message}</span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* RECENT ACTIVITY & IMMUTABLE AUDIT LOGS */}
      {/* ===================================================================== */}
      {showAuditLogs && canViewAudit && (
        <section className="bg-white border border-[#E2E8F0] shadow-sm rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#DC2626]" />
                <h3 className="text-base font-bold text-[#0F172A] tracking-tight">
                  Recent Activity &amp; Immutable Audit Trail ({auditLogs.length})
                </h3>
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">
                Append-only security ledger enforced by Firestore rules
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search user, action, ID..."
                  className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A]"
                />
              </div>
              <select
                value={auditModule}
                onChange={(e) => setAuditModule(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A]"
              >
                {auditTargets.map((t) => (
                  <option key={t} value={t}>
                    {t === 'ALL' ? 'All Modules' : t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#F8FAFC] text-[10px] uppercase tracking-wider text-[#64748B]">
                <tr>
                  <th className="px-3 py-2.5">Timestamp</th>
                  <th className="px-3 py-2.5">Actor / Role</th>
                  <th className="px-3 py-2.5">Action</th>
                  <th className="px-3 py-2.5">Module / Target</th>
                  <th className="px-3 py-2.5">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filteredAuditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-[#64748B]">
                      No audit events match your filter.
                    </td>
                  </tr>
                ) : (
                  filteredAuditLogs.map((log) => {
                    const ms = parseRecordDateMs(log.createdAt);
                    return (
                      <tr key={log.id} className="bg-white hover:bg-[#F8FAFC]">
                        <td className="px-3 py-2.5 tabular-nums text-[11px] text-[#64748B] whitespace-nowrap">
                          {ms ? new Date(ms).toLocaleString() : 'Logged'}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-semibold text-[#0F172A]">{log.actorEmail}</div>
                          <div className="text-[10px] uppercase tabular-nums text-[#64748B]">
                            {log.actorRole}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 tabular-nums font-semibold text-[#DC2626] whitespace-nowrap">
                          {log.action}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-[11px] text-[#64748B] whitespace-nowrap">
                          {log.targetType} · {log.targetId.slice(0, 16)}
                        </td>
                        <td className="px-3 py-2.5 text-[#0F172A] max-w-md truncate">
                          {log.summary}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
