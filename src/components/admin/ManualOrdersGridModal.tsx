import { CheckCircle2, Plus, Table2, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { GLOBAL_PORTS } from '../../data/ports';
import {
  bulkCreateManualClients,
  bulkImportHistoricalOrders,
  type HistoricalOrderCsvInput,
} from '../../services/enterpriseService';
import { useModalEscapeAndLock } from '../ui/DesignSystem';
import type {
  ContainerShipment,
  ExportOrder,
  ShippingMethod,
  TradeOrderMilestone,
  UserProfile,
  UserRole,
} from '../../types/portal';

export const MANUAL_ORDER_STAGE_OPTIONS: Array<{
  value: TradeOrderMilestone;
  label: string;
}> = [
  { value: 'payment_pending', label: 'Deposit Pending' },
  { value: 'vehicle_in_yard', label: 'In Yard / Pre-Export' },
  { value: 'shipment_booked', label: 'Loaded in Container' },
  { value: 'shipped', label: 'On the Water' },
  { value: 'arrived_port', label: 'Arrived at Port' },
  { value: 'completed', label: 'Completed' },
];

interface GridOrderRow {
  id: string;
  customerId: string; // '__new__' or user uid
  newClientName: string;
  year: string;
  make: string;
  model: string;
  chassisCode: string;
  stockCode: string;
  dealDate: string;
  portId: string;
  totalJpy: string;
  paidJpy: string;
  stage: TradeOrderMilestone;
  containerNumber: string;
  vesselName: string;
  etaDate: string;
}

function createBlankOrderRow(): GridOrderRow {
  return {
    id: `ordrow_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    customerId: '',
    newClientName: '',
    year: String(new Date().getFullYear() - 4),
    make: '',
    model: '',
    chassisCode: '',
    stockCode: '',
    dealDate: new Date().toISOString().slice(0, 10),
    portId: 'southampton-uk',
    totalJpy: '',
    paidJpy: '',
    stage: 'vehicle_in_yard',
    containerNumber: '',
    vesselName: '',
    etaDate: '',
  };
}

interface ManualOrdersGridModalProps {
  open: boolean;
  onClose: () => void;
  customers: UserProfile[];
  containers: ContainerShipment[];
  existingOrders: ExportOrder[];
  jpyRate: number;
  currentUser: UserProfile | null;
  currentRole: UserRole;
  onToast: (msg: string) => void;
}

export function ManualOrdersGridModal({
  open,
  onClose,
  customers,
  containers,
  existingOrders,
  jpyRate,
  currentUser,
  currentRole,
  onToast,
}: ManualOrdersGridModalProps) {
  const [rows, setRows] = useState<GridOrderRow[]>(() =>
    Array.from({ length: 5 }, () => createBlankOrderRow())
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useModalEscapeAndLock(open, () => {
    if (!saving) onClose();
  });

  if (!open) return null;

  const updateRow = <K extends keyof GridOrderRow>(
    id: string,
    key: K,
    value: GridOrderRow[K]
  ) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [key]: value } : r)));
  };

  const addRows = (count: number) => {
    setRows((prev) => [...prev, ...Array.from({ length: count }, () => createBlankOrderRow())]);
  };

  const removeRow = (id: string) => {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  };

  const activeRows = rows.filter(
    (r) =>
      r.make.trim() ||
      r.model.trim() ||
      r.chassisCode.trim() ||
      r.newClientName.trim() ||
      r.customerId
  );

  const totalBatchJpy = activeRows.reduce((s, r) => s + Math.max(0, Number(r.totalJpy) || 0), 0);
  const totalPaidJpy = activeRows.reduce((s, r) => s + Math.max(0, Number(r.paidJpy) || 0), 0);

  const handleSaveAll = async () => {
    setErrorMsg('');
    if (activeRows.length === 0) {
      setErrorMsg('Enter at least one vehicle / order row before saving.');
      return;
    }

    for (let i = 0; i < activeRows.length; i++) {
      const r = activeRows[i];
      if (!r.customerId && !r.newClientName.trim()) {
        setErrorMsg(`Row ${i + 1}: Select an existing client or enter a new client name.`);
        return;
      }
      if (!r.make.trim() && !r.model.trim()) {
        setErrorMsg(`Row ${i + 1}: Enter vehicle Make / Model.`);
        return;
      }
      if ((Number(r.totalJpy) || 0) <= 0) {
        setErrorMsg(`Row ${i + 1}: Total FOB/CIF Price (JPY) must be greater than 0.`);
        return;
      }
    }

    setSaving(true);
    try {
      // 1. Create any inline new clients cleanly (deduplicated by name)
      const newClientNamesMap = new Map<string, { name: string; portId: string }>();
      for (const r of activeRows) {
        if ((!r.customerId || r.customerId === '__new__') && r.newClientName.trim()) {
          const key = r.newClientName.trim().toLowerCase();
          if (!newClientNamesMap.has(key)) {
            newClientNamesMap.set(key, { name: r.newClientName.trim(), portId: r.portId });
          }
        }
      }

      const createdClientsByName = new Map<string, UserProfile>();
      if (newClientNamesMap.size > 0) {
        const clientInputs = Array.from(newClientNamesMap.values()).map((c, idx) => {
          const port = GLOBAL_PORTS.find((p) => p.id === c.portId) || GLOBAL_PORTS[0];
          return {
            fullName: c.name,
            companyName: c.name,
            accountType: 'dealer' as const,
            email: `${c.name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 16) || 'client'}${idx + 1}@manual.auziotraders.com`,
            phone: '',
            country: port.country,
            defaultPortId: port.id,
            assignedRepUid: currentUser?.uid || '',
            assignedRepName: currentUser?.displayName || 'Sales Desk',
            assignedRepEmail: currentUser?.email || '',
            verified: true,
            openingBalanceJpy: 0,
            jpyRate,
          };
        });
        const clientRes = await bulkCreateManualClients({
          clients: clientInputs,
          actorRole: currentRole,
          actorName: currentUser?.displayName || currentUser?.email || 'Staff',
        });
        for (const prof of clientRes.clients) {
          createdClientsByName.set(prof.displayName.toLowerCase(), prof);
        }
      }

      // 2. Build order payloads
      const safeRate = jpyRate > 0 ? jpyRate : 152;
      const payloads: HistoricalOrderCsvInput[] = activeRows.map((r) => {
        const matchedExisting = customers.find((c) => c.uid === r.customerId);
        const matchedCreated = r.newClientName.trim()
          ? createdClientsByName.get(r.newClientName.trim().toLowerCase())
          : undefined;
        const cust = matchedExisting || matchedCreated;
        const port = GLOBAL_PORTS.find((p) => p.id === r.portId) || GLOBAL_PORTS[0];
        const totalJpyNum = Math.max(0, Math.round(Number(r.totalJpy) || 0));
        const paidJpyNum = Math.max(0, Math.round(Number(r.paidJpy) || 0));
        const totalUsd = Math.round(totalJpyNum / safeRate);
        const paidUsd = Math.round(paidJpyNum / safeRate);
        const cleanContainer = r.containerNumber.trim().toUpperCase();
        const shippingMethod: ShippingMethod = cleanContainer ? 'container_40ft' : 'roro';
        const vehicleTitle = `${r.year.trim()} ${r.make.trim()} ${r.model.trim()}`.replace(/\s+/g, ' ').trim();

        return {
          customerId: cust?.uid || '',
          customerName: cust?.displayName || r.newClientName.trim() || 'Buyer',
          customerCompany: cust?.companyName || cust?.displayName || r.newClientName.trim() || 'Buyer',
          vehicleTitle,
          stockCode: r.stockCode.trim().toUpperCase(),
          chassisCode: r.chassisCode.trim().toUpperCase(),
          destinationPortId: port.id,
          destinationCountry: port.country,
          destinationPortName: `${port.name}, ${port.country}`,
          totalUsd,
          paidUsd,
          cnfPriceNative: totalJpyNum,
          paidAmountNative: paidJpyNum,
          containerNumber: cleanContainer,
          vesselName: r.vesselName.trim(),
          dealDate: r.dealDate || new Date().toISOString().slice(0, 10),
          etaDate: r.etaDate || '',
          shippingMethod,
          milestone: r.stage,
          currency: 'JPY',
          lockedExchangeRate: safeRate,
          assignedRepUid: currentUser?.uid || '',
          assignedRepName: currentUser?.displayName || currentUser?.email || 'Operations',
        };
      });

      const res = await bulkImportHistoricalOrders({
        rows: payloads,
        existingOrders,
        actorRole: currentRole,
        actorName: currentUser?.displayName || currentUser?.email || 'Staff',
        sourceLabel: 'Manual Multi-Row Entry',
      });

      onToast(
        `Saved ${res.importedCount} order(s)${createdClientsByName.size > 0 ? ` and ${createdClientsByName.size} new client(s)` : ''} to Firestore & synced Accounts.`
      );
      setRows(Array.from({ length: 5 }, () => createBlankOrderRow()));
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save multi-row orders.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Manual Multi-Row Order Entry"
        className="auzio-modal-in relative flex max-h-[90vh] w-full max-w-[1520px] flex-col rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 border border-slate-200 text-slate-700">
              <Table2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-[18px] font-bold text-[#0F172A]">
                Manual Multi-Row Order Entry
              </h2>
              <p className="text-[13px] text-[#64748B]">
                Enter 5–10+ existing vehicles, historical sales, or yard units into the grid below and click Save All Rows. Paid JPY amounts sync automatically to Accounts.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg p-2 text-[#64748B] hover:bg-[#E2E8F0]/60 hover:text-[#0F172A] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Editable Grid */}
        <div className="flex-1 overflow-auto p-4 sm:p-5">
          {errorMsg && (
            <div className="mb-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-[13px] font-medium text-[#DC2626]">
              {errorMsg}
            </div>
          )}

          <datalist id="existing-containers-datalist">
            {containers.map((c) => (
              <option key={c.id} value={c.containerNumber}>
                {c.containerNumber} — {c.vesselName || c.dischargePort}
              </option>
            ))}
          </datalist>

          <div className="rounded-xl border border-[#E2E8F0] overflow-x-auto">
            <table className="w-full min-w-[1400px] text-left border-collapse text-[12px]">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                <tr>
                  <th className="px-2 py-2.5 w-7 text-center">#</th>
                  <th className="px-1.5 py-2.5 w-48">Client / Dealer *</th>
                  <th className="px-1.5 py-2.5 w-20">Year</th>
                  <th className="px-1.5 py-2.5 w-28">Make *</th>
                  <th className="px-1.5 py-2.5 w-36">Model *</th>
                  <th className="px-1.5 py-2.5 w-32">Chassis / VIN</th>
                  <th className="px-1.5 py-2.5 w-24">Stock #</th>
                  <th className="px-1.5 py-2.5 w-32">Deal Date</th>
                  <th className="px-1.5 py-2.5 w-40">Dest. Port</th>
                  <th className="px-1.5 py-2.5 w-32 text-right">Total (JPY) *</th>
                  <th className="px-1.5 py-2.5 w-32 text-right">Paid (JPY)</th>
                  <th className="px-1.5 py-2.5 w-40">Shipment Stage</th>
                  <th className="px-1.5 py-2.5 w-32">Container #</th>
                  <th className="px-1.5 py-2.5 w-32">Vessel</th>
                  <th className="px-1.5 py-2.5 w-32">ETA</th>
                  <th className="px-1.5 py-2.5 w-9"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {rows.map((row, idx) => (
                  <tr key={row.id} className="hover:bg-[#F8FAFC]/60 align-top">
                    <td className="px-2 py-2.5 text-center font-semibold text-[#64748B] tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="px-1 py-2 space-y-1">
                      <select
                        value={row.customerId}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateRow(row.id, 'customerId', val);
                          const matched = customers.find((c) => c.uid === val);
                          if (matched?.defaultPortId) {
                            updateRow(row.id, 'portId', matched.defaultPortId);
                          }
                        }}
                        className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12px] text-[#0F172A]"
                      >
                        <option value="">Select client...</option>
                        <option value="__new__">+ New Client (type below)</option>
                        {customers.map((c) => (
                          <option key={c.uid} value={c.uid}>
                            {c.companyName || c.displayName}
                          </option>
                        ))}
                      </select>
                      {(row.customerId === '__new__' || (!row.customerId && row.newClientName)) && (
                        <input
                          type="text"
                          value={row.newClientName}
                          onChange={(e) => updateRow(row.id, 'newClientName', e.target.value)}
                          placeholder="Type new client name..."
                          className="h-8 w-full rounded-lg border border-[#DC2626]/40 bg-[#FEF2F2]/30 px-2 text-[12px] text-[#0F172A]"
                        />
                      )}
                    </td>
                    <td className="px-1 py-2">
                      <input
                        type="number"
                        min={1980}
                        max={2030}
                        value={row.year}
                        onChange={(e) => updateRow(row.id, 'year', e.target.value)}
                        className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12px] tabular-nums text-[#0F172A]"
                      />
                    </td>
                    <td className="px-1 py-2">
                      <input
                        type="text"
                        value={row.make}
                        onChange={(e) => updateRow(row.id, 'make', e.target.value)}
                        placeholder="Toyota"
                        className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12px] text-[#0F172A]"
                      />
                    </td>
                    <td className="px-1 py-2">
                      <input
                        type="text"
                        value={row.model}
                        onChange={(e) => updateRow(row.id, 'model', e.target.value)}
                        placeholder="Prius Hybrid"
                        className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12px] text-[#0F172A]"
                      />
                    </td>
                    <td className="px-1 py-2">
                      <input
                        type="text"
                        value={row.chassisCode}
                        onChange={(e) => updateRow(row.id, 'chassisCode', e.target.value.toUpperCase())}
                        placeholder="ZVW51-12345"
                        className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 font-mono text-[12px] text-[#0F172A]"
                      />
                    </td>
                    <td className="px-1 py-2">
                      <input
                        type="text"
                        value={row.stockCode}
                        onChange={(e) => updateRow(row.id, 'stockCode', e.target.value.toUpperCase())}
                        placeholder="AUZ-001"
                        className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 font-mono text-[12px] text-[#0F172A]"
                      />
                    </td>
                    <td className="px-1 py-2">
                      <input
                        type="date"
                        value={row.dealDate}
                        onChange={(e) => updateRow(row.id, 'dealDate', e.target.value)}
                        className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-white px-1.5 text-[12px] text-[#0F172A]"
                      />
                    </td>
                    <td className="px-1 py-2">
                      <select
                        value={row.portId}
                        onChange={(e) => updateRow(row.id, 'portId', e.target.value)}
                        className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-white px-1.5 text-[12px] text-[#0F172A]"
                      >
                        {GLOBAL_PORTS.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}, {p.country}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-1 py-2">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={row.totalJpy}
                        onChange={(e) => updateRow(row.id, 'totalJpy', e.target.value)}
                        placeholder="1850000"
                        className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 text-right tabular-nums text-[12px] text-[#0F172A]"
                      />
                    </td>
                    <td className="px-1 py-2">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={row.paidJpy}
                        onChange={(e) => updateRow(row.id, 'paidJpy', e.target.value)}
                        placeholder="0"
                        className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 text-right tabular-nums text-[12px] text-[#16A34A]"
                      />
                    </td>
                    <td className="px-1 py-2">
                      <select
                        value={row.stage}
                        onChange={(e) =>
                          updateRow(row.id, 'stage', e.target.value as TradeOrderMilestone)
                        }
                        className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-white px-1.5 text-[12px] text-[#0F172A]"
                      >
                        {MANUAL_ORDER_STAGE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-1 py-2">
                      <input
                        type="text"
                        list="existing-containers-datalist"
                        value={row.containerNumber}
                        onChange={(e) =>
                          updateRow(row.id, 'containerNumber', e.target.value.toUpperCase())
                        }
                        placeholder="MSKU..."
                        className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 font-mono text-[12px] text-[#0F172A]"
                      />
                    </td>
                    <td className="px-1 py-2">
                      <input
                        type="text"
                        value={row.vesselName}
                        onChange={(e) => updateRow(row.id, 'vesselName', e.target.value)}
                        placeholder="NYK / ONE..."
                        className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-white px-2 text-[12px] text-[#0F172A]"
                      />
                    </td>
                    <td className="px-1 py-2">
                      <input
                        type="date"
                        value={row.etaDate}
                        onChange={(e) => updateRow(row.id, 'etaDate', e.target.value)}
                        className="h-8 w-full rounded-lg border border-[#E2E8F0] bg-white px-1.5 text-[12px] text-[#0F172A]"
                      />
                    </td>
                    <td className="px-1 py-2 text-center">
                      <button
                        type="button"
                        onClick={() => removeRow(row.id)}
                        title="Remove row"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#FEF2F2] hover:text-[#DC2626] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => addRows(1)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[12px] font-semibold text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add Row
              </button>
              <button
                type="button"
                onClick={() => addRows(5)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 text-[12px] font-semibold text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Add 5 Rows
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[12px] text-[#64748B] tabular-nums">
              <span>
                Ready rows: <strong className="text-[#0F172A]">{activeRows.length}</strong>
              </span>
              <span>
                Total: <strong className="text-[#0F172A]">¥{totalBatchJpy.toLocaleString()}</strong>
              </span>
              <span>
                Paid: <strong className="text-[#16A34A]">¥{totalPaidJpy.toLocaleString()}</strong>
              </span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-6 py-4">
          <div className="text-[12px] text-[#64748B]">
            Converted at live FX rate (1 USD = ¥{jpyRate.toFixed(1)}). Blank rows are ignored automatically.
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="auzio-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || activeRows.length === 0}
              onClick={() => void handleSaveAll()}
              className="auzio-btn-primary"
            >
              <CheckCircle2 className="h-4 w-4" />
              {saving
                ? 'Saving All Rows...'
                : `Save All Rows (${activeRows.length})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
