import { BarChart3, DatabaseBackup, Download, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { canExportCsv, canRunBackups, canViewCompanyProfit } from '../../data/permissions';
import { exportFullOwnerBackupJson } from '../../services/enterpriseService';
import { downloadCsvFile, formatUsdInCurrency } from '../../utils/formatters';
import type {
  ContainerShipment,
  CurrencyCode,
  ExportOrder,
  FinanceRecord,
  HrEmployee,
  UserProfile,
  UserRole,
  Vehicle,
  VehicleInternalCost,
} from '../../types/portal';

interface ReportsPanelProps {
  vehicles: Vehicle[];
  vehicleInternalCosts: Record<string, VehicleInternalCost>;
  orders: ExportOrder[];
  containers: ContainerShipment[];
  financeRecords: FinanceRecord[];
  employees: HrEmployee[];
  currency: CurrencyCode;
  rates: Record<string, number>;
  currentUser: UserProfile | null;
  currentRole: UserRole;
  onToast: (msg: string) => void;
}

export function ReportsPanel({
  vehicles,
  vehicleInternalCosts,
  orders,
  containers,
  financeRecords,
  employees,
  currency,
  rates,
  currentUser,
  currentRole,
  onToast,
}: ReportsPanelProps) {
  const [periodDays, setPeriodDays] = useState<number>(30);
  const [backingUp, setBackingUp] = useState(false);

  const isRepOnly = currentRole === 'sales';
  const showCompanyFinance = canViewCompanyProfit(currentRole, currentUser);
  const allowCsv = canExportCsv(currentRole);
  const allowBackup = canRunBackups(currentRole);

  const scopedOrders = useMemo(() => {
    const active = orders.filter((o) => !o.archived);
    if (isRepOnly && currentUser) {
      return active.filter((o) => o.assignedRepUid === currentUser.uid);
    }
    return active;
  }, [orders, isRepOnly, currentUser]);

  // Inventory Valuation strictly based on ACTUAL COST PRICE of owned physical stock (excluding unowned auction lots)
  const ownedPhysicalStock = useMemo(
    () =>
      vehicles.filter(
        (v) =>
          !v.archived &&
          v.listingType === 'auzio_stock' &&
          (v.status === 'available' || v.status === 'reserved')
      ),
    [vehicles]
  );

  const inventoryCostValuationUsd = useMemo(
    () =>
      ownedPhysicalStock.reduce((sum, v) => {
        const cost = vehicleInternalCosts[v.id]?.costPriceUsd || 0;
        return sum + cost;
      }, 0),
    [ownedPhysicalStock, vehicleInternalCosts]
  );

  // Port distribution chart
  const portChartData = useMemo(() => {
    const counts: Record<string, { port: string; orders: number; revenueUsd: number }> = {};
    for (const o of scopedOrders) {
      const key = (o.destinationPortName || 'Other').split(',')[0];
      if (!counts[key]) counts[key] = { port: key, orders: 0, revenueUsd: 0 };
      counts[key].orders += 1;
      counts[key].revenueUsd += o.totalCifUsd || 0;
    }
    return Object.values(counts).sort((a, b) => b.orders - a.orders).slice(0, 8);
  }, [scopedOrders]);

  // Rep Leaderboard
  const repPerformance = useMemo(() => {
    const map: Record<string, { rep: string; orders: number; delivered: number; revenueUsd: number }> = {};
    for (const o of scopedOrders) {
      const name = o.assignedRepName || 'Unassigned';
      if (!map[name]) map[name] = { rep: name, orders: 0, delivered: 0, revenueUsd: 0 };
      map[name].orders++;
      if (o.milestone === 'completed') map[name].delivered++;
      map[name].revenueUsd += o.totalCifUsd || 0;
    }
    return Object.values(map).sort((a, b) => b.revenueUsd - a.revenueUsd);
  }, [scopedOrders]);

  const totalRevenueUsd = scopedOrders.reduce((s, o) => s + (o.totalCifUsd || 0), 0);
  const deliveredCount = scopedOrders.filter((o) => o.milestone === 'completed').length;
  const delayedContainers = containers.filter(
    (c) => c.originalEtaDate && c.etaDate && c.etaDate > c.originalEtaDate
  ).length;
  const totalVerifiedCollected = financeRecords
    .filter((f) => f.type === 'payment' && f.reconciled && f.status !== 'reversed')
    .reduce((s, f) => s + f.amountUsd, 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold text-[#111827]">
            {isRepOnly ? 'My Performance Report' : 'Business Reports & Analytics'}
          </h1>
          <p className="text-[14px] text-[#6B7280]">
            {isRepOnly
              ? 'Real-time summary of your assigned orders, deliveries, and sales volume.'
              : 'Live operational, financial, cost-based inventory valuation, and UK corridor analytics.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={periodDays}
            onChange={(e) => setPeriodDays(Number(e.target.value))}
            className="auzio-input w-auto"
          >
            <option value={30}>Last 30 Days</option>
            <option value={90}>Last 90 Days</option>
            <option value={365}>Last 12 Months</option>
          </select>
          {allowCsv && (
            <>
              <button
                type="button"
                onClick={() =>
                  downloadCsvFile(
                    `auzio-report-${new Date().toISOString().slice(0, 10)}.csv`,
                    ['Order #', 'Customer', 'Vehicle', 'Port', 'Rep', 'Total USD', 'Stage'],
                    scopedOrders.map((o) => [
                      o.orderNumber,
                      o.customerCompany || o.customerName,
                      o.vehicleTitle,
                      o.destinationPortName,
                      o.assignedRepName || '',
                      o.totalCifUsd,
                      o.milestone,
                    ])
                  )
                }
                className="auzio-btn-secondary"
              >
                <Download className="h-4 w-4" /> Export CSV
              </button>
              <button type="button" onClick={() => window.print()} className="auzio-btn-secondary">
                <Printer className="h-4 w-4" /> Print PDF
              </button>
            </>
          )}
          {allowBackup && (
            <button
              type="button"
              disabled={backingUp}
              onClick={async () => {
                setBackingUp(true);
                try {
                  await exportFullOwnerBackupJson(
                    currentRole,
                    currentUser?.displayName || currentUser?.email || 'Owner'
                  );
                  onToast('Full JSON backup downloaded and recorded in Audit Log');
                } finally {
                  setBackingUp(false);
                }
              }}
              className="auzio-btn-primary"
            >
              <DatabaseBackup className="h-4 w-4" /> {backingUp ? 'Exporting...' : 'Owner JSON Backup'}
            </button>
          )}
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="auzio-card p-5">
          <div className="text-[12px] font-medium text-[#6B7280]">
            {isRepOnly ? 'My Orders' : 'Total Orders'}
          </div>
          <div className="mt-1 text-[24px] font-bold text-[#111827] tabular-nums">
            {scopedOrders.length}
          </div>
          <div className="text-[12px] text-[#16A34A]">{deliveredCount} delivered</div>
        </div>
        <div className="auzio-card p-5">
          <div className="text-[12px] font-medium text-[#6B7280]">
            {isRepOnly ? 'My Sales Volume' : 'Order Pipeline Value'}
          </div>
          <div className="mt-1 text-[24px] font-bold text-[#111827] tabular-nums">
            {formatUsdInCurrency(totalRevenueUsd, currency, rates)}
          </div>
        </div>
        {showCompanyFinance && (
          <>
            <div className="auzio-card p-5">
              <div className="text-[12px] font-medium text-[#6B7280]">
                Owned Inventory Cost Valuation
              </div>
              <div className="mt-1 text-[24px] font-bold text-[#0B1B33] tabular-nums">
                {formatUsdInCurrency(inventoryCostValuationUsd, currency, rates)}
              </div>
              <div className="text-[12px] text-[#6B7280]">
                {ownedPhysicalStock.length} owned physical unit(s) (excludes unowned auction lots)
              </div>
            </div>
            <div className="auzio-card p-5">
              <div className="text-[12px] font-medium text-[#6B7280]">Verified Cash Collected</div>
              <div className="mt-1 text-[24px] font-bold text-[#16A34A] tabular-nums">
                {formatUsdInCurrency(totalVerifiedCollected, currency, rates)}
              </div>
              <div className="text-[12px] text-[#6B7280]">
                {containers.length} containers ({delayedContainers} delayed)
              </div>
            </div>
          </>
        )}
      </div>

      {/* Charts + Rep Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="auzio-card p-6">
          <div className="flex items-center gap-2 mb-4">
            <BarChart3 className="h-5 w-5 text-[#0B1B33]" />
            <h3 className="text-[16px] font-semibold text-[#111827]">Orders by Destination Port</h3>
          </div>
          {portChartData.length === 0 ? (
            <p className="py-10 text-center text-[14px] text-[#6B7280]">No order port data yet.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={portChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                  <XAxis dataKey="port" tick={{ fontSize: 12, fill: '#6B7280' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#6B7280' }} />
                  <Tooltip />
                  <Bar dataKey="orders" fill="#0B1B33" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="auzio-card p-6">
          <h3 className="text-[16px] font-semibold text-[#111827] mb-4">
            {isRepOnly ? 'My Delivery Summary' : 'Sales Rep Performance'}
          </h3>
          {repPerformance.length === 0 ? (
            <p className="py-10 text-center text-[14px] text-[#6B7280]">No sales records yet.</p>
          ) : (
            <table className="w-full text-left border-collapse text-[14px]">
              <thead className="border-b border-[#E5E7EB] text-[12px] text-[#6B7280]">
                <tr>
                  <th className="py-2">Rep</th>
                  <th className="py-2 text-right">Orders</th>
                  <th className="py-2 text-right">Delivered</th>
                  <th className="py-2 text-right">Volume</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {repPerformance.map((r) => (
                  <tr key={r.rep}>
                    <td className="py-2.5 font-medium text-[#111827]">{r.rep}</td>
                    <td className="py-2.5 text-right tabular-nums">{r.orders}</td>
                    <td className="py-2.5 text-right text-[#16A34A] tabular-nums">{r.delivered}</td>
                    <td className="py-2.5 text-right font-semibold tabular-nums">
                      {formatUsdInCurrency(r.revenueUsd, currency, rates)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!isRepOnly && (
            <div className="mt-4 pt-3 border-t border-[#E5E7EB] text-[12px] text-[#6B7280]">
              Active Staff Roster: {employees.filter((e) => e.status === 'active' && !e.archived).length} active employee(s).
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
