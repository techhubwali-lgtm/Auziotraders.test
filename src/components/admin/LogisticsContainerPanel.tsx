import {
  AlertTriangle,
  Archive,
  Car,
  Container,
  Copy,
  Pencil,
  Plus,
  Radar,
  Search,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { isSuperAdminRole } from '../../data/permissions';
import { GLOBAL_PORTS } from '../../data/ports';
import {
  archiveContainerShipment,
  createConnectedExportOrder,
  permanentlyDeleteContainerShipment,
  saveContainerShipment,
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
import { formatDate, formatUsdInCurrency, parseCsvText } from '../../utils/formatters';
import type {
  CompanySettings,
  ContainerShipment,
  ContainerStage,
  CurrencyCode,
  ExportOrder,
  FinanceRecord,
  ShippingMethod,
  TradeOrderMilestone,
  UserProfile,
  UserRole,
} from '../../types/portal';

interface LogisticsContainerPanelProps {
  containers: ContainerShipment[];
  orders: ExportOrder[];
  users?: UserProfile[];
  financeRecords?: FinanceRecord[];
  companySettings?: CompanySettings;
  currency: CurrencyCode;
  rates: Record<string, number>;
  currentUser: UserProfile | null;
  currentRole: UserRole;
  canEdit: boolean;
  onToast: (msg: string) => void;
}

const STAGE_META: Record<
  ContainerStage,
  { label: string; tone: 'neutral' | 'blue' | 'amber' | 'green'; milestone: TradeOrderMilestone }
> = {
  in_yard: { label: 'In Japan Yard', tone: 'neutral', milestone: 'vehicle_in_yard' },
  vessel_booked: { label: 'Loaded in Container', tone: 'amber', milestone: 'shipment_booked' },
  on_water: { label: 'On the Water', tone: 'blue', milestone: 'shipped' },
  arrived_port: { label: 'Arrived at Port', tone: 'green', milestone: 'arrived_port' },
  delivered: { label: 'Delivered', tone: 'green', milestone: 'completed' },
};

const SHIPMENT_TYPE_LABELS: Record<ShippingMethod, string> = {
  container_40ft: '40ft Container',
  container_20ft: '20ft Container',
  roro: 'Ro-Ro',
};

const JAPAN_LOADING_PORTS = ['Yokohama', 'Nagoya', 'Kobe', 'Osaka', 'Hakata', 'Kawasaki'];

const PAGE_SIZE = 25;

export function LogisticsContainerPanel({
  containers,
  orders,
  users = [],
  financeRecords = [],
  companySettings,
  currency,
  rates,
  currentUser,
  currentRole,
  canEdit,
  onToast,
}: LogisticsContainerPanelProps) {
  const [stageFilter, setStageFilter] = useState<'ALL' | ContainerStage>('ALL');
  const [portFilter, setPortFilter] = useState<'ALL' | 'Southampton' | 'Liverpool' | 'OTHER'>('ALL');
  const [arrivingSoonOnly, setArrivingSoonOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const isSuperAdmin = isSuperAdminRole(currentRole, currentUser);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<ContainerShipment | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ContainerShipment | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [updatingStageId, setUpdatingStageId] = useState<string | null>(null);
  const [trackingResult, setTrackingResult] = useState<string>('');
  const [checkingTrack, setCheckingTrack] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Container Form state
  const [containerNumber, setContainerNumber] = useState('');
  const [shipmentType, setShipmentType] = useState<ShippingMethod>('container_40ft');
  const [sealNumber, setSealNumber] = useState('');
  const [shippingLine, setShippingLine] = useState('');
  const [vesselName, setVesselName] = useState('');
  const [imoNumber, setImoNumber] = useState('');
  const [mmsiNumber, setMmsiNumber] = useState('');
  const [voyageNumber, setVoyageNumber] = useState('');
  const [loadingPort, setLoadingPort] = useState('Yokohama');
  const [dischargePort, setDischargePort] = useState('Southampton');
  const [blNumber, setBlNumber] = useState('');
  const [etdDate, setEtdDate] = useState('');
  const [etaDate, setEtaDate] = useState('');
  const [shippingCostJpy, setShippingCostJpy] = useState(690000);
  const [clearingAgentName, setClearingAgentName] = useState('');
  const [clearingAgentPhone, setClearingAgentPhone] = useState('');
  const [customsStatus, setCustomsStatus] = useState<ContainerShipment['customsStatus']>('pending');
  const [stage, setStage] = useState<ContainerStage>('in_yard');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [courierName, setCourierName] = useState('DHL Express');
  const [courierTrackingNumber, setCourierTrackingNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [autoSplitExpense, setAutoSplitExpense] = useState(false);

  // Order linking search + inline vehicle creation state
  const [orderSearch, setOrderSearch] = useState('');
  const [inlineAddedOrders, setInlineAddedOrders] = useState<ExportOrder[]>([]);
  const [inlineCreatedClients, setInlineCreatedClients] = useState<UserProfile[]>([]);
  const [showAddVehicleInline, setShowAddVehicleInline] = useState(false);
  const [showInlineClientForm, setShowInlineClientForm] = useState(false);
  const [inlineClientUid, setInlineClientUid] = useState('');
  const [inlineYear, setInlineYear] = useState(String(new Date().getFullYear() - 3));
  const [inlineMake, setInlineMake] = useState('');
  const [inlineModel, setInlineModel] = useState('');
  const [inlineChassis, setInlineChassis] = useState('');
  const [inlineTotalJpy, setInlineTotalJpy] = useState('');
  const [inlinePaidJpy, setInlinePaidJpy] = useState('');
  const [addingInlineVehicle, setAddingInlineVehicle] = useState(false);
  const [inlineVehicleErr, setInlineVehicleErr] = useState('');

  const jpyRate = rates.JPY && rates.JPY > 0 ? rates.JPY : 152;

  const destinationPortOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ name: string; label: string; id: string; country: string }> = [];
    for (const p of GLOBAL_PORTS) {
      if (seen.has(p.name)) continue;
      seen.add(p.name);
      list.push({
        name: p.name,
        label: `${p.name} (${p.country})`,
        id: p.id,
        country: p.country,
      });
    }
    if (dischargePort && !seen.has(dischargePort)) {
      list.unshift({
        name: dischargePort,
        label: dischargePort,
        id: dischargePort.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        country: 'United Kingdom',
      });
    }
    return list;
  }, [dischargePort]);

  const clientOptions = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const c of inlineCreatedClients) map.set(c.uid, c);
    for (const u of users) {
      if (!u.archived && (u.role === 'customer' || u.role === 'dealer')) {
        map.set(u.uid, u);
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      (a.companyName || a.displayName).localeCompare(b.companyName || b.displayName)
    );
  }, [users, inlineCreatedClients]);

  const combinedOrders = useMemo(() => {
    const map = new Map<string, ExportOrder>();
    for (const o of orders) {
      if (!o.archived) map.set(o.id, o);
    }
    for (const o of inlineAddedOrders) {
      if (!map.has(o.id)) map.set(o.id, o);
    }
    return Array.from(map.values());
  }, [orders, inlineAddedOrders]);

  const filteredLinkableOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return combinedOrders.filter((ord) => {
      if (!q) return true;
      return (
        ord.orderNumber.toLowerCase().includes(q) ||
        ord.vehicleTitle.toLowerCase().includes(q) ||
        (ord.chassisCode || '').toLowerCase().includes(q) ||
        (ord.customerCompany || '').toLowerCase().includes(q) ||
        (ord.customerName || '').toLowerCase().includes(q) ||
        (ord.destinationPortName || '').toLowerCase().includes(q)
      );
    });
  }, [combinedOrders, orderSearch]);

  const activeContainers = useMemo(() => containers.filter((c) => !c.archived), [containers]);

  const stageCounts = useMemo(() => {
    const counts: Record<ContainerStage, number> = {
      in_yard: 0,
      vessel_booked: 0,
      on_water: 0,
      arrived_port: 0,
      delivered: 0,
    };
    for (const c of activeContainers) {
      if (counts[c.stage] !== undefined) counts[c.stage]++;
    }
    return counts;
  }, [activeContainers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nowMs = Date.now();
    const in14DaysMs = nowMs + 14 * 86400000;
    return activeContainers.filter((c) => {
      if (stageFilter !== 'ALL' && c.stage !== stageFilter) return false;
      if (portFilter === 'Southampton' && !c.dischargePort.toLowerCase().includes('southampton')) {
        return false;
      }
      if (portFilter === 'Liverpool' && !c.dischargePort.toLowerCase().includes('liverpool')) {
        return false;
      }
      if (
        portFilter === 'OTHER' &&
        (c.dischargePort.toLowerCase().includes('southampton') ||
          c.dischargePort.toLowerCase().includes('liverpool'))
      ) {
        return false;
      }
      if (arrivingSoonOnly) {
        const etaMs = Date.parse(c.etaDate || '');
        if (!Number.isFinite(etaMs) || etaMs < nowMs - 86400000 || etaMs > in14DaysMs) {
          return false;
        }
      }
      if (!q) return true;
      return (
        c.containerNumber.toLowerCase().includes(q) ||
        c.blNumber.toLowerCase().includes(q) ||
        c.vesselName.toLowerCase().includes(q) ||
        c.dischargePort.toLowerCase().includes(q) ||
        (c.loadingPort || '').toLowerCase().includes(q)
      );
    });
  }, [activeContainers, stageFilter, portFilter, arrivingSoonOnly, search]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page]
  );

  const openEditor = (existing: ContainerShipment | null) => {
    setEditing(existing);
    setContainerNumber(existing?.containerNumber || '');
    setShipmentType(existing?.shipmentType || 'container_40ft');
    setSealNumber(existing?.sealNumber || '');
    setShippingLine(existing?.shippingLine || '');
    setVesselName(existing?.vesselName || '');
    setImoNumber(existing?.imoNumber || '');
    setMmsiNumber(existing?.mmsiNumber || '');
    setVoyageNumber(existing?.voyageNumber || '');
    setLoadingPort(existing?.loadingPort || 'Yokohama');
    setDischargePort(existing?.dischargePort || 'Southampton');
    setBlNumber(existing?.blNumber || '');
    setEtdDate(existing?.etdDate || '');
    setEtaDate(existing?.etaDate || '');
    setShippingCostJpy(
      existing ? Math.round((existing.shippingCostUsd || 0) * jpyRate) : 690000
    );
    setClearingAgentName(existing?.clearingAgentName || '');
    setClearingAgentPhone(existing?.clearingAgentPhone || '');
    setCustomsStatus(existing?.customsStatus || 'pending');
    setStage(existing?.stage || 'in_yard');
    setSelectedOrderIds(existing?.orderIds || []);
    setCourierName(existing?.courierName || 'DHL Express');
    setCourierTrackingNumber(existing?.courierTrackingNumber || '');
    setNotes(existing?.notes || '');
    setAutoSplitExpense(false);
    setTrackingResult('');
    setOrderSearch('');
    setShowAddVehicleInline(false);
    setShowInlineClientForm(false);
    setInlineVehicleErr('');
    setErrors({});
    setDrawerOpen(true);
  };

  const toggleOrderLink = (orderId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
    );
  };

  const handleQuickStageChange = async (
    c: ContainerShipment,
    nextStage: ContainerStage
  ) => {
    if (!canEdit || c.stage === nextStage) return;
    setUpdatingStageId(c.id);
    try {
      await saveContainerShipment({
        input: {
          containerNumber: c.containerNumber,
          shipmentType: c.shipmentType || 'container_40ft',
          sealNumber: c.sealNumber,
          shippingLine: c.shippingLine,
          vesselName: c.vesselName,
          imoNumber: c.imoNumber,
          mmsiNumber: c.mmsiNumber,
          voyageNumber: c.voyageNumber,
          loadingPort: c.loadingPort,
          dischargePort: c.dischargePort,
          blNumber: c.blNumber,
          etdDate: c.etdDate,
          etaDate: c.etaDate,
          shippingCostUsd: c.shippingCostUsd,
          clearingAgentName: c.clearingAgentName,
          clearingAgentPhone: c.clearingAgentPhone,
          customsStatus: c.customsStatus,
          stage: nextStage,
          orderIds: c.orderIds,
          vehicleIds: c.vehicleIds,
          courierName: c.courierName,
          courierTrackingNumber: c.courierTrackingNumber,
          notes: c.notes,
        },
        existing: c,
        linkedOrders: combinedOrders,
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Logistics',
        autoSplitShippingExpense: false,
      });
      onToast(
        `${c.containerNumber} updated to "${STAGE_META[nextStage].label}" — synced ${c.orderIds.length} linked order(s) & Dashboard KPIs.`
      );
    } finally {
      setUpdatingStageId(null);
    }
  };

  const handleAddInlineVehicle = async () => {
    setInlineVehicleErr('');
    const selectedClient = clientOptions.find((u) => u.uid === inlineClientUid);
    if (!selectedClient) {
      setInlineVehicleErr('Select an existing client or create a new client inline first.');
      return;
    }
    if (!inlineMake.trim() || !inlineModel.trim()) {
      setInlineVehicleErr('Enter vehicle make and model (e.g. Toyota + Prius).');
      return;
    }

    const totalJpy = Math.max(0, Number(inlineTotalJpy) || 0);
    const paidJpy = Math.max(0, Number(inlinePaidJpy) || 0);
    const totalUsd = Math.round(totalJpy / jpyRate);
    const paidUsd = Math.round(paidJpy / jpyRate);
    const matchedPort =
      GLOBAL_PORTS.find(
        (p) => p.name.toLowerCase() === dischargePort.trim().toLowerCase()
      ) || GLOBAL_PORTS[0];

    const yearStr = inlineYear.trim();
    const vehicleTitle = `${yearStr ? `${yearStr} ` : ''}${inlineMake.trim()} ${inlineModel.trim()}`.trim();
    const stockCode = `MAN-${Date.now().toString().slice(-5)}`;
    const targetMilestone = STAGE_META[stage].milestone;

    setAddingInlineVehicle(true);
    try {
      const result = await createConnectedExportOrder({
        existingOrders: combinedOrders,
        existingFinance: financeRecords,
        invoicePrefix: companySettings?.invoicePrefix || 'AUZ-INV',
        customerId: selectedClient.uid,
        customerName: selectedClient.displayName || selectedClient.companyName,
        customerCompany: selectedClient.companyName || selectedClient.displayName,
        vehicleStockCode: stockCode,
        chassisCode: inlineChassis.trim().toUpperCase(),
        vehicleTitle,
        listingType: 'auzio_stock',
        destinationCountry: matchedPort.country,
        destinationPortId: matchedPort.id,
        destinationPortName: dischargePort || matchedPort.name,
        shippingMethod: shipmentType,
        fobUsd: totalUsd,
        freightUsd: 0,
        inspectionUsd: 0,
        insuranceUsd: 0,
        paidUsd,
        paidNativeAmount: paidJpy,
        currency: 'JPY',
        lockedExchangeRate: jpyRate,
        assignedRepUid: currentUser?.uid || '',
        assignedRepName: currentUser?.displayName || currentUser?.email || 'Logistics',
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Logistics',
        initialMilestone: targetMilestone,
        containerId: editing?.id || '',
        containerNumber: containerNumber.trim().toUpperCase(),
        vesselName: vesselName.trim(),
        etaDate: etaDate.trim(),
      });

      const localOrder: ExportOrder = {
        id: result.orderId,
        orderNumber: result.orderNumber,
        trackingCode: result.trackingCode,
        quotationId: '',
        customerId: selectedClient.uid,
        customerName: selectedClient.displayName || selectedClient.companyName,
        customerCompany: selectedClient.companyName || selectedClient.displayName,
        vehicleId: '',
        vehicleStockCode: stockCode,
        chassisCode: inlineChassis.trim().toUpperCase(),
        vehicleTitle,
        listingType: 'auzio_stock',
        destinationCountry: matchedPort.country,
        destinationPortId: matchedPort.id,
        destinationPortName: dischargePort || matchedPort.name,
        shippingMethod: shipmentType,
        fobUsd: totalUsd,
        freightUsd: 0,
        inspectionUsd: 0,
        insuranceUsd: 0,
        totalCifUsd: totalUsd,
        paidUsd,
        balanceUsd: Math.max(0, totalUsd - paidUsd),
        currency: 'JPY',
        lockedExchangeRate: jpyRate,
        lockedCurrency: 'JPY',
        authorizedMaxBidUsd: 0,
        placedBidUsd: 0,
        milestone: targetMilestone,
        milestoneHistory: [],
        assignedRepUid: currentUser?.uid || '',
        assignedRepName: currentUser?.displayName || 'Logistics',
        containerId: editing?.id || '',
        containerNumber: containerNumber.trim().toUpperCase(),
        vesselName: vesselName.trim(),
        voyageNumber: voyageNumber.trim(),
        blNumber: blNumber.trim().toUpperCase(),
        etdDate: etdDate.trim(),
        etaDate: etaDate.trim(),
        scheduleIsEstimate: true,
      };

      setInlineAddedOrders((prev) => [localOrder, ...prev]);
      setSelectedOrderIds((prev) => Array.from(new Set([result.orderId, ...prev])));
      setInlineMake('');
      setInlineModel('');
      setInlineChassis('');
      setInlineTotalJpy('');
      setInlinePaidJpy('');
      setShowAddVehicleInline(false);
      onToast(
        `Created order ${result.orderNumber} (${vehicleTitle}) & attached to shipment.`
      );
    } catch (err) {
      setInlineVehicleErr(
        err instanceof Error ? err.message : 'Could not create inline vehicle order.'
      );
    } finally {
      setAddingInlineVehicle(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!containerNumber.trim() || containerNumber.trim().length < 4) {
      errs.containerNumber = 'Container or booking number is required (e.g. MSKU9048210).';
    }
    if (mmsiNumber.trim() && !/^\d{9}$/.test(mmsiNumber.trim())) {
      errs.mmsiNumber = 'MMSI must be exactly 9 digits (leave blank if unknown).';
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    try {
      const linkedVehicleIds = combinedOrders
        .filter((o) => selectedOrderIds.includes(o.id) && o.vehicleId)
        .map((o) => o.vehicleId);
      await saveContainerShipment({
        input: {
          containerNumber,
          shipmentType,
          sealNumber,
          shippingLine,
          vesselName,
          imoNumber,
          mmsiNumber,
          voyageNumber,
          loadingPort,
          dischargePort,
          blNumber,
          etdDate,
          etaDate,
          shippingCostUsd: Math.round((Number(shippingCostJpy || 0) / jpyRate) * 100) / 100,
          clearingAgentName,
          clearingAgentPhone,
          customsStatus,
          stage,
          orderIds: selectedOrderIds,
          vehicleIds: linkedVehicleIds,
          courierName,
          courierTrackingNumber,
          notes,
        },
        existing: editing,
        linkedOrders: combinedOrders,
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Logistics',
        autoSplitShippingExpense: autoSplitExpense,
      });
      onToast(
        `Saved ${SHIPMENT_TYPE_LABELS[shipmentType]} ${containerNumber.toUpperCase()} — cascaded "${STAGE_META[stage].label}" to ${selectedOrderIds.length} linked order(s).`
      );
      setDrawerOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleCheckTracking = async () => {
    setCheckingTrack(true);
    setTrackingResult('');
    try {
      const res = await fetch('/api/containers/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          containerNumber,
          blNumber,
          vesselName,
          mmsi: mmsiNumber,
        }),
      });
      const data = await res.json();
      setTrackingResult(data.message || 'Checked tracking status.');
    } catch {
      setTrackingResult('Could not reach tracking service.');
    } finally {
      setCheckingTrack(false);
    }
  };

  const handleCsvImport = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const rows = parseCsvText(text);
    if (rows.length === 0) {
      onToast('CSV file contained no container rows.');
      return;
    }
    let imported = 0;
    for (const row of rows.slice(0, 50)) {
      const cn = (row['container_number'] || row['container'] || row['booking_number'] || '').trim();
      if (!cn) continue;
      const rawType = (row['shipment_type'] || row['type'] || '').toLowerCase();
      const parsedType: ShippingMethod = rawType.includes('ro')
        ? 'roro'
        : rawType.includes('20')
        ? 'container_20ft'
        : 'container_40ft';
      await saveContainerShipment({
        input: {
          containerNumber: cn,
          shipmentType: parsedType,
          sealNumber: row['seal_number'] || row['seal'] || '',
          shippingLine: row['shipping_line'] || row['carrier'] || '',
          vesselName: row['vessel'] || row['vessel_name'] || '',
          imoNumber: row['imo'] || '',
          mmsiNumber: (row['mmsi'] || '').replace(/\D/g, '').slice(0, 9),
          voyageNumber: row['voyage'] || '',
          loadingPort: row['loading_port'] || row['departure_port'] || 'Yokohama',
          dischargePort: row['discharge_port'] || row['destination_port'] || 'Southampton',
          blNumber: row['bl_number'] || row['bl'] || '',
          etdDate: row['etd'] || '',
          etaDate: row['eta'] || '',
          shippingCostUsd: Number(row['shipping_cost_usd'] || 0),
          clearingAgentName: row['clearing_agent'] || '',
          clearingAgentPhone: row['agent_phone'] || '',
          customsStatus: 'pending',
          stage: 'vessel_booked',
          orderIds: [],
          vehicleIds: [],
        },
        linkedOrders: combinedOrders,
        actorRole: currentRole,
        actorName: currentUser?.displayName || 'Logistics',
      });
      imported++;
    }
    onToast(`Imported ${imported} container/shipment record(s) from CSV`);
  };

  const copyTrackingLink = (c: ContainerShipment) => {
    const firstOrder = combinedOrders.find((o) => c.orderIds.includes(o.id));
    const code = firstOrder?.trackingCode || c.containerNumber;
    const url = `${window.location.origin}/?track=${encodeURIComponent(code)}`;
    void navigator.clipboard.writeText(url);
    onToast(`Copied customer tracking link for ${code}`);
  };

  const isDelayed = (c: ContainerShipment) =>
    Boolean(c.originalEtaDate && c.etaDate && c.etaDate > c.originalEtaDate);

  const selectedPortIdForInlineClient =
    GLOBAL_PORTS.find((p) => p.name.toLowerCase() === dischargePort.trim().toLowerCase())?.id ||
    'southampton-uk';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold text-[#0F172A]">Container &amp; Yard Logistics</h1>
          <p className="text-[14px] text-[#64748B]">
            Build 40ft/20ft containers and Ro-Ro shipments, attach existing orders or add vehicles inline, and cascade status updates across Orders &amp; Dashboard KPIs.
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="auzio-btn-secondary cursor-pointer">
              <Upload className="h-4 w-4" /> Import CSV
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleCsvImport(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>
            <button type="button" onClick={() => openEditor(null)} className="auzio-btn-primary">
              <Plus className="h-4 w-4" /> New Container / Shipment
            </button>
          </div>
        )}
      </div>

      {/* Clickable Stage KPI Filter Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {(Object.keys(STAGE_META) as ContainerStage[]).map((key) => {
          const active = stageFilter === key;
          const linkedCarsInStage = activeContainers
            .filter((c) => c.stage === key)
            .reduce((sum, c) => sum + c.orderIds.length, 0);
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setStageFilter(active ? 'ALL' : key);
                setPage(1);
              }}
              className={`auzio-card p-4 text-left transition-all cursor-pointer ${
                active ? 'ring-2 ring-[#DC2626] border-[#DC2626]' : 'hover:border-[#0F172A]/40'
              }`}
            >
              <div className="text-[12px] font-medium text-[#64748B]">{STAGE_META[key].label}</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-[24px] font-bold text-[#0F172A] tabular-nums">
                  {stageCounts[key]}
                </span>
                <span className="text-[11px] font-medium text-[#64748B] tabular-nums">
                  {linkedCarsInStage} car(s)
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Search & Destination Port / Arriving Soon Filter Bar */}
      <div className="auzio-card p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search container / booking #, B/L #, vessel, port..."
            className="auzio-input pl-9"
          />
        </div>
        <div className="flex items-center gap-1.5">
          {(['ALL', 'Southampton', 'Liverpool', 'OTHER'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                setPortFilter(p);
                setPage(1);
              }}
              className={`h-9 rounded-lg px-3 text-[12px] font-semibold border transition-colors cursor-pointer ${
                portFilter === p
                  ? 'bg-[#0F172A] text-white border-[#0F172A]'
                  : 'bg-white text-[#0F172A] border-[#E2E8F0] hover:bg-[#F8FAFC]'
              }`}
            >
              {p === 'ALL' ? 'All Ports' : p === 'OTHER' ? 'Other Ports' : p}
            </button>
          ))}
        </div>
        <label className="inline-flex items-center gap-2 text-[13px] font-medium text-[#0F172A] cursor-pointer px-2">
          <input
            type="checkbox"
            checked={arrivingSoonOnly}
            onChange={(e) => setArrivingSoonOnly(e.target.checked)}
            className="h-4 w-4 rounded accent-[#DC2626]"
          />
          Arriving Soon (14d)
        </label>
      </div>

      {/* Containers Table */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Container className="h-6 w-6" />}
          title="No container or Ro-Ro shipments found"
          description="Create a container or Ro-Ro shipment to pack vehicles, assign departure/destination ports, and cascade status updates across all linked orders and Dashboard KPIs."
          actionLabel={canEdit ? 'New Container / Shipment' : undefined}
          onAction={canEdit ? () => openEditor(null) : undefined}
        />
      ) : (
        <div className="auzio-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-[#F8FAFC] border-b border-[#E2E8F0]">
                <tr className="text-[12px] font-semibold text-[#64748B]">
                  <th className="px-4 py-3">Container / Booking &amp; Type</th>
                  <th className="px-4 py-3">Vehicles</th>
                  <th className="px-4 py-3">Vessel &amp; B/L</th>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3">ETD / ETA</th>
                  <th className="px-4 py-3">Freight</th>
                  <th className="px-4 py-3">Status / Stage</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-[14px]">
                {paged.map((c) => {
                  const delayed = isDelayed(c);
                  const typeLabel = SHIPMENT_TYPE_LABELS[c.shipmentType || 'container_40ft'];
                  return (
                    <tr
                      key={c.id}
                      onClick={() => openEditor(c)}
                      className="cursor-pointer hover:bg-[#F8FAFC]"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#0F172A] tabular-nums">
                            {c.containerNumber}
                          </span>
                          <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[11px] font-semibold text-[#475569]">
                            {typeLabel}
                          </span>
                        </div>
                        <div className="text-[12px] text-[#64748B]">
                          Seal: {c.sealNumber || '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-[#0F172A] tabular-nums">
                        {c.orderIds.length} car(s)
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-[#0F172A]">{c.vesselName || 'TBD'}</div>
                        <div className="text-[12px] text-[#64748B]">
                          {c.voyageNumber ? `Voy: ${c.voyageNumber} · ` : ''}B/L: {c.blNumber || 'Pending'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-[#0F172A]">
                        {c.loadingPort} → <strong>{c.dischargePort}</strong>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums whitespace-nowrap">
                        <div className="text-[12px] text-[#64748B]">ETD: {formatDate(c.etdDate)}</div>
                        <div className="flex items-center gap-1.5 font-medium text-[#0F172A]">
                          ETA: {formatDate(c.etaDate)}
                          {delayed && (
                            <StatusBadge tone="red">
                              <AlertTriangle className="h-3 w-3" /> Delayed
                            </StatusBadge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-medium text-[#0F172A] tabular-nums">
                        {formatUsdInCurrency(c.shippingCostUsd, 'JPY', rates)}
                      </td>
                      <td
                        className="px-4 py-3.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {canEdit ? (
                          <select
                            aria-label={`Stage for ${c.containerNumber}`}
                            value={c.stage}
                            disabled={updatingStageId === c.id}
                            onChange={(e) =>
                              void handleQuickStageChange(c, e.target.value as ContainerStage)
                            }
                            className="h-8 rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12px] font-semibold text-[#0F172A] focus:border-[#DC2626] focus:outline-none cursor-pointer disabled:opacity-50"
                          >
                            {(Object.keys(STAGE_META) as ContainerStage[]).map((k) => (
                              <option key={k} value={k}>
                                {STAGE_META[k].label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <StatusBadge tone={STAGE_META[c.stage]?.tone || 'neutral'}>
                            {STAGE_META[c.stage]?.label || c.stage}
                          </StatusBadge>
                        )}
                      </td>
                      <td
                        className="px-4 py-3.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => copyTrackingLink(c)}
                            title="Copy customer tracking link"
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[12px] font-medium text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                          >
                            <Copy className="h-3.5 w-3.5" /> Track Link
                          </button>
                          {isSuperAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditor(c)}
                                title={`Edit shipment ${c.containerNumber}`}
                                aria-label={`Edit shipment ${c.containerNumber}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(c)}
                                title={`Delete shipment ${c.containerNumber}`}
                                aria-label={`Delete shipment ${c.containerNumber}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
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
            page={page}
            pageSize={PAGE_SIZE}
            totalItems={filtered.length}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* Container & Yard Shipment Builder Drawer */}
      <SlideDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        widthClass="max-w-3xl"
        title={
          editing
            ? `Shipment ${editing.containerNumber}`
            : 'New Container / Yard Shipment'
        }
        subtitle="Updating status, vessel, B/L, or ETA cascades automatically to all linked orders and updates Dashboard KPI counts."
        footer={
          <>
            {editing && isSuperAdmin && (
              <div className="mr-auto flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(editing)}
                  className="auzio-btn-danger"
                >
                  <Trash2 className="h-4 w-4" /> Delete
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await archiveContainerShipment(
                      editing,
                      currentRole,
                      currentUser?.displayName || 'Logistics'
                    );
                    onToast(`Archived shipment ${editing.containerNumber}`);
                    setDrawerOpen(false);
                  }}
                  className="auzio-btn-secondary"
                >
                  <Archive className="h-4 w-4" /> Archive
                </button>
              </div>
            )}
            <button type="button" onClick={() => setDrawerOpen(false)} className="auzio-btn-secondary">
              Cancel
            </button>
            {(isSuperAdmin || (!editing && canEdit)) && (
              <button type="submit" form="container-form" disabled={saving} className="auzio-btn-primary">
                {saving ? 'Saving...' : 'Save & Cascade to Orders'}
              </button>
            )}
          </>
        }
      >
        <form id="container-form" onSubmit={handleSave} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Container / Booking # *
              </label>
              <input
                type="text"
                value={containerNumber}
                onChange={(e) => setContainerNumber(e.target.value.toUpperCase())}
                placeholder="MSKU9048210 or RORO-01"
                className="auzio-input tabular-nums"
              />
              <FieldError error={errors.containerNumber} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Shipment Type *
              </label>
              <select
                value={shipmentType}
                onChange={(e) => setShipmentType(e.target.value as ShippingMethod)}
                className="auzio-input"
              >
                <option value="container_40ft">40ft Container</option>
                <option value="container_20ft">20ft Container</option>
                <option value="roro">Ro-Ro</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Current Location / Status
              </label>
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value as ContainerStage)}
                className="auzio-input"
              >
                {(Object.keys(STAGE_META) as ContainerStage[]).map((k) => (
                  <option key={k} value={k}>
                    {STAGE_META[k].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Departure Port (Japan)
              </label>
              <select
                value={loadingPort}
                onChange={(e) => setLoadingPort(e.target.value)}
                className="auzio-input"
              >
                {JAPAN_LOADING_PORTS.map((port) => (
                  <option key={port} value={port}>
                    {port}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Destination Port
              </label>
              <select
                value={dischargePort}
                onChange={(e) => setDischargePort(e.target.value)}
                className="auzio-input"
              >
                {destinationPortOptions.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">Seal #</label>
              <input
                type="text"
                value={sealNumber}
                onChange={(e) => setSealNumber(e.target.value.toUpperCase())}
                placeholder="Optional for Ro-Ro"
                className="auzio-input tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">Vessel Name</label>
              <input
                type="text"
                value={vesselName}
                onChange={(e) => setVesselName(e.target.value)}
                placeholder="e.g. ONE COLUMBA"
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">Voyage #</label>
              <input
                type="text"
                value={voyageNumber}
                onChange={(e) => setVoyageNumber(e.target.value)}
                placeholder="e.g. 042W"
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">Shipping Line</label>
              <input
                type="text"
                value={shippingLine}
                onChange={(e) => setShippingLine(e.target.value)}
                placeholder="ONE / Maersk / NYK"
                className="auzio-input"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">ETD</label>
              <input
                type="date"
                value={etdDate}
                onChange={(e) => setEtdDate(e.target.value)}
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">ETA</label>
              <input
                type="date"
                value={etaDate}
                onChange={(e) => setEtaDate(e.target.value)}
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">B/L Number</label>
              <input
                type="text"
                value={blNumber}
                onChange={(e) => setBlNumber(e.target.value.toUpperCase())}
                className="auzio-input tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Total Freight (JPY ¥)
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 inline-flex items-center rounded bg-[#0B1B33] px-1.5 py-0.5 text-[10px] font-bold text-white">
                  ¥ JPY
                </span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={shippingCostJpy}
                  onChange={(e) => setShippingCostJpy(Number(e.target.value))}
                  className="auzio-input pl-14 tabular-nums"
                />
              </div>
              {shippingCostJpy > 0 && (
                <div className="mt-0.5 text-[11px] font-medium text-[#64748B] tabular-nums">
                  ¥{Math.round(shippingCostJpy).toLocaleString()}
                </div>
              )}
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Vessel MMSI (9 digits)
              </label>
              <input
                type="text"
                value={mmsiNumber}
                onChange={(e) => setMmsiNumber(e.target.value.replace(/\D/g, '').slice(0, 9))}
                placeholder="9-digit MMSI"
                className="auzio-input tabular-nums"
              />
              <FieldError error={errors.mmsiNumber} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Customs Status
              </label>
              <select
                value={customsStatus}
                onChange={(e) =>
                  setCustomsStatus(e.target.value as ContainerShipment['customsStatus'])
                }
                className="auzio-input"
              >
                <option value="pending">Pending</option>
                <option value="submitted">Submitted</option>
                <option value="cleared">Cleared</option>
                <option value="hold">Customs Hold</option>
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                Clearing Agent
              </label>
              <input
                type="text"
                value={clearingAgentName}
                onChange={(e) => setClearingAgentName(e.target.value)}
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">Agent Phone</label>
              <input
                type="text"
                value={clearingAgentPhone}
                onChange={(e) => setClearingAgentPhone(e.target.value)}
                placeholder="+44..."
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                DHL / Courier Tracking #
              </label>
              <input
                type="text"
                value={courierTrackingNumber}
                onChange={(e) => setCourierTrackingNumber(e.target.value)}
                placeholder="AWB number"
                className="auzio-input"
              />
            </div>
          </div>

          {/* Live Vessel / Container Lookup */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
            <div className="text-[12px] text-[#64748B]">
              {trackingResult || 'Check live AIS telemetry for the entered vessel MMSI or name.'}
            </div>
            <button
              type="button"
              onClick={handleCheckTracking}
              disabled={checkingTrack}
              className="auzio-btn-secondary h-8 text-[12px]"
            >
              <Radar className="h-3.5 w-3.5" /> {checkingTrack ? 'Checking...' : 'Check Vessel AIS'}
            </button>
          </div>

          {/* Link Existing Orders OR Add New Vehicle Inline */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label className="text-[14px] font-semibold text-[#0F172A]">
                  Linked Orders / Vehicles ({selectedOrderIds.length} selected)
                </label>
                {selectedOrderIds.length > 0 && shippingCostJpy > 0 && (
                  <div className="text-[12px] font-medium text-[#64748B] tabular-nums">
                    Freight split: ¥{Math.round(shippingCostJpy / selectedOrderIds.length).toLocaleString()} / vehicle
                  </div>
                )}
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setShowAddVehicleInline((v) => !v);
                    setInlineVehicleErr('');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DC2626]/30 bg-rose-50 px-3 py-1.5 text-[12px] font-semibold text-[#DC2626] hover:bg-rose-100 cursor-pointer"
                >
                  {showAddVehicleInline ? (
                    <>
                      <X className="h-3.5 w-3.5" /> Close Vehicle Form
                    </>
                  ) : (
                    <>
                      <Car className="h-3.5 w-3.5" /> + Add Vehicle Inline
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Inline Vehicle / Order Creator inside Container Drawer */}
            {showAddVehicleInline && (
              <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[13px] font-bold text-[#0F172A] flex items-center gap-1.5">
                    <Car className="h-4 w-4 text-[#DC2626]" />
                    Add New Vehicle &amp; Order Directly Into This Shipment
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowInlineClientForm((v) => !v)}
                    className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#DC2626] hover:underline cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    {showInlineClientForm ? 'Select Existing Client' : '+ Create New Client Inline'}
                  </button>
                </div>

                {inlineVehicleErr && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-medium text-[#DC2626]">
                    {inlineVehicleErr}
                  </div>
                )}

                {showInlineClientForm ? (
                  <InlineClientCreator
                    currentUser={currentUser}
                    currentRole={currentRole}
                    jpyRate={jpyRate}
                    defaultPortId={selectedPortIdForInlineClient}
                    onCreated={(newClient) => {
                      setInlineCreatedClients((prev) => [newClient, ...prev]);
                      setInlineClientUid(newClient.uid);
                      setShowInlineClientForm(false);
                    }}
                    onCancel={() => setShowInlineClientForm(false)}
                    onToast={onToast}
                  />
                ) : (
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                      Client / Dealer *
                    </label>
                    <select
                      value={inlineClientUid}
                      onChange={(e) => setInlineClientUid(e.target.value)}
                      className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[13px] text-[#0F172A]"
                    >
                      <option value="">Select client / dealer...</option>
                      {clientOptions.map((c) => (
                        <option key={c.uid} value={c.uid}>
                          {c.companyName || c.displayName} ({c.role === 'dealer' ? 'Dealer' : 'Buyer'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Year</label>
                    <input
                      type="text"
                      value={inlineYear}
                      onChange={(e) => setInlineYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="2020"
                      className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[13px] text-[#0F172A] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Make *</label>
                    <input
                      type="text"
                      value={inlineMake}
                      onChange={(e) => setInlineMake(e.target.value)}
                      placeholder="Toyota"
                      className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[13px] text-[#0F172A]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Model *</label>
                    <input
                      type="text"
                      value={inlineModel}
                      onChange={(e) => setInlineModel(e.target.value)}
                      placeholder="Prius / Aqua"
                      className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[13px] text-[#0F172A]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] mb-1">Chassis / VIN</label>
                    <input
                      type="text"
                      value={inlineChassis}
                      onChange={(e) => setInlineChassis(e.target.value.toUpperCase())}
                      placeholder="ZVW51-123456"
                      className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[13px] text-[#0F172A] tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                      Total FOB/CIF Price (JPY)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={inlineTotalJpy}
                      onChange={(e) => setInlineTotalJpy(e.target.value)}
                      placeholder="e.g. 1450000"
                      className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[13px] text-[#0F172A] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#64748B] mb-1">
                      Amount Already Paid (JPY)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={inlinePaidJpy}
                      onChange={(e) => setInlinePaidJpy(e.target.value)}
                      placeholder="e.g. 500000"
                      className="h-9 w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-[13px] text-[#0F172A] tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-[#64748B]">
                    Will be created at stage <strong>{STAGE_META[stage].label}</strong> and linked immediately.
                  </span>
                  <button
                    type="button"
                    disabled={addingInlineVehicle}
                    onClick={() => void handleAddInlineVehicle()}
                    className="h-8 rounded-lg bg-[#0F172A] px-3.5 text-[12px] font-semibold text-white hover:bg-[#1E293B] cursor-pointer disabled:opacity-50"
                  >
                    {addingInlineVehicle ? 'Adding...' : 'Add Vehicle to Shipment'}
                  </button>
                </div>
              </div>
            )}

            {/* Searchable Order Checklist */}
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
              <input
                type="text"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Filter existing orders by Order #, vehicle, chassis, or client..."
                className="h-9 w-full rounded-lg border border-[#E2E8F0] bg-white pl-8 pr-3 text-[13px] text-[#0F172A]"
              />
            </div>

            <div className="max-h-48 overflow-y-auto rounded-lg border border-[#E2E8F0] divide-y divide-[#E2E8F0]">
              {filteredLinkableOrders.length === 0 ? (
                <div className="p-4 text-center text-[12px] text-[#64748B]">
                  No matching orders found. Click <strong>+ Add Vehicle Inline</strong> above to add a vehicle directly.
                </div>
              ) : (
                filteredLinkableOrders.map((ord) => {
                  const checked = selectedOrderIds.includes(ord.id);
                  return (
                    <label
                      key={ord.id}
                      className={`flex items-center justify-between gap-3 px-3 py-2 text-[13px] cursor-pointer ${
                        checked ? 'bg-rose-50/50' : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleOrderLink(ord.id)}
                          className="h-4 w-4 rounded accent-[#DC2626]"
                        />
                        <div className="truncate">
                          <span className="font-mono text-xs font-semibold text-slate-900">{ord.orderNumber}</span>{' '}
                          <span className="text-[#0F172A]">{ord.vehicleTitle}</span>{' '}
                          {ord.chassisCode && (
                            <span className="text-[11px] font-mono text-[#64748B]">
                              [{ord.chassisCode}]
                            </span>
                          )}{' '}
                          <span className="text-[#64748B]">
                            ({ord.customerCompany || ord.customerName})
                          </span>
                        </div>
                      </div>
                      <span className="text-[12px] text-[#64748B] whitespace-nowrap">
                        {ord.destinationPortName}
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            <label className="inline-flex items-center gap-2 text-[13px] font-medium text-[#0F172A] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={autoSplitExpense}
                onChange={(e) => setAutoSplitExpense(e.target.checked)}
                className="h-4 w-4 rounded accent-[#DC2626]"
              />
              Post split container freight cost per car into Accounts Expenses
            </label>
          </div>
        </form>
      </SlideDrawer>

      {/* Super Admin Permanent Delete Shipment Confirmation */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Shipment Permanently?"
        description={
          deleteTarget
            ? `Permanently delete ${deleteTarget.containerNumber} (${deleteTarget.loadingPort} → ${deleteTarget.dischargePort}) from Cloud Firestore? Linked orders will be unlinked from this container. This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Permanently"
        danger
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await permanentlyDeleteContainerShipment({
              container: deleteTarget,
              actorRole: currentRole,
              actorName: currentUser?.displayName || 'Super Admin',
            });
            onToast(`Deleted shipment ${deleteTarget.containerNumber}.`);
            if (editing?.id === deleteTarget.id) setDrawerOpen(false);
            setDeleteTarget(null);
          } catch (err) {
            onToast(err instanceof Error ? err.message : 'Failed to delete shipment.');
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
}
