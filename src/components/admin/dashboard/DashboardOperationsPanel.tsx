import {
  AlertTriangle,
  Anchor,
  ArrowUpDown,
  Car,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  Globe,
  Package,
  RefreshCw,
  Search,
  Ship,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { getVesselFreshness } from '../../../services/vesselTrackingService';
import type {
  AisServiceStatusResponse,
  CurrencyCode,
  ExportOrder,
  FinanceRecord,
  Quotation,
  RegisteredVessel,
  UserProfile,
  Vehicle,
} from '../../../types/portal';
import { VesselLeafletMap } from '../../VesselLeafletMap';
import {
  formatOrderHistoricalAmount,
  getOrderDateMs,
  type ComputedDashboardAnalytics,
} from './dashboardMetrics';

interface DashboardOperationsPanelProps {
  analytics: ComputedDashboardAnalytics;
  orders: ExportOrder[];
  vehicles: Vehicle[];
  users: UserProfile[];
  quotations: Quotation[];
  financeRecords: FinanceRecord[];
  vessels: RegisteredVessel[];
  aisStatus: AisServiceStatusResponse | null;
  currency: CurrencyCode;
  fxRates: Record<string, number>;
  showRecentOrders: boolean;
  showLogistics: boolean;
  onRefreshAis: () => Promise<void>;
  onNavigateSection: (section: string, opts?: { filter?: string; search?: string }) => void;
}

const PAGE_SIZE = 8;

export function DashboardOperationsPanel({
  analytics,
  orders,
  vehicles,
  users,
  quotations,
  vessels,
  aisStatus,
  currency,
  fxRates,
  showRecentOrders,
  showLogistics,
  onRefreshAis,
  onNavigateSection,
}: DashboardOperationsPanelProps) {
  const [search, setSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [orderStatusFilter, setOrderStatusFilter] = useState('ALL');
  const [shippingFilter, setShippingFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState<'date' | 'amount' | 'orderNumber'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [inspectOrder, setInspectOrder] = useState<ExportOrder | null>(null);
  const [selectedVesselId, setSelectedVesselId] = useState<string | null>(null);
  const [refreshingAis, setRefreshingAis] = useState(false);

  const vehicleById = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);
  const vehicleByStock = useMemo(() => new Map(vehicles.map((v) => [v.stockCode, v])), [vehicles]);
  const quoteById = useMemo(() => new Map(quotations.map((q) => [q.id, q])), [quotations]);
  const userById = useMemo(() => new Map(users.map((u) => [u.uid, u])), [users]);

  const enrichedOrders = useMemo(() => {
    return analytics.orderDerived.map(({ order, statuses }) => {
      const vehicle = vehicleById.get(order.vehicleId) || vehicleByStock.get(order.vehicleStockCode);
      const quote = order.quotationId ? quoteById.get(order.quotationId) : undefined;
      const customer = userById.get(order.customerId);
      const salesperson = quote?.preparedByName || customer?.assignedRepName || 'Export Desk';
      const dateMs = getOrderDateMs(order);
      return {
        order,
        statuses,
        vehicle,
        salesperson,
        chassisCode: vehicle?.chassisCode || order.vehicleStockCode || '—',
        thumbnail: vehicle?.images?.[0] || '',
        dateMs,
        dateLabel: dateMs ? new Date(dateMs).toISOString().slice(0, 10) : '—',
      };
    });
  }, [analytics.orderDerived, vehicleById, vehicleByStock, quoteById, userById]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedOrders
      .filter((row) => {
        if (paymentFilter !== 'ALL' && row.statuses.paymentStatus !== paymentFilter) return false;
        if (orderStatusFilter !== 'ALL' && row.statuses.orderStatus !== orderStatusFilter) return false;
        if (shippingFilter !== 'ALL' && row.statuses.shippingStatus !== shippingFilter) return false;
        if (q) {
          const hay =
            `${row.order.orderNumber} ${row.order.trackingCode} ${row.order.customerName} ${row.order.customerCompany} ${row.order.vehicleTitle} ${row.chassisCode} ${row.salesperson} ${row.order.destinationCountry} ${row.order.destinationPortName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'amount') {
          return sortDir === 'desc'
            ? b.order.totalCifUsd - a.order.totalCifUsd
            : a.order.totalCifUsd - b.order.totalCifUsd;
        }
        if (sortBy === 'orderNumber') {
          return sortDir === 'desc'
            ? b.order.orderNumber.localeCompare(a.order.orderNumber)
            : a.order.orderNumber.localeCompare(b.order.orderNumber);
        }
        return sortDir === 'desc' ? b.dateMs - a.dateMs : a.dateMs - b.dateMs;
      });
  }, [enrichedOrders, search, paymentFilter, orderStatusFilter, shippingFilter, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedOrders = filteredOrders.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const toggleSort = (col: 'date' | 'amount' | 'orderNumber') => {
    if (sortBy === col) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else {
      setSortBy(col);
      setSortDir('desc');
    }
  };

  const handleRefreshAis = async () => {
    setRefreshingAis(true);
    try {
      await onRefreshAis();
    } finally {
      setRefreshingAis(false);
    }
  };

  const statusTone = (status: string) => {
    if (['Paid', 'Completed', 'Delivered', 'Arrived'].includes(status)) {
      return 'text-emerald-700';
    }
    if (['Overdue', 'Delayed'].includes(status)) {
      return 'text-[#DC2626]';
    }
    if (['In Transit', 'Confirmed', 'Deposit Paid', 'In Progress'].includes(status)) {
      return 'text-[#2563EB]';
    }
    return 'text-amber-600';
  };

  return (
    <div className="space-y-6">
      {/* ===================================================================== */}
      {/* RECENT ORDERS TABLE (Crisp White Enterprise Card) */}
      {/* ===================================================================== */}
      {showRecentOrders && (
        <section className="bg-white border border-[#E2E8F0] shadow-sm rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-slate-100 border border-[#E2E8F0] text-[#0F172A] flex items-center justify-center shrink-0">
                <Package className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#0F172A] tracking-tight">
                  Recent Export Orders ({filteredOrders.length})
                </h3>
                <p className="text-xs text-[#64748B]">
                  Payment, Order, and Shipping statuses tracked independently · Historical FX locked on confirmed invoices
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigateSection('orders')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F172A] bg-[#F8FAFC] border border-[#E2E8F0] hover:bg-slate-100 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              View All Orders ({orders.length}) <ExternalLink className="w-3.5 h-3.5 text-[#64748B]" />
            </button>
          </div>

          {/* Filters Row */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search order ID, customer, vehicle, chassis..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#DC2626]/20 focus:border-[#DC2626]"
              />
            </div>

            <select
              value={paymentFilter}
              onChange={(e) => {
                setPaymentFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A]"
            >
              <option value="ALL">Payment: All</option>
              <option value="Paid">Paid</option>
              <option value="Deposit Paid">Deposit Paid</option>
              <option value="Pending">Pending</option>
              <option value="Overdue">Overdue</option>
            </select>

            <select
              value={orderStatusFilter}
              onChange={(e) => {
                setOrderStatusFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A]"
            >
              <option value="ALL">Order: All</option>
              <option value="Pending">Pending</option>
              <option value="Confirmed">Confirmed</option>
              <option value="In Progress">In Progress</option>
              <option value="Completed">Completed</option>
            </select>

            <select
              value={shippingFilter}
              onChange={(e) => {
                setShippingFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A]"
            >
              <option value="ALL">Shipping: All</option>
              <option value="Not Booked">Not Booked</option>
              <option value="Awaiting Shipment">Awaiting Shipment</option>
              <option value="In Transit">In Transit</option>
              <option value="Arrived">Arrived</option>
              <option value="Delivered">Delivered</option>
              <option value="Delayed">Delayed</option>
            </select>
          </div>

          {/* Orders Table */}
          <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#F8FAFC] text-[10px] uppercase tracking-wider text-[#64748B]">
                <tr>
                  <th className="px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort('orderNumber')}
                      className="inline-flex items-center gap-1 cursor-pointer hover:text-[#0F172A]"
                    >
                      Order ID <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Vehicle &amp; Chassis</th>
                  <th className="px-3 py-2.5">Destination</th>
                  <th className="px-3 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('amount')}
                      className="inline-flex items-center gap-1 cursor-pointer hover:text-[#0F172A]"
                    >
                      Amount <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5">Payment</th>
                  <th className="px-3 py-2.5">Shipping</th>
                  <th className="px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort('date')}
                      className="inline-flex items-center gap-1 cursor-pointer hover:text-[#0F172A]"
                    >
                      Date <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {pagedOrders.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-[#64748B]">
                      No orders found matching your filters.
                    </td>
                  </tr>
                ) : (
                  pagedOrders.map((row) => {
                    const amt = formatOrderHistoricalAmount(row.order, currency, fxRates);
                    return (
                      <tr key={row.order.id} className="bg-white hover:bg-[#F8FAFC]">
                        <td className="px-3 py-2.5 tabular-nums font-bold text-[#0F172A] whitespace-nowrap">
                          {row.order.orderNumber}
                          <div className="text-[10px] font-normal text-[#64748B]">
                            {row.order.trackingCode}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-[#0F172A]">{row.order.customerName}</div>
                          {row.order.customerCompany && (
                            <div className="text-[11px] text-[#64748B] truncate max-w-[140px]">
                              {row.order.customerCompany}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2.5">
                            {row.thumbnail ? (
                              <img
                                src={row.thumbnail}
                                alt={row.order.vehicleTitle}
                                referrerPolicy="no-referrer"
                                className="w-10 h-8 rounded object-cover border border-[#E2E8F0] shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-8 rounded bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center shrink-0">
                                <Car className="w-4 h-4 text-[#64748B]" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-[#0F172A] truncate max-w-[180px]">
                                {row.order.vehicleTitle}
                              </div>
                              <div className="text-[10px] tabular-nums text-[#64748B]">
                                {row.chassisCode}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-[#0F172A] whitespace-nowrap">
                          <div>{row.order.destinationCountry || '—'}</div>
                          <div className="text-[10px] text-[#64748B] truncate max-w-[130px]">
                            {row.order.destinationPortName}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="font-bold tabular-nums text-[#0F172A]">{amt.primary}</div>
                          {amt.lockedNote && (
                            <div className="text-[10px] text-[#64748B] tabular-nums">
                              {amt.lockedNote}
                            </div>
                          )}
                        </td>
                        <td
                          className={`px-3 py-2.5 font-semibold whitespace-nowrap ${statusTone(
                            row.statuses.paymentStatus
                          )}`}
                        >
                          {row.statuses.paymentStatus}
                        </td>
                        <td
                          className={`px-3 py-2.5 font-semibold whitespace-nowrap ${statusTone(
                            row.statuses.shippingStatus
                          )}`}
                        >
                          {row.statuses.shippingStatus}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-[#64748B] whitespace-nowrap">
                          {row.dateLabel}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setInspectOrder(row.order)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] bg-[#F8FAFC] border border-[#E2E8F0] hover:bg-slate-100 rounded-md cursor-pointer"
                          >
                            <Eye className="w-3 h-3 text-[#64748B]" /> Details
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-[#64748B]">
              <span>
                Showing {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, filteredOrders.length)} of {filteredOrders.length}{' '}
                orders
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 tabular-nums font-semibold text-[#0F172A]">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* LOGISTICS & GLOBAL BUSINESS OVERVIEW (Crisp White Enterprise Card) */}
      {/* ===================================================================== */}
      {showLogistics && (
        <section className="bg-white border border-[#E2E8F0] shadow-sm rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#DC2626]" />
                <h3 className="text-base font-bold text-[#0F172A] tracking-tight">
                  Logistics &amp; Global Export Operations
                </h3>
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">
                Real AIS vessel telemetry &amp; destination port throughput · Last AIS sync:{' '}
                <span className="tabular-nums">
                  {aisStatus?.lastSyncAt
                    ? new Date(aisStatus.lastSyncAt).toLocaleString()
                    : 'Not synced yet'}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRefreshAis()}
                disabled={refreshingAis}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F172A] border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] rounded-lg cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#64748B] ${refreshingAis ? 'animate-spin' : ''}`} />
                Sync AIS
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection('logistics')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F172A] bg-[#F8FAFC] border border-[#E2E8F0] hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Open Logistics <ExternalLink className="w-3.5 h-3.5 text-[#64748B]" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <div className="xl:col-span-2 rounded-xl overflow-hidden border border-[#E2E8F0]">
              <VesselLeafletMap
                vessels={vessels}
                selectedVesselId={selectedVesselId}
                onSelectVessel={(id) => setSelectedVesselId(id)}
                heightClass="h-[340px]"
              />
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                  <div className="text-[11px] font-medium text-[#64748B]">Upcoming ETD</div>
                  <div className="text-xl font-bold text-[#0F172A] tabular-nums mt-0.5">
                    {analytics.upcomingDepartures.length}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                  <div className="text-[11px] font-medium text-[#64748B]">Upcoming ETA</div>
                  <div className="text-xl font-bold text-[#0F172A] tabular-nums mt-0.5">
                    {analytics.upcomingArrivals.length}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                  <div className="text-[11px] font-medium text-[#64748B]">Active Vessels</div>
                  <div className="text-xl font-bold text-emerald-700 tabular-nums mt-0.5">
                    {vessels.length}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                  <div className="text-[11px] font-medium text-[#64748B]">Delayed Units</div>
                  <div
                    className={`text-xl font-bold tabular-nums mt-0.5 ${
                      analytics.delayedShipments.length > 0 ? 'text-[#DC2626]' : 'text-emerald-600'
                    }`}
                  >
                    {analytics.delayedShipments.length}
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl border border-[#E2E8F0] bg-white">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A] mb-2.5">
                  <Anchor className="w-3.5 h-3.5 text-[#DC2626]" />
                  Destination Port Volume
                </div>
                {analytics.portStatistics.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No active destination ports yet.</p>
                ) : (
                  <div className="space-y-2 max-h-44 overflow-y-auto text-xs">
                    {analytics.portStatistics.slice(0, 6).map((p) => (
                      <div
                        key={p.portName}
                        className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-0"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#0F172A] truncate">{p.portName}</div>
                          <div className="text-[10px] text-[#64748B]">
                            {p.inTransit} in transit{p.delayed > 0 ? ` · ${p.delayed} delayed` : ''}
                          </div>
                        </div>
                        <span className="tabular-nums font-bold text-[#0F172A] shrink-0">
                          {p.shipments}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="border-t border-[#E2E8F0] pt-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Ship className="w-4 h-4 text-[#64748B]" />
                <h4 className="text-xs font-bold text-[#0F172A]">
                  Registered Vessels &amp; Active Shipment Schedule
                </h4>
              </div>
              <span className="text-[11px] text-[#64748B]">
                Verified AIS &amp; coordinator-logged positions
              </span>
            </div>

            {vessels.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#64748B] text-center">
                No vessels registered in Firestore yet. Register vessels in Logistics or API Integrations.
              </div>
            ) : (
              <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F8FAFC] text-[10px] uppercase tracking-wider text-[#64748B]">
                    <tr>
                      <th className="px-3 py-2.5">Vessel / MMSI</th>
                      <th className="px-3 py-2.5">Departure Port</th>
                      <th className="px-3 py-2.5">Destination Port</th>
                      <th className="px-3 py-2.5">ETD / ETA</th>
                      <th className="px-3 py-2.5">Latest Position</th>
                      <th className="px-3 py-2.5">Last Updated</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {vessels.slice(0, 8).map((v) => {
                      const freshness = getVesselFreshness(v);
                      const linkedOrders = orders.filter(
                        (o) =>
                          o.vesselId === v.id ||
                          o.vesselMmsi === v.mmsi ||
                          (o.vesselName && o.vesselName.toLowerCase() === v.name.toLowerCase())
                      );
                      const etd = linkedOrders.find((o) => o.etdDate)?.etdDate || '—';
                      const eta =
                        v.etaManual ||
                        v.etaReported ||
                        linkedOrders.find((o) => o.etaDate)?.etaDate ||
                        '—';
                      return (
                        <tr
                          key={v.id}
                          onClick={() => setSelectedVesselId(v.id)}
                          className="bg-white hover:bg-[#F8FAFC] cursor-pointer"
                        >
                          <td className="px-3 py-2.5">
                            <div className="font-bold text-[#0F172A]">{v.name}</div>
                            <div className="text-[10px] tabular-nums text-[#64748B]">
                              MMSI {v.mmsi} {v.voyageNumber ? `· Voy ${v.voyageNumber}` : ''}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-[#0F172A]">
                            {v.originPort || 'Japan Export Port'}
                          </td>
                          <td className="px-3 py-2.5 text-[#0F172A]">
                            {v.destinationPort || v.aisDestination || '—'}
                          </td>
                          <td className="px-3 py-2.5 tabular-nums text-[11px] text-[#0F172A]">
                            <div>ETD: {etd}</div>
                            <div className="text-[#64748B]">ETA: {eta}</div>
                          </td>
                          <td className="px-3 py-2.5">
                            {typeof v.latitude === 'number' && typeof v.longitude === 'number' ? (
                              <div className="tabular-nums text-[11px] text-[#0F172A]">
                                {v.latitude.toFixed(3)}, {v.longitude.toFixed(3)}
                                {v.speedKnots !== null ? ` · ${v.speedKnots} kn` : ''}
                              </div>
                            ) : v.manualLocationNote ? (
                              <div className="text-[11px] text-[#64748B]">
                                Coordinator note: {v.manualLocationNote}
                              </div>
                            ) : (
                              <span className="text-[11px] text-[#94A3B8]">
                                No live AIS fix received
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-[11px]">
                            <div
                              className={`font-semibold ${
                                freshness.status === 'live'
                                  ? 'text-emerald-600'
                                  : freshness.status === 'stale'
                                  ? 'text-[#DC2626]'
                                  : 'text-[#64748B]'
                              }`}
                            >
                              {freshness.label}
                            </div>
                            <div className="text-[10px] tabular-nums text-[#64748B]">
                              {v.lastAisUpdateAt
                                ? new Date(v.lastAisUpdateAt).toLocaleString()
                                : v.manualUpdatedAt
                                ? new Date(v.manualUpdatedAt).toLocaleString()
                                : 'Awaiting feed'}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Order Quick-Inspect Modal */}
      {inspectOrder && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8F0] rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs tabular-nums text-[#DC2626] font-bold">
                  {inspectOrder.orderNumber} · {inspectOrder.trackingCode}
                </div>
                <h4 className="text-base font-bold text-[#0F172A] mt-0.5">
                  {inspectOrder.vehicleTitle}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setInspectOrder(null)}
                className="p-1 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <div className="text-[#64748B]">Customer</div>
                <div className="font-semibold text-[#0F172A] mt-0.5">
                  {inspectOrder.customerName}
                </div>
                <div className="text-[#64748B]">{inspectOrder.customerCompany}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <div className="text-[#64748B]">Destination</div>
                <div className="font-semibold text-[#0F172A] mt-0.5">
                  {inspectOrder.destinationPortName}
                </div>
                <div className="text-[#64748B] uppercase">{inspectOrder.shippingMethod}</div>
              </div>
              <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <div className="text-[#64748B]">Order CIF Value</div>
                <div className="font-bold text-[#0F172A] tabular-nums mt-0.5">
                  {formatOrderHistoricalAmount(inspectOrder, currency, fxRates).primary}
                </div>
                {inspectOrder.lockedExchangeRate && (
                  <div className="text-[10px] text-[#64748B] tabular-nums">
                    Locked Rate: {inspectOrder.lockedExchangeRate} ({inspectOrder.lockedCurrency})
                  </div>
                )}
              </div>
              <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                <div className="text-[#64748B]">Vessel &amp; Schedule</div>
                <div className="font-semibold text-[#0F172A] mt-0.5">
                  {inspectOrder.vesselName || 'Not assigned'}
                </div>
                <div className="text-[11px] tabular-nums text-[#64748B]">
                  ETD {inspectOrder.etdDate || '—'} · ETA {inspectOrder.etaDate || '—'}
                </div>
              </div>
            </div>
            {inspectOrder.etaDate &&
              new Date(inspectOrder.etaDate).getTime() < Date.now() &&
              !['arrived_port', 'completed'].includes(inspectOrder.milestone) && (
                <div className="flex items-center gap-2 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[#DC2626] text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Shipment ETA has passed without arrival confirmation. Review in Logistics.
                </div>
              )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setInspectOrder(null)}
                className="px-3.5 py-2 text-xs font-semibold text-[#64748B] hover:bg-[#F8FAFC] rounded-lg cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const num = inspectOrder.orderNumber;
                  setInspectOrder(null);
                  onNavigateSection('orders', { search: num });
                }}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer"
              >
                Manage in Orders Module
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
