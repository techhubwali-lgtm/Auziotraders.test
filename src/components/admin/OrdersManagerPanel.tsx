import {
  Anchor,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Hash,
  Package,
  Pencil,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Ship,
  Table2,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { isManagerPlusRole, isSuperAdminRole } from '../../data/permissions';
import { GLOBAL_PORTS, TRADE_MILESTONE_META, TRADE_MILESTONE_ORDER } from '../../data/ports';
import {
  assignOrderLogistics,
  bulkImportHistoricalOrders,
  createConnectedExportOrder,
  formatRepMoney,
  getOrderJpyPricing,
  permanentlyDeleteOrder,
  renumberAllOrdersSequentially,
  type HistoricalOrderCsvInput,
} from '../../services/enterpriseService';
import {
  ConfirmModal,
  EmptyState,
  FieldError,
  PaginationBar,
  SlideDrawer,
  StatusBadge,
} from '../ui/DesignSystem';
import { InlineClientCreator } from './ClientOnboardingModals';
import {
  MANUAL_ORDER_STAGE_OPTIONS,
  ManualOrdersGridModal,
} from './ManualOrdersGridModal';
import { EditFinancialValueModal } from './EditFinancialValueModal';
import { OrderDetailDrawer } from './OrderDetailDrawer';
import {
  downloadCsvFile,
  formatDate,
  formatUsdInCurrency,
  getVehicleFixedPriceJpy,
  parseCsvText,
} from '../../utils/formatters';
import type {
  CompanySettings,
  ContainerShipment,
  CurrencyCode,
  ExportDocument,
  ExportOrder,
  FinanceRecord,
  OrderMessage,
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
  documents?: ExportDocument[];
  containers?: ContainerShipment[];
  companySettings: CompanySettings;
  currency: CurrencyCode;
  rates: Record<string, number>;
  currentUser: UserProfile | null;
  currentRole: UserRole;
  canCreateOrder: boolean;
  canAdvanceMilestone: boolean;
  initialSelectedOrderId?: string | null;
  onConsumedInitialOrderId?: () => void;
  onToast: (msg: string) => void;
}

type StageBucketKey =
  | 'ALL'
  | 'deposit_pending'
  | 'in_yard_pre_export'
  | 'on_the_water'
  | 'arrived_at_port'
  | 'completed';

type PaymentStatusFilter = 'ALL' | 'deposit_pending' | 'partial_paid' | 'full_paid';
type ShippingTypeFilter = 'ALL' | 'container' | 'roro';

const PAGE_SIZE = 25;

const STAGE_BUCKETS: Array<{
  key: Exclude<StageBucketKey, 'ALL'>;
  label: string;
  milestones: TradeOrderMilestone[];
  iconBg: string;
  iconColor: string;
}> = [
  {
    key: 'deposit_pending',
    label: 'Deposit Pending',
    milestones: [
      'request_received',
      'options_prepared',
      'quotation_sent',
      'customer_approved',
      'bid_placed',
      'vehicle_purchased',
      'payment_pending',
    ],
    iconBg: 'bg-[#FFFBEB]',
    iconColor: 'text-[#D97706]',
  },
  {
    key: 'in_yard_pre_export',
    label: 'In Yard / Pre-Export',
    milestones: ['payment_received', 'vehicle_in_yard', 'export_docs_ready', 'shipment_booked'],
    iconBg: 'bg-[#EFF6FF]',
    iconColor: 'text-[#2563EB]',
  },
  {
    key: 'on_the_water',
    label: 'On the Water',
    milestones: ['shipped'],
    iconBg: 'bg-[#EEF2FF]',
    iconColor: 'text-[#4F46E5]',
  },
  {
    key: 'arrived_at_port',
    label: 'Arrived at Port',
    milestones: ['arrived_port'],
    iconBg: 'bg-[#ECFEFF]',
    iconColor: 'text-[#0891B2]',
  },
  {
    key: 'completed',
    label: 'Completed',
    milestones: ['completed'],
    iconBg: 'bg-[#F0FDF4]',
    iconColor: 'text-[#16A34A]',
  },
];

function mapCsvStageToMilestone(raw?: string): TradeOrderMilestone {
  const s = (raw || '').trim().toLowerCase().replace(/[\s\-/]+/g, '_');
  if (!s) return 'payment_pending';
  if (TRADE_MILESTONE_ORDER.includes(s as TradeOrderMilestone)) {
    return s as TradeOrderMilestone;
  }
  if (s.includes('complete') || s.includes('deliver') || s.includes('closed')) return 'completed';
  if (s.includes('arriv')) return 'arrived_port';
  if (s.includes('water') || s.includes('ship') || s.includes('sail') || s.includes('transit')) return 'shipped';
  if (s.includes('book') || s.includes('vessel')) return 'shipment_booked';
  if (s.includes('doc') || s.includes('cert') || s.includes('inspect')) return 'export_docs_ready';
  if (s.includes('yard') || s.includes('pre_export')) return 'vehicle_in_yard';
  if (s.includes('paid') || s.includes('payment_received')) return 'payment_received';
  if (s.includes('deposit') || s.includes('pending')) return 'payment_pending';
  if (s.includes('purchas')) return 'vehicle_purchased';
  return 'payment_pending';
}

function parseMoneyNumber(raw?: string): number {
  if (!raw) return 0;
  const cleaned = String(raw).replace(/[^0-9.\-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function OrdersManagerPanel({
  orders,
  vehicles,
  users,
  financeRecords,
  messages,
  documents = [],
  containers = [],
  companySettings,
  currency,
  rates,
  currentUser,
  currentRole,
  canCreateOrder,
  canAdvanceMilestone,
  initialSelectedOrderId,
  onConsumedInitialOrderId,
  onToast,
}: OrdersManagerPanelProps) {
  const isSuperAdmin = isSuperAdminRole(currentRole, currentUser);
  const canEditFinancials =
    isSuperAdmin ||
    canAdvanceMilestone ||
    ['sales', 'team_lead', 'sales_manager', 'manager', 'operations', 'admin', 'owner'].includes(
      currentRole
    );
  const [financialEditOrder, setFinancialEditOrder] = useState<ExportOrder | null>(null);
  const jpyRate = rates.JPY && rates.JPY > 0 ? rates.JPY : 152;

  // Filters
  const [search, setSearch] = useState('');
  const [stageBucketFilter, setStageBucketFilter] = useState<StageBucketKey>('ALL');
  const [milestoneFilter, setMilestoneFilter] = useState<string>('ALL');
  const [portFilter, setPortFilter] = useState<string>('ALL');
  const [paymentFilter, setPaymentFilter] = useState<PaymentStatusFilter>('ALL');
  const [repFilter, setRepFilter] = useState<string>('ALL');
  const [shippingFilter, setShippingFilter] = useState<ShippingTypeFilter>('ALL');
  const [page, setPage] = useState(1);

  // Optimistic removal on Super Admin delete
  const [deletedOrderIds, setDeletedOrderIds] = useState<Set<string>>(() => new Set());
  const [deleteTarget, setDeleteTarget] = useState<ExportOrder | null>(null);
  const [deletingOrder, setDeletingOrder] = useState(false);

  // One-click global sequential re-numbering (Super Admin & Management)
  const canFixOrderNumbers =
    isSuperAdminRole(currentRole, currentUser) || isManagerPlusRole(currentRole);
  const [showFixOrderNumbersModal, setShowFixOrderNumbersModal] = useState(false);
  const [fixingOrderNumbers, setFixingOrderNumbers] = useState(false);

  // Selected Order Slide-Over Drawer
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  useEffect(() => {
    if (!initialSelectedOrderId) return;
    setSelectedOrderId(initialSelectedOrderId);
    onConsumedInitialOrderId?.();
  }, [initialSelectedOrderId, onConsumedInitialOrderId]);

  // Import CSV & Manual Multi-Row Entry Modals
  const [showImportCsv, setShowImportCsv] = useState(false);
  const [showManualGrid, setShowManualGrid] = useState(false);
  const [csvParsedRows, setCsvParsedRows] = useState<HistoricalOrderCsvInput[]>([]);
  const [csvFileName, setCsvFileName] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);

  // New Order Drawer (Full Manual & Historical Entry + Inline Client Creator)
  const [showNewOrder, setShowNewOrder] = useState(false);
  const [showInlineClient, setShowInlineClient] = useState(false);
  const [inlineCreatedClients, setInlineCreatedClients] = useState<UserProfile[]>([]);
  const [newCustomerId, setNewCustomerId] = useState('');
  const [newVehicleId, setNewVehicleId] = useState('');
  const [newYear, setNewYear] = useState(String(new Date().getFullYear() - 4));
  const [newMake, setNewMake] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newChassisCode, setNewChassisCode] = useState('');
  const [newStockCode, setNewStockCode] = useState('');
  const [newDealDate, setNewDealDate] = useState(new Date().toISOString().slice(0, 10));
  const [newPortId, setNewPortId] = useState('southampton-uk');
  const [newMethod, setNewMethod] = useState<ShippingMethod>('container_40ft');
  const [newTotalJpy, setNewTotalJpy] = useState('1850000');
  const [newPaidJpy, setNewPaidJpy] = useState('0');
  const [newStage, setNewStage] = useState<TradeOrderMilestone>('payment_pending');
  const [newContainerNumber, setNewContainerNumber] = useState('');
  const [newVesselName, setNewVesselName] = useState('');
  const [newEtaDate, setNewEtaDate] = useState('');
  const [newErrors, setNewErrors] = useState<Record<string, string>>({});
  const [creatingOrder, setCreatingOrder] = useState(false);

  const customers = useMemo(() => {
    const base = users.filter((u) => (u.role === 'customer' || u.role === 'dealer') && !u.archived);
    const existingIds = new Set(base.map((u) => u.uid));
    const extras = inlineCreatedClients.filter((c) => !existingIds.has(c.uid));
    return [...extras, ...base];
  }, [users, inlineCreatedClients]);

  // Role-scoped active orders
  const scopedOrders = useMemo(() => {
    const active = orders.filter((o) => !o.archived && !deletedOrderIds.has(o.id));
    if (currentRole === 'sales' && currentUser) {
      return active.filter((o) => o.assignedRepUid === currentUser.uid);
    }
    if (currentRole === 'team_lead' && currentUser) {
      return active.filter(
        (o) => o.assignedRepUid === currentUser.uid || o.teamLeadUid === currentUser.uid
      );
    }
    return active;
  }, [orders, currentRole, currentUser, deletedOrderIds]);

  const paidByOrderId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const f of financeRecords) {
      if (f.type === 'payment' && f.reconciled && f.status !== 'reversed' && f.orderId) {
        map[f.orderId] = (map[f.orderId] || 0) + (Number(f.amountUsd) || 0);
      }
    }
    return map;
  }, [financeRecords]);

  // Fast map of documents per order for the 4-icon Document Status strip
  const docsByOrderId = useMemo(() => {
    const map: Record<string, ExportDocument[]> = {};
    for (const d of documents) {
      if (d.archived || !d.orderId) continue;
      if (!map[d.orderId]) map[d.orderId] = [];
      map[d.orderId].push(d);
    }
    return map;
  }, [documents]);

  // Dynamic ports & assigned reps for filter dropdowns
  const portOptions = useMemo(() => {
    const set = new Set<string>(['Southampton, United Kingdom', 'Liverpool, United Kingdom']);
    scopedOrders.forEach((o) => {
      if (o.destinationPortName) set.add(o.destinationPortName);
    });
    return Array.from(set).sort();
  }, [scopedOrders]);

  const repOptions = useMemo(() => {
    const set = new Set<string>();
    scopedOrders.forEach((o) => {
      if (o.assignedRepName) set.add(o.assignedRepName);
    });
    users.forEach((u) => {
      if (!u.archived && ['sales', 'team_lead', 'sales_manager', 'manager', 'admin', 'owner'].includes(u.role)) {
        if (u.displayName) set.add(u.displayName);
      }
    });
    return Array.from(set).sort();
  }, [scopedOrders, users]);

  // 5-Card Stage Summary Strip metrics (count + total JPY value)
  const stageBucketStats = useMemo(() => {
    return STAGE_BUCKETS.map((bucket) => {
      const matching = scopedOrders.filter((o) => bucket.milestones.includes(o.milestone));
      const totalUsd = matching.reduce((sum, o) => sum + (Number(o.totalCifUsd) || 0), 0);
      const totalJpy = Math.round(totalUsd * jpyRate);
      return {
        ...bucket,
        count: matching.length,
        totalJpy,
      };
    });
  }, [scopedOrders, jpyRate]);

  const getOrderPaidUsd = (ord: ExportOrder) => {
    if (ord.financialEditedAt && typeof ord.paidUsd === 'number' && Number.isFinite(ord.paidUsd)) {
      return Math.max(0, ord.paidUsd);
    }
    return Math.max(paidByOrderId[ord.id] ?? 0, Number(ord.paidUsd) || 0);
  };

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    const activeBucket =
      stageBucketFilter !== 'ALL'
        ? STAGE_BUCKETS.find((b) => b.key === stageBucketFilter)
        : null;

    return scopedOrders.filter((o) => {
      if (activeBucket && !activeBucket.milestones.includes(o.milestone)) return false;
      if (milestoneFilter !== 'ALL' && o.milestone !== milestoneFilter) return false;
      if (
        portFilter !== 'ALL' &&
        !o.destinationPortName.toLowerCase().includes(portFilter.toLowerCase())
      ) {
        return false;
      }

      const paid = getOrderPaidUsd(o);
      const total = Number(o.totalCifUsd) || 0;
      if (paymentFilter === 'deposit_pending' && paid > 0) return false;
      if (paymentFilter === 'partial_paid' && !(paid > 0 && paid < total)) return false;
      if (paymentFilter === 'full_paid' && !(total > 0 && paid >= total)) return false;

      if (repFilter !== 'ALL' && (o.assignedRepName || 'Unassigned') !== repFilter) {
        return false;
      }
      if (shippingFilter === 'roro' && o.shippingMethod !== 'roro') return false;
      if (
        shippingFilter === 'container' &&
        o.shippingMethod !== 'container_20ft' &&
        o.shippingMethod !== 'container_40ft'
      ) {
        return false;
      }

      if (!q) return true;
      return (
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerCompany.toLowerCase().includes(q) ||
        o.vehicleTitle.toLowerCase().includes(q) ||
        o.vehicleStockCode.toLowerCase().includes(q) ||
        (o.chassisCode || '').toLowerCase().includes(q) ||
        (o.containerNumber || '').toLowerCase().includes(q) ||
        (o.vesselName || '').toLowerCase().includes(q) ||
        (o.assignedRepName || '').toLowerCase().includes(q)
      );
    });
  }, [
    scopedOrders,
    search,
    stageBucketFilter,
    milestoneFilter,
    portFilter,
    paymentFilter,
    repFilter,
    shippingFilter,
    paidByOrderId,
  ]);

  const hasActiveFilters =
    search.trim() !== '' ||
    stageBucketFilter !== 'ALL' ||
    milestoneFilter !== 'ALL' ||
    portFilter !== 'ALL' ||
    paymentFilter !== 'ALL' ||
    repFilter !== 'ALL' ||
    shippingFilter !== 'ALL';

  const resetAllFilters = () => {
    setSearch('');
    setStageBucketFilter('ALL');
    setMilestoneFilter('ALL');
    setPortFilter('ALL');
    setPaymentFilter('ALL');
    setRepFilter('ALL');
    setShippingFilter('ALL');
    setPage(1);
  };

  const pagedOrders = useMemo(
    () => filteredOrders.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredOrders, page]
  );

  const selectedOrder = useMemo(
    () => scopedOrders.find((o) => o.id === selectedOrderId) || null,
    [scopedOrders, selectedOrderId]
  );

  // Export CSV handler
  const handleExportCsv = () => {
    const headers = [
      'Order ID',
      'Customer',
      'Company',
      'Vehicle',
      'Chassis/VIN',
      'Destination Port',
      'Shipping Type',
      'Container Number',
      'Vessel',
      'Total (USD)',
      'Total (JPY)',
      'Paid (USD)',
      'Balance Due (USD)',
      'Payment Status',
      'Stage',
      'Assigned Sales Rep',
      'ETA',
    ];
    const rows = filteredOrders.map((o) => {
      const paid = getOrderPaidUsd(o);
      const total = Number(o.totalCifUsd) || 0;
      const bal = Math.max(0, total - paid);
      const payStatus =
        total > 0 && paid >= total ? '100% Paid' : paid > 0 ? 'Partial Paid' : 'Deposit Pending';
      return [
        o.orderNumber,
        o.customerName,
        o.customerCompany,
        o.vehicleTitle,
        o.chassisCode || o.vehicleStockCode,
        o.destinationPortName,
        o.shippingMethod === 'roro' ? 'Ro-Ro' : o.shippingMethod === 'container_20ft' ? '20ft Container' : '40ft Container',
        o.containerNumber || '',
        o.vesselName || '',
        total,
        Math.round(total * jpyRate),
        paid,
        bal,
        payStatus,
        TRADE_MILESTONE_META[o.milestone]?.shortLabel || o.milestone,
        o.assignedRepName || 'Unassigned',
        o.etaDate || '',
      ];
    });
    downloadCsvFile(`auzio-export-orders-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
    onToast(`Exported ${rows.length} order(s) to CSV`);
  };

  // Download Historical Import CSV Template
  const handleDownloadCsvTemplate = () => {
    downloadCsvFile(
      'auzio-historical-orders-template.csv',
      [
        'Order ID',
        'Customer',
        'Vehicle/VIN',
        'Chassis/VIN',
        'Destination Port',
        'FOB/CIF Amount',
        'Paid Amount',
        'Container Number',
        'Vessel',
        'Shipping Type',
        'Stage',
      ],
      [
        [
          'AUZ-ORD-2025-001',
          'Apex Motors UK',
          '2021 Toyota Prius S Touring',
          'ZVW51-6182940',
          'Southampton, United Kingdom',
          '1850000',
          '1850000',
          'MSCU4829104',
          'NYK Delphinus',
          'Container',
          'Completed',
        ],
        [
          'AUZ-ORD-2025-002',
          'Merseyside Imports',
          '2020 Honda Vezel Hybrid Z',
          'RU3-1402931',
          'Liverpool, United Kingdom',
          '1620000',
          '800000',
          '',
          'Hoegh Tracer',
          'Ro-Ro',
          'On the Water',
        ],
      ]
    );
  };

  const handleParseImportCsv = async (file: File | null) => {
    if (!file) return;
    setCsvFileName(file.name);
    const text = await file.text();
    const rawRows = parseCsvText(text);
    const fxRate = jpyRate;

    const parsed: HistoricalOrderCsvInput[] = [];
    for (const r of rawRows) {
      const orderNum = r['order id'] || r['order_id'] || r['order #'] || r['ordernumber'] || '';
      const customerName =
        r['customer'] || r['customer_name'] || r['customer name'] || r['buyer'] || '';
      const vehicleRaw =
        r['vehicle/vin'] || r['vehicle_vin'] || r['vehicle'] || r['vehicle_title'] || '';
      const explicitChassis = r['chassis/vin'] || r['chassis'] || r['vin'] || r['chassis_code'] || '';
      const portRaw =
        r['destination port'] || r['destination_port'] || r['port'] || 'Southampton, United Kingdom';
      const totalRaw =
        r['fob/cif amount'] ||
        r['fob_cif_amount'] ||
        r['cif'] ||
        r['fob'] ||
        r['total'] ||
        r['amount'] ||
        '0';
      const paidRaw = r['paid amount'] || r['paid_amount'] || r['paid'] || '0';
      const containerNo = r['container number'] || r['container_number'] || r['container'] || '';
      const vessel = r['vessel'] || r['vessel_name'] || '';
      const shipRaw = (r['shipping type'] || r['shipping_type'] || r['shipping'] || '').toLowerCase();
      const stageRaw = r['stage'] || r['status'] || r['milestone'] || 'Completed';

      if (!customerName && !vehicleRaw) continue;

      // Support "2021 Toyota Prius / ZVW51-123456" combined Vehicle/VIN column
      let vehicleTitle = vehicleRaw || 'Imported Vehicle';
      let chassisCode = explicitChassis;
      if (!chassisCode && vehicleRaw.includes('/')) {
        const parts = vehicleRaw.split('/');
        vehicleTitle = parts[0].trim();
        chassisCode = parts.slice(1).join('/').trim();
      }

      const totalNative = parseMoneyNumber(totalRaw);
      const paidNative = parseMoneyNumber(paidRaw);
      const totalUsd = Math.round(totalNative / fxRate);
      const paidUsd = Math.round(paidNative / fxRate);

      const matchedCust = customers.find(
        (c) =>
          c.displayName.toLowerCase() === customerName.toLowerCase() ||
          (c.companyName || '').toLowerCase() === customerName.toLowerCase()
      );
      const matchedPort = GLOBAL_PORTS.find(
        (p) =>
          portRaw.toLowerCase().includes(p.name.toLowerCase()) ||
          p.id.toLowerCase() === portRaw.toLowerCase()
      );

      const shippingMethod: ShippingMethod =
        shipRaw.includes('20')
          ? 'container_20ft'
          : shipRaw.includes('container') || Boolean(containerNo.trim())
            ? 'container_40ft'
            : 'roro';

      parsed.push({
        orderNumber: orderNum.trim(),
        customerName: customerName.trim() || 'Historical Buyer',
        customerCompany: matchedCust?.companyName || customerName.trim() || 'Historical Buyer',
        customerId: matchedCust?.uid || '',
        vehicleTitle,
        chassisCode,
        destinationPortName: matchedPort ? `${matchedPort.name}, ${matchedPort.country}` : portRaw.trim(),
        destinationCountry: matchedPort?.country || 'United Kingdom',
        destinationPortId: matchedPort?.id || 'southampton-uk',
        totalUsd,
        paidUsd,
        containerNumber: containerNo.trim().toUpperCase(),
        vesselName: vessel.trim(),
        shippingMethod,
        milestone: mapCsvStageToMilestone(stageRaw),
        currency: 'JPY',
        lockedExchangeRate: fxRate,
        assignedRepUid: currentUser?.uid || '',
        assignedRepName: currentUser?.displayName || currentUser?.email || 'Operations',
      });
    }

    setCsvParsedRows(parsed);
  };

  const handleConfirmImportCsv = async () => {
    if (csvParsedRows.length === 0) return;
    setImportingCsv(true);
    try {
      const res = await bulkImportHistoricalOrders({
        rows: csvParsedRows,
        existingOrders: orders,
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Staff',
      });
      onToast(`Imported ${res.importedCount} historical export order(s) and synced Accounts`);
      setShowImportCsv(false);
      setCsvParsedRows([]);
      setCsvFileName('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to import CSV orders.');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleConfirmDeleteOrder = async () => {
    if (!deleteTarget || !isSuperAdmin) return;
    const target = deleteTarget;
    setDeletingOrder(true);
    setDeletedOrderIds((prev) => {
      const next = new Set(prev);
      next.add(target.id);
      return next;
    });
    if (selectedOrderId === target.id) setSelectedOrderId(null);

    try {
      await permanentlyDeleteOrder({
        order: target,
        containers,
        actorRole: currentRole,
        actorName: currentUser?.displayName || 'Super Admin',
      });
      setDeleteTarget(null);
      onToast(`Permanently deleted order ${target.orderNumber}`);
    } catch (err) {
      setDeletedOrderIds((prev) => {
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
      onToast(err instanceof Error ? err.message : 'Failed to delete order.');
    } finally {
      setDeletingOrder(false);
    }
  };

  const handleConfirmFixOrderNumbers = async () => {
    setFixingOrderNumbers(true);
    try {
      const res = await renumberAllOrdersSequentially({
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Management',
      });
      setShowFixOrderNumbersModal(false);
      if (res.totalOrders === 0) {
        onToast('No orders found to renumber. Global order counter synced to 0.');
      } else {
        onToast(
          `Order numbers synced: ${res.updatedCount} updated across ${res.totalOrders} orders (AUZ-ORD-0001 to ${res.lastOrderNumber}). Next new order will be AUZ-ORD-${String(res.totalOrders + 1).padStart(4, '0')}.`
        );
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to renumber orders.');
    } finally {
      setFixingOrderNumbers(false);
    }
  };

  const handleSelectVehicleForNewOrder = (vehId: string) => {
    setNewVehicleId(vehId);
    const v = vehicles.find((x) => x.id === vehId);
    if (v) {
      setNewYear(String(v.year || ''));
      setNewMake(v.make || '');
      setNewModel(`${v.model} ${v.trim || ''}`.trim());
      setNewChassisCode(v.chassisCode || '');
      setNewStockCode(v.stockCode || '');
      setNewTotalJpy(String(getVehicleFixedPriceJpy(v, jpyRate)));
    }
  };

  const resetNewOrderForm = () => {
    setNewCustomerId('');
    setNewVehicleId('');
    setNewYear(String(new Date().getFullYear() - 4));
    setNewMake('');
    setNewModel('');
    setNewChassisCode('');
    setNewStockCode('');
    setNewDealDate(new Date().toISOString().slice(0, 10));
    setNewPortId('southampton-uk');
    setNewMethod('container_40ft');
    setNewTotalJpy('1850000');
    setNewPaidJpy('0');
    setNewStage('payment_pending');
    setNewContainerNumber('');
    setNewVesselName('');
    setNewEtaDate('');
    setShowInlineClient(false);
    setNewErrors({});
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const cust = customers.find((c) => c.uid === newCustomerId);
    const totalJpyNum = Math.max(0, Math.round(Number(newTotalJpy) || 0));
    const paidJpyNum = Math.max(0, Math.round(Number(newPaidJpy) || 0));
    const composedTitle = `${newYear.trim()} ${newMake.trim()} ${newModel.trim()}`.replace(/\s+/g, ' ').trim();

    if (!cust) errs.customer = 'Select an existing client or create one inline.';
    if (!newMake.trim() && !newModel.trim() && !newVehicleId) {
      errs.vehicle = 'Enter vehicle Make & Model or choose a stock vehicle.';
    }
    if (totalJpyNum <= 0) errs.totalJpy = 'Total FOB/CIF price (JPY) must be greater than 0.';
    setNewErrors(errs);
    if (Object.keys(errs).length > 0 || !cust) return;

    const veh = vehicles.find((v) => v.id === newVehicleId);
    const port = GLOBAL_PORTS.find((p) => p.id === newPortId) || GLOBAL_PORTS[0];
    const totalUsd = Math.round(totalJpyNum / jpyRate);
    const paidUsd = Math.round(paidJpyNum / jpyRate);
    const cleanContainerNo = newContainerNumber.trim().toUpperCase();
    const matchedContainer = cleanContainerNo
      ? containers.find((c) => c.containerNumber.toUpperCase() === cleanContainerNo) || null
      : null;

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
        vehicleStockCode: newStockCode.trim().toUpperCase() || veh?.stockCode || newChassisCode.trim().toUpperCase() || 'MAN',
        chassisCode: newChassisCode.trim().toUpperCase() || veh?.chassisCode || '',
        vehicleTitle: composedTitle || `${veh?.year} ${veh?.make} ${veh?.model}`,
        listingType: veh?.listingType || 'auzio_stock',
        destinationCountry: port.country,
        destinationPortId: port.id,
        destinationPortName: `${port.name}, ${port.country}`,
        shippingMethod: newMethod,
        fobUsd: totalUsd,
        freightUsd: 0,
        inspectionUsd: 0,
        insuranceUsd: 0,
        paidUsd,
        cnfPriceNative: totalJpyNum,
        paidNativeAmount: paidJpyNum,
        currency: 'JPY',
        lockedExchangeRate: jpyRate,
        assignedRepUid: currentUser?.uid || '',
        assignedRepName: currentUser?.displayName || currentUser?.email || 'Sales Desk',
        teamLeadUid: currentUser?.teamLeadUid || '',
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Staff',
        initialMilestone: newStage,
        dealDate: newDealDate || new Date().toISOString().slice(0, 10),
        containerId: matchedContainer?.id || '',
        containerNumber: cleanContainerNo,
        vesselName: newVesselName.trim() || matchedContainer?.vesselName || '',
        etaDate: newEtaDate || matchedContainer?.etaDate || '',
      });

      // If matched an existing container, link the newly created order onto that container
      if (matchedContainer) {
        await assignOrderLogistics({
          order: {
            id: created.orderId,
            orderNumber: created.orderNumber,
            trackingCode: created.trackingCode,
            vehicleId: veh?.id || '',
            vehicleStockCode: newStockCode.trim().toUpperCase() || 'MAN',
            vehicleTitle: composedTitle,
            destinationPortName: `${port.name}, ${port.country}`,
            totalCifUsd: totalUsd,
            currency: 'JPY',
            milestone: newStage,
          } as ExportOrder,
          container: matchedContainer,
          containerNumber: cleanContainerNo,
          vesselName: newVesselName.trim() || matchedContainer.vesselName || '',
          voyageNumber: matchedContainer.voyageNumber || '',
          blNumber: matchedContainer.blNumber || '',
          etdDate: matchedContainer.etdDate || '',
          etaDate: newEtaDate || matchedContainer.etaDate || '',
          shippingMethod: newMethod,
          actorRole: currentRole,
          actorName: currentUser?.displayName || currentUser?.email || 'Staff',
        });
      }

      onToast(
        `Created ${created.orderNumber}${paidJpyNum > 0 ? ` (¥${paidJpyNum.toLocaleString()} paid synced to Accounts)` : ' and issued Proforma Invoice'}`
      );
      setShowNewOrder(false);
      resetNewOrderForm();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create order.');
    } finally {
      setCreatingOrder(false);
    }
  };

  const renderStageIcon = (key: Exclude<StageBucketKey, 'ALL'>) => {
    switch (key) {
      case 'deposit_pending':
        return <Clock className="h-4 w-4" />;
      case 'in_yard_pre_export':
        return <Package className="h-4 w-4" />;
      case 'on_the_water':
        return <Ship className="h-4 w-4" />;
      case 'arrived_at_port':
        return <Anchor className="h-4 w-4" />;
      case 'completed':
        return <CheckCircle2 className="h-4 w-4" />;
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold text-[#0F172A]">Export Orders</h1>
          <p className="text-[14px] text-[#64748B]">
            Daily export pipeline synced with Container Logistics, Accounts, Document Vault, and Customer Portal.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canFixOrderNumbers && (
            <button
              type="button"
              onClick={() => setShowFixOrderNumbersModal(true)}
              disabled={fixingOrderNumbers}
              className="auzio-btn-secondary disabled:opacity-50"
              title="Sort all orders chronologically and assign globally unique sequential numbers (AUZ-ORD-0001 onward)"
            >
              <Hash className="h-4 w-4" /> Fix Order Numbers
            </button>
          )}
          {canCreateOrder && (
            <>
              <button
                type="button"
                onClick={() => setShowManualGrid(true)}
                className="auzio-btn-secondary"
              >
                <Table2 className="h-4 w-4" /> Manual Multi-Row Entry
              </button>
              <button
                type="button"
                onClick={() => setShowImportCsv(true)}
                className="auzio-btn-secondary"
              >
                <Upload className="h-4 w-4" /> Import CSV
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredOrders.length === 0}
            className="auzio-btn-secondary disabled:opacity-45"
          >
            <Download className="h-4 w-4" /> Export CSV
          </button>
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
      </div>

      {/* Clickable 5-Card Stage Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {stageBucketStats.map((card) => {
          const isActive = stageBucketFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                setStageBucketFilter((prev) => (prev === card.key ? 'ALL' : card.key));
                setMilestoneFilter('ALL');
                setPage(1);
              }}
              className={`text-left rounded-xl border p-4 shadow-sm transition-all cursor-pointer ${
                isActive
                  ? 'border-[#DC2626] bg-white ring-2 ring-[#DC2626]/15'
                  : 'border-[#E2E8F0] bg-white hover:border-[#CBD5E1] hover:shadow'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-[#64748B] truncate">
                  {card.label}
                </span>
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${card.iconBg} ${card.iconColor}`}
                >
                  {renderStageIcon(card.key)}
                </div>
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="text-[24px] font-bold text-[#0F172A] tabular-nums">
                  {card.count}
                </span>
                <span className="text-[12px] font-semibold text-[#475569] tabular-nums truncate">
                  ¥{card.totalJpy.toLocaleString()}
                </span>
              </div>
              <div className="mt-1 text-[11px] font-medium text-[#64748B]">
                {isActive ? 'Showing filtered stage · Click to clear' : 'Click to filter orders'}
              </div>
            </button>
          );
        })}
      </div>

      {/* Expanded Filter Bar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[230px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search order #, customer, vehicle, VIN/chassis, container, vessel..."
              className="auzio-input pl-9"
            />
          </div>

          <select
            value={milestoneFilter}
            onChange={(e) => {
              setMilestoneFilter(e.target.value);
              setStageBucketFilter('ALL');
              setPage(1);
            }}
            aria-label="Filter by Stage"
            className="auzio-input w-full sm:w-auto sm:min-w-[165px]"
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
            aria-label="Filter by Destination Port"
            className="auzio-input w-full sm:w-auto sm:min-w-[165px]"
          >
            <option value="ALL">All Ports</option>
            {portOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={paymentFilter}
            onChange={(e) => {
              setPaymentFilter(e.target.value as PaymentStatusFilter);
              setPage(1);
            }}
            aria-label="Filter by Payment Status"
            className="auzio-input w-full sm:w-auto sm:min-w-[155px]"
          >
            <option value="ALL">All Payments</option>
            <option value="deposit_pending">Deposit Pending</option>
            <option value="partial_paid">Partial Paid</option>
            <option value="full_paid">100% Paid</option>
          </select>

          <select
            value={repFilter}
            onChange={(e) => {
              setRepFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by Assigned Sales Rep"
            className="auzio-input w-full sm:w-auto sm:min-w-[155px]"
          >
            <option value="ALL">All Sales Reps</option>
            {repOptions.map((rep) => (
              <option key={rep} value={rep}>
                {rep}
              </option>
            ))}
          </select>

          <select
            value={shippingFilter}
            onChange={(e) => {
              setShippingFilter(e.target.value as ShippingTypeFilter);
              setPage(1);
            }}
            aria-label="Filter by Shipping Type"
            className="auzio-input w-full sm:w-auto sm:min-w-[140px]"
          >
            <option value="ALL">All Shipping</option>
            <option value="container">Container</option>
            <option value="roro">Ro-Ro</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-[13px] font-medium text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
          )}
        </div>
      </div>

      {/* Rich Orders Table */}
      {filteredOrders.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-6 w-6" />}
          title={hasActiveFilters ? 'No orders match your filters' : 'No export orders yet'}
          description={
            hasActiveFilters
              ? 'Try clearing a stage card or adjusting your payment, port, or shipping filters.'
              : 'Create a new order, convert an approved quotation, or bulk-import historical export orders via CSV.'
          }
          actionLabel={hasActiveFilters ? 'Reset Filters' : canCreateOrder ? 'Create First Order' : undefined}
          onAction={hasActiveFilters ? resetAllFilters : canCreateOrder ? () => setShowNewOrder(true) : undefined}
        />
      ) : (
        <div className="rounded-xl border border-[#E2E8F0] bg-white shadow-sm overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2 text-[12px] text-[#64748B]">
            <span>
              Showing <strong className="text-[#0F172A]">{filteredOrders.length}</strong> of{' '}
              <strong className="text-[#0F172A]">{scopedOrders.length}</strong> orders
            </span>
            <span>Click any row to manage stage, container/vessel, payments & documents</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-[#F8FAFC] border-b border-[#E2E8F0]">
                <tr className="text-[12px] font-semibold text-[#64748B]">
                  <th className="px-4 py-3">Order #</th>
                  <th className="px-4 py-3">Customer & Port</th>
                  <th className="px-4 py-3">Vehicle & Chassis/VIN</th>
                  <th className="px-4 py-3">Container / Vessel</th>
                  <th className="px-4 py-3 text-right">Financial Summary</th>
                  <th className="px-4 py-3 text-center">Documents</th>
                  <th className="px-4 py-3">Stage</th>
                  {(canEditFinancials || isSuperAdmin) && (
                    <th className="px-3 py-3 text-right">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-[13px]">
                {pagedOrders.map((ord) => {
                  const paidUsd = getOrderPaidUsd(ord);
                  const totalUsd = Number(ord.totalCifUsd) || 0;
                  const balanceUsd = Math.max(0, totalUsd - paidUsd);
                  const orderDocs = docsByOrderId[ord.id] || [];

                  const hasAuction = orderDocs.some((d) => d.docType === 'auction_sheet');
                  const hasInvoice = orderDocs.some(
                    (d) => d.docType === 'proforma_invoice' || d.docType === 'commercial_invoice'
                  );
                  const hasExportCert = orderDocs.some((d) => d.docType === 'export_certificate');
                  const hasBl = orderDocs.some((d) => d.docType === 'bill_of_lading');

                  const stageTone =
                    ord.milestone === 'completed'
                      ? 'green'
                      : ord.milestone === 'shipped' || ord.milestone === 'arrived_port'
                        ? 'blue'
                        : ord.milestone === 'payment_pending'
                          ? 'amber'
                          : 'neutral';

                  const isContainer =
                    ord.shippingMethod === 'container_20ft' ||
                    ord.shippingMethod === 'container_40ft' ||
                    Boolean(ord.containerNumber);

                  return (
                    <tr
                      key={ord.id}
                      onClick={() => setSelectedOrderId(ord.id)}
                      className="cursor-pointer hover:bg-[#F8FAFC] transition-colors"
                    >
                      {/* Order # */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">{ord.orderNumber}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          ETA: {ord.etaDate ? formatDate(ord.etaDate) : 'TBD'}
                        </div>
                      </td>

                      {/* Customer & Destination Port */}
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-[#0F172A] truncate max-w-[190px]">
                          {ord.customerCompany || ord.customerName}
                        </div>
                        <div className="text-[12px] text-[#64748B] truncate max-w-[190px]">
                          {ord.destinationPortName}
                        </div>
                        <div className="text-[11px] text-[#94A3B8] truncate max-w-[190px]">
                          Rep: {ord.assignedRepName || 'Unassigned'}
                        </div>
                      </td>

                      {/* Vehicle & Chassis/VIN */}
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-[#0F172A] truncate max-w-[210px]">
                          {ord.vehicleTitle}
                        </div>
                        <div className="text-[11px] font-mono text-[#64748B] tabular-nums">
                          {ord.chassisCode || ord.vehicleStockCode}
                        </div>
                      </td>

                      {/* Container / Vessel Badge */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-semibold text-[#0F172A]">
                          {isContainer ? (
                            <Package className="h-3 w-3 text-[#2563EB]" />
                          ) : (
                            <Ship className="h-3 w-3 text-[#4F46E5]" />
                          )}
                          <span>
                            {ord.containerNumber || (isContainer ? 'Container TBD' : 'Ro-Ro')}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#64748B] mt-0.5 truncate max-w-[150px]">
                          {ord.vesselName || 'Vessel TBD'}
                        </div>
                      </td>

                      {/* Financial Summary (Click-to-Edit Total vs Paid vs Balance Due in JPY ¥) */}
                      {(() => {
                        const jpyPricing = getOrderJpyPricing(ord, rates);
                        const paidJpy = Math.max(jpyPricing.paid, Math.round(paidUsd * jpyRate));
                        const totalJpyVal = jpyPricing.cnf;
                        const balJpy = Math.max(0, totalJpyVal - paidJpy);
                        return (
                          <td
                            className="px-4 py-3.5 text-right whitespace-nowrap tabular-nums"
                            onClick={(e) => {
                              if (!canEditFinancials) return;
                              e.stopPropagation();
                              setFinancialEditOrder(ord);
                            }}
                          >
                            <div
                              title={canEditFinancials ? 'Click to edit financial values (JPY ¥)' : undefined}
                              className={
                                canEditFinancials
                                  ? 'group inline-block rounded-lg px-2 py-1 -mx-2 -my-1 hover:bg-[#F1F5F9] transition-colors cursor-pointer'
                                  : ''
                              }
                            >
                              <div className="font-bold text-[#0F172A] inline-flex items-center justify-end gap-1">
                                <span>{formatRepMoney(totalJpyVal, 'JPY')}</span>
                                {canEditFinancials && (
                                  <Pencil className="h-3 w-3 text-[#94A3B8] group-hover:text-[#0B1426] transition-colors" />
                                )}
                              </div>
                              <div className="text-[11px] text-[#16A34A]">
                                Paid: {formatRepMoney(paidJpy, 'JPY')}
                              </div>
                              <div
                                className={`text-[11px] font-semibold ${
                                  balJpy > 0 ? 'text-[#C8102E]' : 'text-[#16A34A]'
                                }`}
                              >
                                Bal: {formatRepMoney(balJpy, 'JPY')}
                              </div>
                            </div>
                          </td>
                        );
                      })()}

                      {/* 4-Icon Document Status Strip */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <span
                            title={`Auction Sheet: ${hasAuction ? 'Uploaded' : 'Missing'}`}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border ${
                              hasAuction
                                ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#16A34A]'
                                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8]'
                            }`}
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" />
                          </span>
                          <span
                            title={`Invoice: ${hasInvoice ? 'Uploaded' : 'Missing'}`}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border ${
                              hasInvoice
                                ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#16A34A]'
                                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8]'
                            }`}
                          >
                            <Receipt className="h-3.5 w-3.5" />
                          </span>
                          <span
                            title={`Export Certificate: ${hasExportCert ? 'Uploaded' : 'Missing'}`}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border ${
                              hasExportCert
                                ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#16A34A]'
                                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8]'
                            }`}
                          >
                            <FileCheck2 className="h-3.5 w-3.5" />
                          </span>
                          <span
                            title={`Bill of Lading: ${hasBl ? 'Uploaded' : 'Missing'}`}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border ${
                              hasBl
                                ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#16A34A]'
                                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8]'
                            }`}
                          >
                            <FileText className="h-3.5 w-3.5" />
                          </span>
                        </div>
                      </td>

                      {/* Stage Badge */}
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <StatusBadge tone={stageTone}>
                          {TRADE_MILESTONE_META[ord.milestone]?.shortLabel || ord.milestone}
                        </StatusBadge>
                      </td>

                      {/* Edit Order (All Staff) & Delete Order (Super Admin Only) */}
                      {(canEditFinancials || isSuperAdmin) && (
                        <td
                          className="px-3 py-3.5 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedOrderId(ord.id)}
                              title={`Edit order ${ord.orderNumber}`}
                              aria-label={`Edit order ${ord.orderNumber}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            {isSuperAdmin && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(ord)}
                                title={`Delete order ${ord.orderNumber} (Super Admin only)`}
                                aria-label={`Delete order ${ord.orderNumber}`}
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
          <PaginationBar
            page={page}
            pageSize={PAGE_SIZE}
            totalItems={filteredOrders.length}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* Slide-Over Order Detail Drawer */}
      <OrderDetailDrawer
        order={selectedOrder}
        paidUsd={selectedOrder ? getOrderPaidUsd(selectedOrder) : 0}
        containers={containers}
        financeRecords={financeRecords}
        documents={documents}
        messages={messages}
        currency={currency}
        rates={rates}
        currentUser={currentUser}
        currentRole={currentRole}
        canEdit={canAdvanceMilestone || canEditFinancials}
        isSuperAdmin={isSuperAdmin}
        onClose={() => setSelectedOrderId(null)}
        onRequestDelete={(ord) => setDeleteTarget(ord)}
        onToast={onToast}
      />

      {/* Click-to-Edit Financial Value Modal */}
      <EditFinancialValueModal
        open={Boolean(financialEditOrder)}
        onClose={() => setFinancialEditOrder(null)}
        mode="order"
        initialOrder={financialEditOrder}
        fxRates={rates}
        actorRole={currentRole}
        actorUid={currentUser?.uid || ''}
        actorName={currentUser?.displayName || currentUser?.email || 'Staff'}
        onSaved={(msg) => onToast(msg)}
      />

      {/* Import Historical Orders CSV Slide Drawer */}
      <SlideDrawer
        open={showImportCsv}
        onClose={() => {
          if (!importingCsv) setShowImportCsv(false);
        }}
        widthClass="max-w-3xl"
        title="Import Historical Export Orders (CSV)"
        subtitle="Bulk upload past orders with Order ID, Customer, Vehicle/VIN, Destination Port, FOB/CIF Amount, Paid Amount, Container Number, and Stage."
        footer={
          <>
            <button
              type="button"
              disabled={importingCsv}
              onClick={() => setShowImportCsv(false)}
              className="auzio-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importingCsv || csvParsedRows.length === 0}
              onClick={() => void handleConfirmImportCsv()}
              className="auzio-btn-primary"
            >
              <Upload className="h-4 w-4" />
              {importingCsv
                ? 'Importing...'
                : `Import ${csvParsedRows.length} Order${csvParsedRows.length === 1 ? '' : 's'}`}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
            <div className="text-[13px] text-[#334155]">
              <div className="font-semibold text-[#0F172A]">Need a ready-to-use format?</div>
              <p className="text-[12px] text-[#64748B] mt-0.5">
                Download our sample CSV template with all supported columns pre-filled.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadCsvTemplate}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[12px] font-semibold text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4 text-[#16A34A]" /> Download Template
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Currency of Amounts in CSV
              </label>
              <div className="auzio-input bg-[#F8FAFC] flex items-center justify-between font-semibold text-[#0B1426]">
                <span>JPY (¥) — Japanese Yen</span>
                <span className="rounded bg-[#0B1426] px-2 py-0.5 text-[10px] font-bold text-white uppercase">
                  Locked
                </span>
              </div>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Select CSV File *
              </label>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleParseImportCsv(e.target.files?.[0] || null)}
                className="block w-full rounded-lg border border-[#E2E8F0] bg-white p-2 text-[13px] text-[#0F172A]"
              />
            </div>
          </div>

          {csvFileName && (
            <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-[12px]">
                <span className="font-semibold text-[#0F172A]">
                  Preview: {csvFileName} ({csvParsedRows.length} valid row{csvParsedRows.length === 1 ? '' : 's'})
                </span>
                <span className="text-[#64748B]">All CSV figures imported in JPY (¥)</span>
              </div>
              {csvParsedRows.length === 0 ? (
                <div className="p-5 text-center text-[13px] text-[#DC2626]">
                  No valid order rows found. Ensure your CSV has Customer and Vehicle/VIN columns.
                </div>
              ) : (
                <div className="max-h-64 overflow-auto">
                  <table className="w-full text-left border-collapse text-[12px]">
                    <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#64748B]">
                      <tr>
                        <th className="px-3 py-2">Order ID</th>
                        <th className="px-3 py-2">Customer</th>
                        <th className="px-3 py-2">Vehicle / VIN</th>
                        <th className="px-3 py-2 text-right">Total (JPY ¥)</th>
                        <th className="px-3 py-2 text-right">Paid (JPY ¥)</th>
                        <th className="px-3 py-2">Stage</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {csvParsedRows.slice(0, 25).map((r, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2 font-mono font-semibold text-[#0F172A]">
                            {r.orderNumber || 'Auto'}
                          </td>
                          <td className="px-3 py-2 text-[#0F172A]">{r.customerName}</td>
                          <td className="px-3 py-2">
                            <div className="text-[#0F172A]">{r.vehicleTitle}</div>
                            {r.chassisCode && (
                              <div className="font-mono text-[11px] text-[#64748B]">{r.chassisCode}</div>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums font-semibold">
                            ¥{Math.round(r.totalUsd * (r.lockedExchangeRate || jpyRate)).toLocaleString()}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-[#16A34A]">
                            ¥{Math.round(r.paidUsd * (r.lockedExchangeRate || jpyRate)).toLocaleString()}
                          </td>
                          <td className="px-3 py-2">
                            {TRADE_MILESTONE_META[r.milestone]?.shortLabel || r.milestone}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </SlideDrawer>

      {/* Manual Multi-Row Order Entry Grid Modal */}
      <ManualOrdersGridModal
        open={showManualGrid}
        onClose={() => setShowManualGrid(false)}
        customers={customers}
        containers={containers}
        existingOrders={orders}
        jpyRate={jpyRate}
        currentUser={currentUser}
        currentRole={currentRole}
        onToast={onToast}
      />

      {/* Upgraded + New Order & Historical Shipment Drawer */}
      <SlideDrawer
        open={showNewOrder}
        onClose={() => {
          if (!creatingOrder) setShowNewOrder(false);
        }}
        widthClass="max-w-3xl"
        title="New Export Order / Historical Shipment"
        subtitle="Enter a new deal or existing historical shipment. Supports inline client creation, JPY paid balances, and container linking."
        footer={
          <>
            <button
              type="button"
              disabled={creatingOrder}
              onClick={() => setShowNewOrder(false)}
              className="auzio-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="new-order-form"
              disabled={creatingOrder}
              className="auzio-btn-primary"
            >
              {creatingOrder ? 'Saving Order...' : 'Save Order & Sync Accounts'}
            </button>
          </>
        }
      >
        <form id="new-order-form" onSubmit={handleCreateOrder} className="space-y-4">
          {/* Client Selection + Create New Client Inline */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[12px] font-semibold text-[#334155]">
                Client / Dealer *
              </label>
              <button
                type="button"
                onClick={() => setShowInlineClient((v) => !v)}
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#DC2626] hover:underline cursor-pointer"
              >
                <UserPlus className="h-3.5 w-3.5" />
                {showInlineClient ? 'Hide Inline Client Form' : '+ Create New Client Inline'}
              </button>
            </div>
            <select
              value={newCustomerId}
              onChange={(e) => {
                const uid = e.target.value;
                setNewCustomerId(uid);
                const c = customers.find((x) => x.uid === uid);
                if (c?.defaultPortId) setNewPortId(c.defaultPortId);
              }}
              className="auzio-input"
            >
              <option value="">Select existing client or dealer...</option>
              {customers.map((c) => (
                <option key={c.uid} value={c.uid}>
                  {c.companyName || c.displayName} ({c.displayName} · {c.role === 'dealer' ? 'Dealer' : 'Buyer'})
                </option>
              ))}
            </select>
            <FieldError error={newErrors.customer} />

            {showInlineClient && (
              <InlineClientCreator
                currentUser={currentUser}
                currentRole={currentRole}
                jpyRate={jpyRate}
                defaultPortId={newPortId}
                onToast={onToast}
                onCancel={() => setShowInlineClient(false)}
                onCreated={(client) => {
                  setInlineCreatedClients((prev) => [client, ...prev]);
                  setNewCustomerId(client.uid);
                  if (client.defaultPortId) setNewPortId(client.defaultPortId);
                  setShowInlineClient(false);
                }}
              />
            )}
          </div>

          {/* Optional Stock Prefill */}
          <div>
            <label className="block text-[12px] font-medium text-[#64748B] mb-1">
              Prefill from Yard Stock (Optional)
            </label>
            <select
              value={newVehicleId}
              onChange={(e) => handleSelectVehicleForNewOrder(e.target.value)}
              className="auzio-input"
            >
              <option value="">Manual / Historical / Auction Unit (Enter below)</option>
              {vehicles
                .filter((v) => v.status === 'available' && !v.archived)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.stockCode} — {v.year} {v.make} {v.model} ({v.chassisCode})
                  </option>
                ))}
            </select>
          </div>

          {/* Vehicle Make / Model / Year */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">Year *</label>
              <input
                type="number"
                min={1980}
                max={2030}
                value={newYear}
                onChange={(e) => setNewYear(e.target.value)}
                placeholder="2021"
                className="auzio-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">Make *</label>
              <input
                type="text"
                value={newMake}
                onChange={(e) => setNewMake(e.target.value)}
                placeholder="e.g. Toyota"
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">Model / Trim *</label>
              <input
                type="text"
                value={newModel}
                onChange={(e) => setNewModel(e.target.value)}
                placeholder="e.g. Prius S Touring"
                className="auzio-input"
              />
            </div>
          </div>
          <FieldError error={newErrors.vehicle} />

          {/* Chassis / Stock Code / Deal Date */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">Chassis / VIN</label>
              <input
                type="text"
                value={newChassisCode}
                onChange={(e) => setNewChassisCode(e.target.value.toUpperCase())}
                placeholder="ZVW51-6182940"
                className="auzio-input font-mono"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">Stock Code</label>
              <input
                type="text"
                value={newStockCode}
                onChange={(e) => setNewStockCode(e.target.value.toUpperCase())}
                placeholder="AUZ-JP-0042"
                className="auzio-input font-mono"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Deal Date (Past Supported)
              </label>
              <input
                type="date"
                value={newDealDate}
                onChange={(e) => setNewDealDate(e.target.value)}
                className="auzio-input"
              />
            </div>
          </div>

          {/* Pricing in JPY (¥ Locked) + Balance Preview */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-[#0B1426]">Order Pricing</span>
              <span className="inline-flex items-center gap-1 rounded-md bg-[#0B1426] px-2 py-0.5 text-[11px] font-semibold text-white">
                ¥ JPY Only
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Total FOB/CIF Price (JPY ¥) *
                </label>
                <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden focus-within:border-[#0B1426]">
                  <span className="inline-flex items-center px-2.5 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[12px] font-bold text-[#0B1426] shrink-0">
                    ¥ JPY
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    inputMode="numeric"
                    value={newTotalJpy}
                    onChange={(e) => setNewTotalJpy(e.target.value)}
                    placeholder="1850000"
                    className="w-full h-10 px-3 text-[13.5px] bg-white tabular-nums font-semibold text-[#0F172A] focus:outline-none"
                  />
                </div>
                {Number(newTotalJpy) > 0 && (
                  <p className="mt-1 text-[11px] font-medium text-[#64748B] tabular-nums">
                    Formatted: ¥{Math.round(Number(newTotalJpy)).toLocaleString()}
                  </p>
                )}
                <FieldError error={newErrors.totalJpy} />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Amount Already Paid (JPY ¥)
                </label>
                <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden focus-within:border-[#0B1426]">
                  <span className="inline-flex items-center px-2.5 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[12px] font-bold text-[#0B1426] shrink-0">
                    ¥ JPY
                  </span>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    inputMode="numeric"
                    value={newPaidJpy}
                    onChange={(e) => setNewPaidJpy(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-3 text-[13.5px] bg-white tabular-nums text-[#16A34A] font-semibold focus:outline-none"
                  />
                </div>
                {Number(newPaidJpy) > 0 && (
                  <p className="mt-1 text-[11px] font-medium text-[#16A34A] tabular-nums">
                    Formatted: ¥{Math.round(Number(newPaidJpy)).toLocaleString()}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] tabular-nums text-[#475569]">
              <span>
                Balance Due:{' '}
                <strong className="text-[#C8102E]">
                  ¥{Math.max(0, Math.round((Number(newTotalJpy) || 0) - (Number(newPaidJpy) || 0))).toLocaleString()}
                </strong>
              </span>
              <span className="text-[11px] text-[#64748B]">All order amounts saved in JPY (¥)</span>
            </div>
          </div>

          {/* Shipment Stage, Port, Shipping Type, Container, Vessel, ETA */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Current Shipment Stage
              </label>
              <select
                value={newStage}
                onChange={(e) => setNewStage(e.target.value as TradeOrderMilestone)}
                className="auzio-input"
              >
                {MANUAL_ORDER_STAGE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Destination Port
              </label>
              <select
                value={newPortId}
                onChange={(e) => setNewPortId(e.target.value)}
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
                Shipping Type
              </label>
              <select
                value={newMethod}
                onChange={(e) => setNewMethod(e.target.value as ShippingMethod)}
                className="auzio-input"
              >
                <option value="container_40ft">40ft Container</option>
                <option value="container_20ft">20ft Container</option>
                <option value="roro">Ro-Ro Vessel</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Container Number
              </label>
              <input
                type="text"
                list="new-order-containers-list"
                value={newContainerNumber}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  setNewContainerNumber(val);
                  const matched = containers.find((c) => c.containerNumber.toUpperCase() === val);
                  if (matched) {
                    if (matched.vesselName) setNewVesselName(matched.vesselName);
                    if (matched.etaDate) setNewEtaDate(matched.etaDate);
                  }
                }}
                placeholder="e.g. MSKU9048210"
                className="auzio-input font-mono"
              />
              <datalist id="new-order-containers-list">
                {containers.map((c) => (
                  <option key={c.id} value={c.containerNumber}>
                    {c.containerNumber} — {c.vesselName || c.dischargePort}
                  </option>
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Vessel Name
              </label>
              <input
                type="text"
                value={newVesselName}
                onChange={(e) => setNewVesselName(e.target.value)}
                placeholder="e.g. NYK Delphinus"
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">ETA</label>
              <input
                type="date"
                value={newEtaDate}
                onChange={(e) => setNewEtaDate(e.target.value)}
                className="auzio-input"
              />
            </div>
          </div>
        </form>
      </SlideDrawer>

      {/* Super Admin Delete Order Confirmation Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        danger
        busy={deletingOrder}
        title={`Permanently delete order ${deleteTarget?.orderNumber || ''}?`}
        description="This permanently deletes the export order and its public tracking record from Cloud Firestore. Historical accounting entries in Accounts remain preserved for audit integrity."
        confirmLabel="Delete Order Permanently"
        onCancel={() => {
          if (!deletingOrder) setDeleteTarget(null);
        }}
        onConfirm={() => void handleConfirmDeleteOrder()}
      >
        {deleteTarget && (
          <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[13px] space-y-1">
            <div className="font-semibold text-[#0F172A]">
              {deleteTarget.orderNumber} · {deleteTarget.vehicleTitle}
            </div>
            <div className="text-[12px] text-[#64748B]">
              {deleteTarget.customerCompany || deleteTarget.customerName} · {deleteTarget.destinationPortName}
            </div>
          </div>
        )}
      </ConfirmModal>

      {/* One-Click Fix Order Numbers Confirmation Modal (Super Admin & Management) */}
      <ConfirmModal
        open={showFixOrderNumbersModal}
        busy={fixingOrderNumbers}
        title="Renumber all existing orders sequentially?"
        description="This fetches every order in Firestore, sorts them chronologically from oldest to newest, updates only the Order # field sequentially (AUZ-ORD-0001, AUZ-ORD-0002, ...), and syncs the global counter so all future orders continue uniquely without duplicates."
        confirmLabel={fixingOrderNumbers ? 'Fixing Order Numbers...' : 'Fix Order Numbers'}
        onCancel={() => {
          if (!fixingOrderNumbers) setShowFixOrderNumbersModal(false);
        }}
        onConfirm={() => void handleConfirmFixOrderNumbers()}
      >
        <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[12.5px] text-[#475569] space-y-1">
          <p className="font-semibold text-[#0F172A]">
            Safe non-destructive update ({orders.length} loaded orders):
          </p>
          <p>
            Customer links, vehicle &amp; chassis details, JPY prices, payments, documents, and shipping stages remain 100% untouched.
          </p>
        </div>
      </ConfirmModal>
    </div>
  );
}
