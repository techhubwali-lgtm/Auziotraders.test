import {
  AlertTriangle,
  Archive,
  Container,
  Copy,
  Plus,
  Radar,
  Search,
  Upload,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  archiveContainerShipment,
  saveContainerShipment,
} from '../../services/enterpriseService';
import {
  EmptyState,
  FieldError,
  PaginationBar,
  SlideDrawer,
  StatusBadge,
} from '../ui/DesignSystem';
import { formatDate, formatUsdInCurrency, parseCsvText } from '../../utils/formatters';
import type {
  ContainerShipment,
  ContainerStage,
  CurrencyCode,
  ExportOrder,
  UserProfile,
  UserRole,
} from '../../types/portal';

interface LogisticsContainerPanelProps {
  containers: ContainerShipment[];
  orders: ExportOrder[];
  currency: CurrencyCode;
  rates: Record<string, number>;
  currentUser: UserProfile | null;
  currentRole: UserRole;
  canEdit: boolean;
  onToast: (msg: string) => void;
}

const STAGE_META: Record<ContainerStage, { label: string; tone: 'neutral' | 'blue' | 'amber' | 'green' }> = {
  in_yard: { label: 'In Yard / Inspection', tone: 'neutral' },
  vessel_booked: { label: 'Vessel Booked', tone: 'amber' },
  on_water: { label: 'On Water', tone: 'blue' },
  arrived_port: { label: 'Arrived at Port', tone: 'green' },
  delivered: { label: 'Delivered', tone: 'green' },
};

const PAGE_SIZE = 25;

export function LogisticsContainerPanel({
  containers,
  orders,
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

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<ContainerShipment | null>(null);
  const [saving, setSaving] = useState(false);
  const [trackingResult, setTrackingResult] = useState<string>('');
  const [checkingTrack, setCheckingTrack] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Form state
  const [containerNumber, setContainerNumber] = useState('');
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
  const [shippingCostUsd, setShippingCostUsd] = useState(4550);
  const [clearingAgentName, setClearingAgentName] = useState('');
  const [clearingAgentPhone, setClearingAgentPhone] = useState('');
  const [customsStatus, setCustomsStatus] = useState<ContainerShipment['customsStatus']>('pending');
  const [stage, setStage] = useState<ContainerStage>('in_yard');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [courierName, setCourierName] = useState('DHL Express');
  const [courierTrackingNumber, setCourierTrackingNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [autoSplitExpense, setAutoSplitExpense] = useState(false);

  const stageCounts = useMemo(() => {
    const counts: Record<ContainerStage, number> = {
      in_yard: 0,
      vessel_booked: 0,
      on_water: 0,
      arrived_port: 0,
      delivered: 0,
    };
    for (const c of containers) {
      if (counts[c.stage] !== undefined) counts[c.stage]++;
    }
    return counts;
  }, [containers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nowMs = Date.now();
    const in14DaysMs = nowMs + 14 * 86400000;
    return containers.filter((c) => {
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
        c.dischargePort.toLowerCase().includes(q)
      );
    });
  }, [containers, stageFilter, portFilter, arrivingSoonOnly, search]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page]
  );

  const openEditor = (existing: ContainerShipment | null) => {
    setEditing(existing);
    setContainerNumber(existing?.containerNumber || '');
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
    setShippingCostUsd(existing?.shippingCostUsd ?? 4550);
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
    setErrors({});
    setDrawerOpen(true);
  };

  const toggleOrderLink = (orderId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(orderId) ? prev.filter((id) => id !== orderId) : [...prev, orderId]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!containerNumber.trim() || containerNumber.trim().length < 4) {
      errs.containerNumber = 'Container number is required (e.g. MSKU9048210).';
    }
    if (mmsiNumber.trim() && !/^\d{9}$/.test(mmsiNumber.trim())) {
      errs.mmsiNumber = 'MMSI must be exactly 9 digits (leave blank if unknown).';
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    try {
      const linkedVehicleIds = orders
        .filter((o) => selectedOrderIds.includes(o.id) && o.vehicleId)
        .map((o) => o.vehicleId);
      await saveContainerShipment({
        input: {
          containerNumber,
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
          shippingCostUsd,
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
        linkedOrders: orders,
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Logistics',
        autoSplitShippingExpense: autoSplitExpense,
      });
      onToast(
        `Saved container ${containerNumber.toUpperCase()} — cascaded updates to ${selectedOrderIds.length} linked order(s)`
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
      const cn = (row['container_number'] || row['container'] || '').trim();
      if (!cn) continue;
      await saveContainerShipment({
        input: {
          containerNumber: cn,
          sealNumber: row['seal_number'] || row['seal'] || '',
          shippingLine: row['shipping_line'] || row['carrier'] || '',
          vesselName: row['vessel'] || row['vessel_name'] || '',
          imoNumber: row['imo'] || '',
          mmsiNumber: (row['mmsi'] || '').replace(/\D/g, '').slice(0, 9),
          voyageNumber: row['voyage'] || '',
          loadingPort: row['loading_port'] || 'Yokohama',
          dischargePort: row['discharge_port'] || 'Southampton',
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
        linkedOrders: orders,
        actorRole: currentRole,
        actorName: currentUser?.displayName || 'Logistics',
      });
      imported++;
    }
    onToast(`Imported ${imported} container(s) from CSV`);
  };

  const copyTrackingLink = (c: ContainerShipment) => {
    const firstOrder = orders.find((o) => c.orderIds.includes(o.id));
    const code = firstOrder?.trackingCode || c.containerNumber;
    const url = `${window.location.origin}/?track=${encodeURIComponent(code)}`;
    void navigator.clipboard.writeText(url);
    onToast(`Copied customer tracking link for ${code}`);
  };

  const isDelayed = (c: ContainerShipment) =>
    Boolean(c.originalEtaDate && c.etaDate && c.etaDate > c.originalEtaDate);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold text-[#111827]">Container Logistics</h1>
          <p className="text-[14px] text-[#6B7280]">
            Manage containers, link cars/orders, split ocean freight into Accounts, and track UK arrivals (Southampton & Liverpool).
          </p>
        </div>
        {canEdit && (
          <div className="flex items-center gap-2">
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
              <Plus className="h-4 w-4" /> New Container
            </button>
          </div>
        )}
      </div>

      {/* Clickable Stage KPI Filter Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {(Object.keys(STAGE_META) as ContainerStage[]).map((key) => {
          const active = stageFilter === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setStageFilter(active ? 'ALL' : key);
                setPage(1);
              }}
              className={`auzio-card p-4 text-left transition-all ${
                active ? 'ring-2 ring-[#C8102E] border-[#C8102E]' : 'hover:border-[#0B1B33]/40'
              }`}
            >
              <div className="text-[12px] font-medium text-[#6B7280]">{STAGE_META[key].label}</div>
              <div className="mt-1 text-[24px] font-bold text-[#111827] tabular-nums">
                {stageCounts[key]}
              </div>
            </button>
          );
        })}
      </div>

      {/* Search & UK Port / Arriving Soon Filter Bar */}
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
            placeholder="Search container #, B/L #, vessel, port..."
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
              className={`h-9 rounded-lg px-3 text-[12px] font-semibold border transition-colors ${
                portFilter === p
                  ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                  : 'bg-white text-[#111827] border-[#E5E7EB] hover:bg-[#F7F8FA]'
              }`}
            >
              {p === 'ALL' ? 'All Ports' : p === 'OTHER' ? 'Other Ports' : p}
            </button>
          ))}
        </div>
        <label className="inline-flex items-center gap-2 text-[13px] font-medium text-[#111827] cursor-pointer px-2">
          <input
            type="checkbox"
            checked={arrivingSoonOnly}
            onChange={(e) => setArrivingSoonOnly(e.target.checked)}
            className="h-4 w-4 rounded accent-[#C8102E]"
          />
          Arriving Soon (14d)
        </label>
      </div>

      {/* Containers Table */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={<Container className="h-6 w-6" />}
          title="No container shipments found"
          description="Create a container shipment to pack cars, assign a vessel & B/L, split freight cost into Accounts, and update all linked orders in one click."
          actionLabel={canEdit ? 'Add First Container' : undefined}
          onAction={canEdit ? () => openEditor(null) : undefined}
        />
      ) : (
        <div className="auzio-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-[#F7F8FA] border-b border-[#E5E7EB]">
                <tr className="text-[12px] font-semibold text-[#6B7280]">
                  <th className="px-4 py-3">Container / Seal</th>
                  <th className="px-4 py-3">Cars</th>
                  <th className="px-4 py-3">Vessel & B/L</th>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3">ETD / ETA</th>
                  <th className="px-4 py-3">Freight</th>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-[14px]">
                {paged.map((c) => {
                  const delayed = isDelayed(c);
                  return (
                    <tr
                      key={c.id}
                      onClick={() => openEditor(c)}
                      className="cursor-pointer hover:bg-[#F7F8FA]"
                    >
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-[#0B1B33] tabular-nums">{c.containerNumber}</div>
                        <div className="text-[12px] text-[#6B7280]">Seal: {c.sealNumber || '—'}</div>
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-[#111827] tabular-nums">
                        {c.orderIds.length} car(s)
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-[#111827]">{c.vesselName || 'TBD'}</div>
                        <div className="text-[12px] text-[#6B7280]">B/L: {c.blNumber || 'Pending'}</div>
                      </td>
                      <td className="px-4 py-3.5 text-[#111827]">
                        {c.loadingPort} → <strong>{c.dischargePort}</strong>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums whitespace-nowrap">
                        <div className="text-[12px] text-[#6B7280]">ETD: {formatDate(c.etdDate)}</div>
                        <div className="flex items-center gap-1.5 font-medium text-[#111827]">
                          ETA: {formatDate(c.etaDate)}
                          {delayed && (
                            <StatusBadge tone="red">
                              <AlertTriangle className="h-3 w-3" /> Delayed
                            </StatusBadge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-medium text-[#111827] tabular-nums">
                        {formatUsdInCurrency(c.shippingCostUsd, currency, rates)}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge tone={STAGE_META[c.stage]?.tone || 'neutral'}>
                          {STAGE_META[c.stage]?.label || c.stage}
                        </StatusBadge>
                      </td>
                      <td
                        className="px-4 py-3.5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => copyTrackingLink(c)}
                          title="Copy customer tracking link"
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-[12px] font-medium text-[#111827] hover:bg-[#F7F8FA]"
                        >
                          <Copy className="h-3.5 w-3.5" /> Track Link
                        </button>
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

      {/* Container Drawer */}
      <SlideDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        widthClass="max-w-2xl"
        title={editing ? `Container ${editing.containerNumber}` : 'New Container Shipment'}
        subtitle="Updating stage, vessel, B/L, or ETA cascades automatically to every linked order."
        footer={
          <>
            {editing && canEdit && (
              <button
                type="button"
                onClick={async () => {
                  await archiveContainerShipment(
                    editing,
                    currentRole,
                    currentUser?.displayName || 'Logistics'
                  );
                  onToast(`Archived container ${editing.containerNumber}`);
                  setDrawerOpen(false);
                }}
                className="auzio-btn-danger mr-auto"
              >
                <Archive className="h-4 w-4" /> Archive
              </button>
            )}
            <button type="button" onClick={() => setDrawerOpen(false)} className="auzio-btn-secondary">
              Cancel
            </button>
            {canEdit && (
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
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Container # *</label>
              <input
                type="text"
                value={containerNumber}
                onChange={(e) => setContainerNumber(e.target.value.toUpperCase())}
                placeholder="MSKU9048210"
                className="auzio-input tabular-nums"
              />
              <FieldError error={errors.containerNumber} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Seal #</label>
              <input
                type="text"
                value={sealNumber}
                onChange={(e) => setSealNumber(e.target.value.toUpperCase())}
                className="auzio-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Stage</label>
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
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Shipping Line</label>
              <input type="text" value={shippingLine} onChange={(e) => setShippingLine(e.target.value)} placeholder="ONE / Maersk / NYK" className="auzio-input" />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Vessel Name</label>
              <input type="text" value={vesselName} onChange={(e) => setVesselName(e.target.value)} className="auzio-input" />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Voyage #</label>
              <input type="text" value={voyageNumber} onChange={(e) => setVoyageNumber(e.target.value)} className="auzio-input" />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">IMO Number</label>
              <input type="text" value={imoNumber} onChange={(e) => setImoNumber(e.target.value)} className="auzio-input tabular-nums" />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Vessel MMSI (9 digits)</label>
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
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">B/L Number</label>
              <input type="text" value={blNumber} onChange={(e) => setBlNumber(e.target.value.toUpperCase())} className="auzio-input tabular-nums" />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Loading Port</label>
              <select value={loadingPort} onChange={(e) => setLoadingPort(e.target.value)} className="auzio-input">
                <option value="Yokohama">Yokohama</option>
                <option value="Nagoya">Nagoya</option>
                <option value="Kobe">Kobe</option>
                <option value="Osaka">Osaka</option>
                <option value="Hakata">Hakata</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Discharge Port</label>
              <select value={dischargePort} onChange={(e) => setDischargePort(e.target.value)} className="auzio-input">
                <option value="Southampton">Southampton (UK)</option>
                <option value="Liverpool">Liverpool (UK)</option>
                <option value="Bristol">Bristol (UK)</option>
                <option value="Newcastle">Newcastle (UK)</option>
                <option value="Dublin">Dublin (IE)</option>
                <option value="Mombasa">Mombasa (KE)</option>
                <option value="Karachi">Karachi (PK)</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Total Freight (USD)</label>
              <input
                type="number"
                min={0}
                value={shippingCostUsd}
                onChange={(e) => setShippingCostUsd(Number(e.target.value))}
                className="auzio-input tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">ETD</label>
              <input type="date" value={etdDate} onChange={(e) => setEtdDate(e.target.value)} className="auzio-input" />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">ETA</label>
              <input type="date" value={etaDate} onChange={(e) => setEtaDate(e.target.value)} className="auzio-input" />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Customs Status</label>
              <select
                value={customsStatus}
                onChange={(e) => setCustomsStatus(e.target.value as ContainerShipment['customsStatus'])}
                className="auzio-input"
              >
                <option value="pending">Pending</option>
                <option value="submitted">Submitted</option>
                <option value="cleared">Cleared</option>
                <option value="hold">Customs Hold</option>
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">UK Clearing Agent</label>
              <input type="text" value={clearingAgentName} onChange={(e) => setClearingAgentName(e.target.value)} className="auzio-input" />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Agent Phone</label>
              <input type="text" value={clearingAgentPhone} onChange={(e) => setClearingAgentPhone(e.target.value)} placeholder="+44..." className="auzio-input" />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">DHL / Courier Tracking #</label>
              <input type="text" value={courierTrackingNumber} onChange={(e) => setCourierTrackingNumber(e.target.value)} placeholder="AWB number" className="auzio-input" />
            </div>
          </div>

          {/* Live Vessel / Container Lookup */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-[#F7F8FA] p-3">
            <div className="text-[12px] text-[#6B7280]">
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

          {/* Link Orders inside Container */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[14px] font-semibold text-[#111827]">
                Linked Orders / Vehicles ({selectedOrderIds.length} selected)
              </label>
              {selectedOrderIds.length > 0 && shippingCostUsd > 0 && (
                <span className="text-[12px] font-medium text-[#6B7280] tabular-nums">
                  Split: ${Math.round(shippingCostUsd / selectedOrderIds.length).toLocaleString()} / car
                </span>
              )}
            </div>
            <div className="max-h-44 overflow-y-auto rounded-lg border border-[#E5E7EB] divide-y divide-[#E5E7EB]">
              {orders
                .filter((o) => !o.archived)
                .map((ord) => {
                  const checked = selectedOrderIds.includes(ord.id);
                  return (
                    <label
                      key={ord.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-[13px] hover:bg-[#F7F8FA] cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleOrderLink(ord.id)}
                          className="h-4 w-4 rounded accent-[#C8102E]"
                        />
                        <div className="truncate">
                          <span className="font-semibold text-[#0B1B33]">{ord.orderNumber}</span>{' '}
                          <span className="text-[#111827]">{ord.vehicleTitle}</span>{' '}
                          <span className="text-[#6B7280]">({ord.customerCompany || ord.customerName})</span>
                        </div>
                      </div>
                      <span className="text-[12px] text-[#6B7280] whitespace-nowrap">
                        {ord.destinationPortName}
                      </span>
                    </label>
                  );
                })}
            </div>
            <label className="inline-flex items-center gap-2 text-[13px] font-medium text-[#111827] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={autoSplitExpense}
                onChange={(e) => setAutoSplitExpense(e.target.checked)}
                className="h-4 w-4 rounded accent-[#C8102E]"
              />
              Post split container freight cost per car into Accounts Expenses
            </label>
          </div>
        </form>
      </SlideDrawer>
    </div>
  );
}
