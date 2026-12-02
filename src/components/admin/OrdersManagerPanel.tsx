import {
  CheckCircle2,
  ClipboardList,
  Lock,
  MessageSquare,
  Plus,
  Search,
  Send,
  Ship,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { GLOBAL_PORTS, TRADE_MILESTONE_META, TRADE_MILESTONE_ORDER } from '../../data/ports';
import { postOrderMessage } from '../../services/firestoreService';
import {
  advanceOrderMilestoneWithHistory,
  createConnectedExportOrder,
} from '../../services/enterpriseService';
import {
  EmptyState,
  FieldError,
  PaginationBar,
  SlideDrawer,
  StatusBadge,
} from '../ui/DesignSystem';
import { formatDate, formatDateTime, formatUsdInCurrency } from '../../utils/formatters';
import type {
  CompanySettings,
  CurrencyCode,
  ExportOrder,
  FinanceRecord,
  OrderMessage,
  PersistedUserRole,
  ShippingMethod,
  TradeOrderMilestone,
  UserProfile,
  UserRole,
  Vehicle,
} from '../../types/portal';

interface OrdersManagerPanelProps {
  orders: ExportOrder[];
  vehicles: Vehicle[];
  users: UserProfile[];
  financeRecords: FinanceRecord[];
  messages: OrderMessage[];
  companySettings: CompanySettings;
  currency: CurrencyCode;
  rates: Record<string, number>;
  currentUser: UserProfile | null;
  currentRole: UserRole;
  canCreateOrder: boolean;
  canAdvanceMilestone: boolean;
  onToast: (msg: string) => void;
}

const PAGE_SIZE = 25;

export function OrdersManagerPanel({
  orders,
  vehicles,
  users,
  financeRecords,
  messages,
  companySettings,
  currency,
  rates,
  currentUser,
  currentRole,
  canCreateOrder,
  canAdvanceMilestone,
  onToast,
}: OrdersManagerPanelProps) {
  const [search, setSearch] = useState('');
  const [milestoneFilter, setMilestoneFilter] = useState<string>('ALL');
  const [portFilter, setPortFilter] = useState<string>('ALL');
  const [page, setPage] = useState(1);

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [drawerMilestone, setDrawerMilestone] = useState<TradeOrderMilestone>('vehicle_purchased');
  const [milestoneNote, setMilestoneNote] = useState('');
  const [savingMilestone, setSavingMilestone] = useState(false);

  // Order notes / messages
  const [noteBody, setNoteBody] = useState('');
  const [noteIsInternal, setNoteIsInternal] = useState(true);
  const [sendingNote, setSendingNote] = useState(false);

  // New Order drawer
  const [showNewOrder, setShowNewOrder] = useState(false);
  const [newCustomerId, setNewCustomerId] = useState('');
  const [newVehicleId, setNewVehicleId] = useState('');
  const [newCustomVehicleTitle, setNewCustomVehicleTitle] = useState('');
  const [newPortId, setNewPortId] = useState('southampton-uk');
  const [newMethod, setNewMethod] = useState<ShippingMethod>('roro');
  const [newFobUsd, setNewFobUsd] = useState(12000);
  const [newFreightUsd, setNewFreightUsd] = useState(1600);
  const [newInspectionUsd, setNewInspectionUsd] = useState(165);
  const [newCurrency, setNewCurrency] = useState<CurrencyCode>('GBP');
  const [newErrors, setNewErrors] = useState<Record<string, string>>({});
  const [creatingOrder, setCreatingOrder] = useState(false);

  const customers = useMemo(
    () => users.filter((u) => (u.role === 'customer' || u.role === 'dealer') && !u.archived),
    [users]
  );

  // Role-scoped orders
  const scopedOrders = useMemo(() => {
    const active = orders.filter((o) => !o.archived);
    if (currentRole === 'sales' && currentUser) {
      return active.filter((o) => o.assignedRepUid === currentUser.uid);
    }
    if (currentRole === 'team_lead' && currentUser) {
      return active.filter(
        (o) => o.assignedRepUid === currentUser.uid || o.teamLeadUid === currentUser.uid
      );
    }
    return active;
  }, [orders, currentRole, currentUser]);

  const paidByOrderId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const f of financeRecords) {
      if (f.type === 'payment' && f.reconciled && f.status !== 'reversed' && f.orderId) {
        map[f.orderId] = (map[f.orderId] || 0) + (Number(f.amountUsd) || 0);
      }
    }
    return map;
  }, [financeRecords]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedOrders.filter((o) => {
      if (milestoneFilter !== 'ALL' && o.milestone !== milestoneFilter) return false;
      if (portFilter !== 'ALL' && !o.destinationPortName.toLowerCase().includes(portFilter.toLowerCase())) {
        return false;
      }
      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerCompany.toLowerCase().includes(q) ||
        o.vehicleTitle.toLowerCase().includes(q) ||
        o.vehicleStockCode.toLowerCase().includes(q) ||
        (o.assignedRepName || '').toLowerCase().includes(q)
      );
    });
  }, [scopedOrders, search, milestoneFilter, portFilter]);

  const pagedOrders = useMemo(
    () => filteredOrders.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredOrders, page]
  );

  const selectedOrder = useMemo(
    () => scopedOrders.find((o) => o.id === selectedOrderId) || null,
    [scopedOrders, selectedOrderId]
  );

  const selectedOrderMessages = useMemo(
    () => (selectedOrder ? messages.filter((m) => m.orderId === selectedOrder.id) : []),
    [messages, selectedOrder]
  );

  const openOrderDrawer = (ord: ExportOrder) => {
    setSelectedOrderId(ord.id);
    setDrawerMilestone(ord.milestone);
    setMilestoneNote('');
  };

  const handleAdvanceMilestone = async () => {
    if (!selectedOrder) return;
    setSavingMilestone(true);
    try {
      await advanceOrderMilestoneWithHistory({
        order: selectedOrder,
        nextMilestone: drawerMilestone,
        note: milestoneNote,
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Staff',
      });
      onToast(`Order ${selectedOrder.orderNumber} updated to ${TRADE_MILESTONE_META[drawerMilestone]?.shortLabel}`);
      setMilestoneNote('');
    } finally {
      setSavingMilestone(false);
    }
  };

  const handleSendNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder || !noteBody.trim() || !currentUser) return;
    setSendingNote(true);
    try {
      await postOrderMessage({
        orderId: selectedOrder.id,
        customerId: selectedOrder.customerId,
        senderUid: currentUser.uid,
        senderName: currentUser.displayName || currentUser.email,
        senderRole: currentUser.role as PersistedUserRole,
        body: noteBody.trim(),
        isInternalStaffOnly: noteIsInternal,
      });
      setNoteBody('');
      onToast(noteIsInternal ? 'Internal staff note saved' : 'Customer-visible update sent');
    } finally {
      setSendingNote(false);
    }
  };

  const handleSelectVehicleForNewOrder = (vehId: string) => {
    setNewVehicleId(vehId);
    const v = vehicles.find((x) => x.id === vehId);
    if (v) {
      setNewCustomVehicleTitle(`${v.year} ${v.make} ${v.model} ${v.trim}`.trim());
      setNewFobUsd(v.fobPriceUsd || 10000);
    }
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const cust = customers.find((c) => c.uid === newCustomerId);
    if (!cust) errs.customer = 'Select a customer.';
    if (!newVehicleId && !newCustomVehicleTitle.trim()) {
      errs.vehicle = 'Select a stock vehicle or enter vehicle details.';
    }
    if (newFobUsd <= 0) errs.fob = 'Vehicle price must be greater than 0.';
    setNewErrors(errs);
    if (Object.keys(errs).length > 0 || !cust) return;

    const veh = vehicles.find((v) => v.id === newVehicleId);
    const port = GLOBAL_PORTS.find((p) => p.id === newPortId) || GLOBAL_PORTS[0];

    setCreatingOrder(true);
    try {
      const created = await createConnectedExportOrder({
        existingOrders: orders,
        existingFinance: financeRecords,
        invoicePrefix: companySettings.invoicePrefix || 'AUZ-INV',
        customerId: cust.uid,
        customerName: cust.displayName,
        customerCompany: cust.companyName || cust.displayName,
        vehicleId: veh?.id || '',
        vehicleStockCode: veh?.stockCode || 'CUSTOM',
        vehicleTitle: newCustomVehicleTitle.trim() || `${veh?.year} ${veh?.make} ${veh?.model}`,
        listingType: veh?.listingType || 'auzio_stock',
        destinationCountry: port.country,
        destinationPortId: port.id,
        destinationPortName: `${port.name}, ${port.country}`,
        shippingMethod: newMethod,
        fobUsd: newFobUsd,
        freightUsd: newFreightUsd,
        inspectionUsd: newInspectionUsd,
        insuranceUsd: 0,
        currency: newCurrency,
        lockedExchangeRate: rates[newCurrency] || 1,
        assignedRepUid: currentUser?.uid || '',
        assignedRepName: currentUser?.displayName || currentUser?.email || 'Sales Desk',
        teamLeadUid: currentUser?.teamLeadUid || '',
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Staff',
      });
      onToast(`Created ${created.orderNumber} and auto-issued Proforma Invoice`);
      setShowNewOrder(false);
      setNewCustomerId('');
      setNewVehicleId('');
      setNewCustomVehicleTitle('');
    } finally {
      setCreatingOrder(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold text-[#111827]">Orders</h1>
          <p className="text-[14px] text-[#6B7280]">
            Connected export orders synced automatically with Inventory, Container Logistics, Accounts, and Customer Portal.
          </p>
        </div>
        {canCreateOrder && (
          <button
            type="button"
            onClick={() => setShowNewOrder(true)}
            className="auzio-btn-primary"
          >
            <Plus className="h-4 w-4" /> New Order
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="auzio-card p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search order #, customer, vehicle, stock code, rep..."
            className="auzio-input pl-9"
          />
        </div>
        <select
          value={milestoneFilter}
          onChange={(e) => {
            setMilestoneFilter(e.target.value);
            setPage(1);
          }}
          className="auzio-input w-auto min-w-[180px]"
        >
          <option value="ALL">All Stages ({scopedOrders.length})</option>
          {TRADE_MILESTONE_ORDER.map((m) => (
            <option key={m} value={m}>
              {TRADE_MILESTONE_META[m].shortLabel}
            </option>
          ))}
        </select>
        <select
          value={portFilter}
          onChange={(e) => {
            setPortFilter(e.target.value);
            setPage(1);
          }}
          className="auzio-input w-auto min-w-[160px]"
        >
          <option value="ALL">All Ports</option>
          <option value="Southampton">Southampton (UK)</option>
          <option value="Liverpool">Liverpool (UK)</option>
          <option value="United Kingdom">All UK Ports</option>
        </select>
      </div>

      {/* Full-Width Orders Table */}
      {filteredOrders.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-6 w-6" />}
          title="No orders match your filters"
          description="Orders are created automatically when a quotation is accepted or an auction bid is won, or you can create one manually."
          actionLabel={canCreateOrder ? 'Create First Order' : undefined}
          onAction={canCreateOrder ? () => setShowNewOrder(true) : undefined}
        />
      ) : (
        <div className="auzio-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-[#F7F8FA] border-b border-[#E5E7EB]">
                <tr className="text-[12px] font-semibold text-[#6B7280]">
                  <th className="px-4 py-3">Order #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Vehicle</th>
                  <th className="px-4 py-3">Rep</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3">ETA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-[14px]">
                {pagedOrders.map((ord) => {
                  const paidUsd = paidByOrderId[ord.id] ?? ord.paidUsd ?? 0;
                  const balanceUsd = Math.max(0, (ord.totalCifUsd || 0) - paidUsd);
                  const stageTone =
                    ord.milestone === 'completed'
                      ? 'green'
                      : ord.milestone === 'shipped' || ord.milestone === 'arrived_port'
                        ? 'blue'
                        : ord.milestone === 'payment_pending'
                          ? 'amber'
                          : 'neutral';
                  return (
                    <tr
                      key={ord.id}
                      onClick={() => openOrderDrawer(ord)}
                      className="cursor-pointer hover:bg-[#F7F8FA] transition-colors"
                    >
                      <td className="px-4 py-3.5 font-semibold text-[#0B1B33] tabular-nums whitespace-nowrap">
                        <div>{ord.orderNumber}</div>
                        <div className="text-[12px] font-normal text-[#6B7280]">
                          {ord.containerNumber || ord.destinationPortName}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-[#111827]">{ord.customerCompany || ord.customerName}</div>
                        <div className="text-[12px] text-[#6B7280]">{ord.customerName}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-[#111827]">{ord.vehicleTitle}</div>
                        <div className="text-[12px] text-[#6B7280] tabular-nums">{ord.vehicleStockCode}</div>
                      </td>
                      <td className="px-4 py-3.5 text-[#6B7280] whitespace-nowrap">
                        {ord.assignedRepName || 'Unassigned'}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-[#111827] tabular-nums whitespace-nowrap">
                        {formatUsdInCurrency(ord.totalCifUsd, currency, rates)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-medium text-[#16A34A] tabular-nums whitespace-nowrap">
                        {formatUsdInCurrency(paidUsd, currency, rates)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold tabular-nums whitespace-nowrap">
                        <span className={balanceUsd > 0 ? 'text-[#D97706]' : 'text-[#16A34A]'}>
                          {formatUsdInCurrency(balanceUsd, currency, rates)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <StatusBadge tone={stageTone}>
                          {TRADE_MILESTONE_META[ord.milestone]?.shortLabel || ord.milestone}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3.5 text-[#6B7280] tabular-nums whitespace-nowrap">
                        {ord.etaDate ? formatDate(ord.etaDate) : 'TBD'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={page}
            pageSize={PAGE_SIZE}
            totalItems={filteredOrders.length}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* Order Detail Slide Drawer */}
      <SlideDrawer
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrderId(null)}
        widthClass="max-w-2xl"
        title={selectedOrder ? `${selectedOrder.orderNumber} — ${selectedOrder.vehicleTitle}` : 'Order'}
        subtitle={
          selectedOrder
            ? `${selectedOrder.customerCompany || selectedOrder.customerName} · Tracking: ${selectedOrder.trackingCode}`
            : ''
        }
      >
        {selectedOrder && (
          <div className="space-y-6">
            {/* Financial & Container Strip */}
            {(() => {
              const paidUsd = paidByOrderId[selectedOrder.id] ?? selectedOrder.paidUsd ?? 0;
              const balUsd = Math.max(0, (selectedOrder.totalCifUsd || 0) - paidUsd);
              return (
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3">
                    <div className="text-[12px] text-[#6B7280]">Order Total</div>
                    <div className="mt-1 text-[16px] font-semibold text-[#111827] tabular-nums">
                      {formatUsdInCurrency(selectedOrder.totalCifUsd, currency, rates)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3">
                    <div className="text-[12px] text-[#6B7280]">Verified Paid</div>
                    <div className="mt-1 text-[16px] font-semibold text-[#16A34A] tabular-nums">
                      {formatUsdInCurrency(paidUsd, currency, rates)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-3">
                    <div className="text-[12px] text-[#6B7280]">Balance Due</div>
                    <div className={`mt-1 text-[16px] font-semibold tabular-nums ${balUsd > 0 ? 'text-[#D97706]' : 'text-[#16A34A]'}`}>
                      {formatUsdInCurrency(balUsd, currency, rates)}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Vessel / Container Details */}
            <div className="rounded-xl border border-[#E5E7EB] p-4 space-y-2">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-[#111827]">
                <Ship className="h-4 w-4 text-[#0B1B33]" /> Shipping & Container Details
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-[12px]">
                <div>
                  <span className="text-[#6B7280]">Destination Port:</span>
                  <div className="font-medium text-[#111827]">{selectedOrder.destinationPortName}</div>
                </div>
                <div>
                  <span className="text-[#6B7280]">Container #:</span>
                  <div className="font-medium text-[#111827]">{selectedOrder.containerNumber || 'Not assigned'}</div>
                </div>
                <div>
                  <span className="text-[#6B7280]">Vessel / Voyage:</span>
                  <div className="font-medium text-[#111827]">
                    {selectedOrder.vesselName || 'TBD'} {selectedOrder.voyageNumber ? `(${selectedOrder.voyageNumber})` : ''}
                  </div>
                </div>
                <div>
                  <span className="text-[#6B7280]">B/L Number:</span>
                  <div className="font-medium text-[#111827]">{selectedOrder.blNumber || 'Pending'}</div>
                </div>
                <div>
                  <span className="text-[#6B7280]">ETD:</span>
                  <div className="font-medium text-[#111827]">{formatDate(selectedOrder.etdDate)}</div>
                </div>
                <div>
                  <span className="text-[#6B7280]">ETA:</span>
                  <div className="font-medium text-[#111827]">{formatDate(selectedOrder.etaDate)}</div>
                </div>
              </div>
            </div>

            {/* 14-Stage Milestone Progression */}
            <div className="rounded-xl border border-[#E5E7EB] p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[16px] font-semibold text-[#111827]">Order Milestones (14 Stages)</h3>
                <StatusBadge tone="blue">
                  {TRADE_MILESTONE_META[selectedOrder.milestone]?.shortLabel}
                </StatusBadge>
              </div>

              {canAdvanceMilestone && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    value={drawerMilestone}
                    onChange={(e) => setDrawerMilestone(e.target.value as TradeOrderMilestone)}
                    className="auzio-input sm:col-span-2"
                  >
                    {TRADE_MILESTONE_ORDER.map((m, idx) => (
                      <option key={m} value={m}>
                        {idx + 1}. {TRADE_MILESTONE_META[m].label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleAdvanceMilestone}
                    disabled={savingMilestone}
                    className="auzio-btn-primary"
                  >
                    <CheckCircle2 className="h-4 w-4" /> Update Stage
                  </button>
                  <input
                    type="text"
                    value={milestoneNote}
                    onChange={(e) => setMilestoneNote(e.target.value)}
                    placeholder="Optional stage update note..."
                    className="auzio-input sm:col-span-3"
                  />
                </div>
              )}

              {selectedOrder.milestoneHistory && selectedOrder.milestoneHistory.length > 0 && (
                <div className="space-y-2 border-t border-[#E5E7EB] pt-3">
                  <div className="text-[12px] font-semibold text-[#6B7280]">Milestone History</div>
                  {selectedOrder.milestoneHistory.slice().reverse().map((h, i) => (
                    <div key={i} className="flex items-start justify-between gap-2 text-[12px]">
                      <div>
                        <span className="font-semibold text-[#111827]">
                          {TRADE_MILESTONE_META[h.milestone]?.shortLabel || h.milestone}
                        </span>{' '}
                        <span className="text-[#6B7280]">by {h.actorName}</span>
                        {h.note && <p className="text-[#6B7280]">{h.note}</p>}
                      </div>
                      <span className="text-[#6B7280] tabular-nums whitespace-nowrap">
                        {formatDateTime(h.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Customer-Visible vs Internal Notes */}
            <div className="rounded-xl border border-[#E5E7EB] p-4 space-y-4">
              <div className="flex items-center gap-2 text-[16px] font-semibold text-[#111827]">
                <MessageSquare className="h-4 w-4 text-[#0B1B33]" /> Order Notes & Messages
              </div>

              <div className="space-y-2 max-h-60 overflow-y-auto">
                {selectedOrderMessages.length === 0 ? (
                  <p className="text-[12px] text-[#6B7280]">No notes recorded for this order yet.</p>
                ) : (
                  selectedOrderMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`rounded-lg border p-3 text-[13px] ${
                        msg.isInternalStaffOnly
                          ? 'border-[#D97706]/30 bg-[#D97706]/5'
                          : 'border-[#2563EB]/20 bg-[#2563EB]/5'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-semibold text-[#111827]">{msg.senderName}</span>
                        <StatusBadge tone={msg.isInternalStaffOnly ? 'amber' : 'blue'}>
                          {msg.isInternalStaffOnly ? (
                            <>
                              <Lock className="h-3 w-3" /> Internal Staff Only
                            </>
                          ) : (
                            'Visible to Customer'
                          )}
                        </StatusBadge>
                      </div>
                      <p className="text-[#111827] whitespace-pre-wrap">{msg.body}</p>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSendNote} className="space-y-2 border-t border-[#E5E7EB] pt-3">
                <div className="flex items-center gap-4 text-[12px]">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-[#111827]">
                    <input
                      type="radio"
                      checked={noteIsInternal}
                      onChange={() => setNoteIsInternal(true)}
                      className="accent-[#D97706]"
                    />
                    Internal Staff Note (Hidden from customer)
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-[#111827]">
                    <input
                      type="radio"
                      checked={!noteIsInternal}
                      onChange={() => setNoteIsInternal(false)}
                      className="accent-[#2563EB]"
                    />
                    Customer-Visible Message
                  </label>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    placeholder={
                      noteIsInternal ? 'Write internal staff note...' : 'Write message visible in Customer Portal...'
                    }
                    className="auzio-input flex-1"
                  />
                  <button type="submit" disabled={sendingNote || !noteBody.trim()} className="auzio-btn-primary">
                    <Send className="h-4 w-4" /> Post
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </SlideDrawer>

      {/* New Order Drawer */}
      <SlideDrawer
        open={showNewOrder}
        onClose={() => setShowNewOrder(false)}
        title="Create New Export Order"
        subtitle="Automatically reserves the selected vehicle and issues a draft Proforma Invoice in Accounts."
        footer={
          <>
            <button type="button" onClick={() => setShowNewOrder(false)} className="auzio-btn-secondary">
              Cancel
            </button>
            <button
              type="submit"
              form="new-order-form"
              disabled={creatingOrder}
              className="auzio-btn-primary"
            >
              {creatingOrder ? 'Creating...' : 'Create Order & Issue Proforma'}
            </button>
          </>
        }
      >
        <form id="new-order-form" onSubmit={handleCreateOrder} className="space-y-4">
          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Customer *</label>
            <select
              value={newCustomerId}
              onChange={(e) => setNewCustomerId(e.target.value)}
              className="auzio-input"
            >
              <option value="">Select registered customer or dealer...</option>
              {customers.map((c) => (
                <option key={c.uid} value={c.uid}>
                  {c.companyName || c.displayName} ({c.email})
                </option>
              ))}
            </select>
            <FieldError error={newErrors.customer} />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">
              Select Stock Vehicle (Optional)
            </label>
            <select
              value={newVehicleId}
              onChange={(e) => handleSelectVehicleForNewOrder(e.target.value)}
              className="auzio-input"
            >
              <option value="">Custom / Auction Win (Enter manually below)</option>
              {vehicles
                .filter((v) => v.status === 'available' && !v.archived)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.stockCode} — {v.year} {v.make} {v.model} (${v.fobPriceUsd.toLocaleString()})
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Vehicle Description *</label>
            <input
              type="text"
              value={newCustomVehicleTitle}
              onChange={(e) => setNewCustomVehicleTitle(e.target.value)}
              placeholder="e.g. 2020 Toyota Prius Hybrid S Touring"
              className="auzio-input"
            />
            <FieldError error={newErrors.vehicle} />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Destination Port</label>
              <select value={newPortId} onChange={(e) => setNewPortId(e.target.value)} className="auzio-input">
                {GLOBAL_PORTS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}, {p.country}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Shipping Method</label>
              <select
                value={newMethod}
                onChange={(e) => setNewMethod(e.target.value as ShippingMethod)}
                className="auzio-input"
              >
                <option value="roro">Ro-Ro Vessel</option>
                <option value="container_20ft">20ft Container</option>
                <option value="container_40ft">40ft Container</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Vehicle FOB (USD) *</label>
              <input
                type="number"
                min={500}
                value={newFobUsd}
                onChange={(e) => setNewFobUsd(Number(e.target.value))}
                className="auzio-input tabular-nums"
              />
              <FieldError error={newErrors.fob} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Ocean Freight (USD)</label>
              <input
                type="number"
                min={0}
                value={newFreightUsd}
                onChange={(e) => setNewFreightUsd(Number(e.target.value))}
                className="auzio-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Inspection & Docs (USD)</label>
              <input
                type="number"
                min={0}
                value={newInspectionUsd}
                onChange={(e) => setNewInspectionUsd(Number(e.target.value))}
                className="auzio-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Invoice Currency</label>
              <select
                value={newCurrency}
                onChange={(e) => setNewCurrency(e.target.value as CurrencyCode)}
                className="auzio-input"
              >
                <option value="GBP">GBP (£)</option>
                <option value="USD">USD ($)</option>
                <option value="JPY">JPY (¥)</option>
                <option value="PKR">PKR</option>
                <option value="KES">KES</option>
              </select>
            </div>
          </div>
        </form>
      </SlideDrawer>
    </div>
  );
}
