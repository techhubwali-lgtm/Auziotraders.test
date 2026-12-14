import {
  CheckCircle2,
  Download,
  FileText,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { uploadFileAsset } from '../../lib/firebase';
import { saveFinanceRecord } from '../../services/firestoreService';
import {
  approveOwnerExpense,
  createFinanceReversalEntry,
  generateNextInvoiceNumber,
  permanentlyDeleteFinanceRecord,
  updateFinanceRecordDetails,
  verifyFinancePayment,
} from '../../services/enterpriseService';
import { isOwnerRole, isSuperAdminRole } from '../../data/permissions';
import {
  ConfirmModal,
  EmptyState,
  FieldError,
  PaginationBar,
  SlideDrawer,
  StatusBadge,
} from '../ui/DesignSystem';
import {
  downloadCsvFile,
  formatDate,
  formatUsdInCurrency,
  parseCsvText,
} from '../../utils/formatters';
import type {
  CompanySettings,
  ContainerShipment,
  CurrencyCode,
  ExportOrder,
  FinanceRecord,
  FinanceRecordStatus,
  FinanceRecordType,
  UserProfile,
  UserRole,
  VehicleInternalCost,
} from '../../types/portal';

interface AccountsFinancePanelProps {
  financeRecords: FinanceRecord[];
  orders: ExportOrder[];
  containers?: ContainerShipment[];
  vehicleInternalCosts?: Record<string, VehicleInternalCost>;
  companySettings?: CompanySettings;
  currency: CurrencyCode;
  rates: Record<string, number>;
  currentUser: UserProfile | null;
  currentRole: UserRole;
  canEdit: boolean;
  canApprove?: boolean;
  canExport?: boolean;
  onToast: (msg: string) => void;
}

const PAGE_SIZE = 25;

export function AccountsFinancePanel({
  financeRecords,
  orders,
  containers = [],
  vehicleInternalCosts = {},
  companySettings,
  currency,
  rates,
  currentUser,
  currentRole,
  canEdit,
  canExport = true,
  onToast,
}: AccountsFinancePanelProps) {
  const [activeTab, setActiveTab] = useState<'ledger' | 'profit' | 'overdue' | 'reconcile'>('ledger');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | FinanceRecordType>('ALL');
  const [page, setPage] = useState(1);

  // Drawer for 3 primary buttons: New Invoice / Record Payment / Add Expense
  const [drawerMode, setDrawerMode] = useState<'invoice' | 'payment' | 'expense' | null>(null);
  const [invoiceKind, setInvoiceKind] = useState<'proforma' | 'commercial'>('proforma');
  const [orderId, setOrderId] = useState('');
  const [counterpartyName, setCounterpartyName] = useState('');
  const [category, setCategory] = useState('');
  const [nativeAmount, setNativeAmount] = useState<number>(0);
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(
    new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)
  );
  const [notes, setNotes] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Reversal modal (never delete money entries)
  const [reversalTarget, setReversalTarget] = useState<FinanceRecord | null>(null);
  const [reversalReason, setReversalReason] = useState('');

  // Printable invoice modal/drawer
  const [printInvoice, setPrintInvoice] = useState<FinanceRecord | null>(null);

  // Super Admin Edit & Delete state
  const [editingRecord, setEditingRecord] = useState<FinanceRecord | null>(null);
  const [editForm, setEditForm] = useState({
    type: 'invoice' as FinanceRecordType,
    referenceCode: '',
    counterpartyName: '',
    category: '',
    amountJpy: 0,
    currency: 'JPY' as CurrencyCode,
    status: 'pending' as FinanceRecordStatus,
    transactionDate: '',
    dueDate: '',
    notes: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingRecord, setDeletingRecord] = useState<FinanceRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const isOwner = isOwnerRole(currentRole);
  const isSuperAdmin = isSuperAdminRole(currentRole, currentUser);
  const approvalThreshold = companySettings?.approvalThresholdUsd ?? 5000;
  const jpyRate = rates.JPY && rates.JPY > 0 ? rates.JPY : 152;
  const fmtJpy = (usd: number) => formatUsdInCurrency(usd, 'JPY', rates);
  const fmtRecordJpy = (r: FinanceRecord) =>
    r.currency === 'JPY' && typeof r.nativeAmount === 'number' && r.nativeAmount > 0
      ? `¥${Math.round(r.nativeAmount).toLocaleString()}`
      : fmtJpy(r.amountUsd);
  const activeRecords = useMemo(
    () => financeRecords.filter((f) => !f.archived),
    [financeRecords]
  );

  // KPIs
  const metrics = useMemo(() => {
    let invoiced = 0;
    let verifiedReceived = 0;
    let pendingPayments = 0;
    let expenses = 0;
    for (const r of activeRecords) {
      if (r.status === 'reversed') continue;
      if (r.type === 'invoice') invoiced += r.amountUsd;
      else if (r.type === 'payment') {
        if (r.reconciled) verifiedReceived += r.amountUsd;
        else pendingPayments += r.amountUsd;
      } else if (r.type === 'expense') expenses += r.amountUsd;
      else if (r.type === 'reversal') verifiedReceived += r.amountUsd;
    }
    return {
      invoiced,
      verifiedReceived,
      pendingPayments,
      expenses,
      receivables: Math.max(0, invoiced - verifiedReceived),
      netCashflow: verifiedReceived - expenses,
    };
  }, [activeRecords]);

  // Filtered ledger
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeRecords.filter((r) => {
      if (typeFilter !== 'ALL' && r.type !== typeFilter) return false;
      if (!q) return true;
      return (
        r.referenceCode.toLowerCase().includes(q) ||
        r.counterpartyName.toLowerCase().includes(q) ||
        r.orderNumber.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
      );
    });
  }, [activeRecords, typeFilter, search]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page]
  );

  // Profit per car / order
  const orderProfits = useMemo(() => {
    return orders
      .filter((o) => !o.archived)
      .map((o) => {
        const internal = o.vehicleId ? vehicleInternalCosts[o.vehicleId] : undefined;
        const costCar = internal
          ? (internal.costPriceUsd || 0) +
            (internal.auctionFeeUsd || 0) +
            (internal.inlandTransportUsd || 0) +
            (internal.repairCostUsd || 0)
          : o.costPriceUsd || 0;
        const linkedExpenses = activeRecords
          .filter((f) => f.type === 'expense' && f.orderId === o.id && f.status !== 'reversed')
          .reduce((s, f) => s + f.amountUsd, 0);
        const verifiedPaid = activeRecords
          .filter(
            (f) => f.type === 'payment' && f.orderId === o.id && f.reconciled && f.status !== 'reversed'
          )
          .reduce((s, f) => s + f.amountUsd, 0);
        const totalCost = costCar + linkedExpenses;
        const grossProfit = (o.totalCifUsd || 0) - totalCost;
        return {
          order: o,
          revenueUsd: o.totalCifUsd || 0,
          verifiedPaidUsd: verifiedPaid,
          costUsd: totalCost,
          profitUsd: grossProfit,
        };
      });
  }, [orders, vehicleInternalCosts, activeRecords]);

  // Overdue aging 30 / 60 / 90 days
  const overdueRows = useMemo(() => {
    const now = Date.now();
    return orders
      .filter((o) => !o.archived)
      .map((o) => {
        const paid = activeRecords
          .filter(
            (f) => f.type === 'payment' && f.orderId === o.id && f.reconciled && f.status !== 'reversed'
          )
          .reduce((s, f) => s + f.amountUsd, 0);
        const balanceUsd = Math.max(0, (o.totalCifUsd || 0) - paid);
        const inv = activeRecords.find((f) => f.type === 'invoice' && f.orderId === o.id);
        const refDate = inv?.dueDate || inv?.transactionDate || new Date().toISOString().slice(0, 10);
        const daysPast = Math.max(0, Math.floor((now - Date.parse(refDate)) / 86400000));
        const bucket =
          daysPast > 90 ? '90+ days' : daysPast > 60 ? '61–90 days' : daysPast > 30 ? '31–60 days' : '0–30 days';
        return { order: o, paid, balanceUsd, daysPast, bucket };
      })
      .filter((r) => r.balanceUsd > 0);
  }, [orders, activeRecords]);

  const openNewEntry = (mode: 'invoice' | 'payment' | 'expense') => {
    setDrawerMode(mode);
    setOrderId('');
    setCounterpartyName('');
    setCategory(
      mode === 'invoice'
        ? 'Vehicle Export Invoice'
        : mode === 'payment'
          ? 'Bank Transfer (TT)'
          : 'Auction / Shipping / Supplier Expense'
    );
    setNativeAmount(0);
    setTxDate(new Date().toISOString().slice(0, 10));
    setNotes('');
    setProofFile(null);
    setFormErrors({});
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!drawerMode) return;
    const errs: Record<string, string> = {};
    if (!counterpartyName.trim()) errs.counterparty = 'Counterparty / customer name is required.';
    if (!Number.isFinite(nativeAmount) || nativeAmount <= 0) errs.amount = 'Enter a valid JPY amount > 0.';
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const rateToUsd = jpyRate;
    const amountUsd = Math.round(nativeAmount / rateToUsd);
    const linkedOrder = orders.find((o) => o.id === orderId);

    setSaving(true);
    try {
      let proofFileUrl = '';
      let proofFileName = '';
      if (proofFile) {
        const up = await uploadFileAsset('accounts/proofs', proofFile);
        proofFileUrl = up.url;
        proofFileName = up.fileName;
      }

      const refCode =
        drawerMode === 'invoice'
          ? generateNextInvoiceNumber(companySettings?.invoicePrefix || 'AUZ-INV', activeRecords)
          : drawerMode === 'payment'
            ? `PAY-${Date.now().toString().slice(-6)}`
            : `EXP-${Date.now().toString().slice(-6)}`;

      const needsOwnerApproval = drawerMode === 'expense' && amountUsd >= approvalThreshold && !isOwner;

      await saveFinanceRecord({
        type: drawerMode,
        invoiceKind: drawerMode === 'invoice' ? invoiceKind : undefined,
        referenceCode: refCode,
        orderId: linkedOrder?.id || '',
        orderNumber: linkedOrder?.orderNumber || '',
        counterpartyName: counterpartyName.trim(),
        category: category.trim() || drawerMode,
        amountUsd,
        nativeAmount: Math.round(nativeAmount),
        lockedExchangeRate: rateToUsd,
        currency: 'JPY',
        status: needsOwnerApproval
          ? 'awaiting_approval'
          : drawerMode === 'payment'
            ? 'pending'
            : drawerMode === 'expense'
              ? 'paid'
              : 'pending',
        reconciled: false,
        proofFileUrl,
        proofFileName,
        dueDate: drawerMode === 'invoice' ? dueDate : undefined,
        transactionDate: txDate,
        notes: notes.trim(),
        createdByUid: currentUser?.uid || '',
        createdByName: currentUser?.displayName || currentUser?.email || 'Finance',
      });

      onToast(
        needsOwnerApproval
          ? `Expense ${refCode} exceeds $${approvalThreshold.toLocaleString()} threshold — queued for Owner approval`
          : `Saved ${drawerMode} ${refCode}`
      );
      setDrawerMode(null);
    } finally {
      setSaving(false);
    }
  };

  const handleBankCsvImport = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const rows = parseCsvText(text);
    let imported = 0;
    for (const r of rows.slice(0, 100)) {
      const amount = Number(r['amount_usd'] || r['amount'] || 0);
      if (!amount) continue;
      const party = r['counterparty'] || r['description'] || r['name'] || 'Opening Balance / Bank Entry';
      await saveFinanceRecord({
        type: amount >= 0 ? 'payment' : 'expense',
        referenceCode: r['reference'] || `BNK-${Date.now().toString().slice(-5)}-${imported}`,
        orderId: '',
        orderNumber: r['order_number'] || '',
        counterpartyName: party,
        category: r['category'] || 'Bank Import / Opening Balance',
        amountUsd: Math.abs(Math.round(amount)),
        currency: (r['currency'] as CurrencyCode) || 'GBP',
        status: 'pending',
        reconciled: false,
        transactionDate: r['date'] || new Date().toISOString().slice(0, 10),
        notes: 'Imported via Bank / Opening Balance CSV',
        createdByUid: currentUser?.uid || '',
        createdByName: currentUser?.displayName || 'Finance',
      });
      imported++;
    }
    onToast(`Imported ${imported} bank / opening balance entry(s)`);
  };

  return (
    <div className="space-y-6">
      {/* Header + 3 Primary Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-bold text-[#111827]">Accounts & Finance</h1>
          <p className="text-[14px] text-[#6B7280]">
            Invoices, SWIFT payment verification, supplier expenses, profit analysis, and immutable reversals.
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => openNewEntry('invoice')} className="auzio-btn-primary">
              <Plus className="h-4 w-4" /> New Invoice
            </button>
            <button type="button" onClick={() => openNewEntry('payment')} className="auzio-btn-secondary">
              <Plus className="h-4 w-4" /> Record Payment
            </button>
            <button type="button" onClick={() => openNewEntry('expense')} className="auzio-btn-secondary">
              <Plus className="h-4 w-4" /> Add Expense
            </button>
          </div>
        )}
      </div>

      {/* KPI Strip (Standardized in JPY ¥) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="auzio-card p-5">
          <div className="text-[12px] font-medium text-[#6B7280]">Total Invoiced (JPY ¥)</div>
          <div className="mt-1 text-[24px] font-bold text-[#111827] tabular-nums">
            {fmtJpy(metrics.invoiced)}
          </div>
        </div>
        <div className="auzio-card p-5">
          <div className="text-[12px] font-medium text-[#6B7280]">Verified Received (JPY ¥)</div>
          <div className="mt-1 text-[24px] font-bold text-[#16A34A] tabular-nums">
            {fmtJpy(metrics.verifiedReceived)}
          </div>
          {metrics.pendingPayments > 0 && (
            <div className="mt-1 text-[12px] text-[#D97706] tabular-nums">
              {fmtJpy(metrics.pendingPayments)} awaiting verification
            </div>
          )}
        </div>
        <div className="auzio-card p-5">
          <div className="text-[12px] font-medium text-[#6B7280]">Receivables Due (JPY ¥)</div>
          <div className="mt-1 text-[24px] font-bold text-[#D97706] tabular-nums">
            {fmtJpy(metrics.receivables)}
          </div>
        </div>
        <div className="auzio-card p-5">
          <div className="text-[12px] font-medium text-[#6B7280]">Net Cashflow (JPY ¥)</div>
          <div
            className={`mt-1 text-[24px] font-bold tabular-nums ${
              metrics.netCashflow >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
            }`}
          >
            {fmtJpy(metrics.netCashflow)}
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB]">
        <div className="flex gap-1 overflow-x-auto">
          {(
            [
              ['ledger', 'Ledger'],
              ['profit', 'Profit Breakdown'],
              ['overdue', `Overdue 30/60/90 (${overdueRows.length})`],
              ['reconcile', 'Bank Match & Opening Balances'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`px-4 py-2.5 text-[14px] font-semibold border-b-2 transition-colors whitespace-nowrap ${
                activeTab === id
                  ? 'border-[#C8102E] text-[#C8102E]'
                  : 'border-transparent text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {canExport && (
          <button
            type="button"
            onClick={() =>
              downloadCsvFile(
                `auzio-accounts-${new Date().toISOString().slice(0, 10)}.csv`,
                ['Reference', 'Type', 'Order', 'Counterparty', 'Category', 'Amount USD', 'Currency', 'Status', 'Date'],
                activeRecords.map((r) => [
                  r.referenceCode,
                  r.type,
                  r.orderNumber,
                  r.counterpartyName,
                  r.category,
                  r.amountUsd,
                  r.currency,
                  r.status,
                  r.transactionDate,
                ])
              )
            }
            className="auzio-btn-secondary h-9 text-[12px] mb-1"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
        )}
      </div>

      {/* TAB 1: LEDGER */}
      {activeTab === 'ledger' && (
        <div className="space-y-4">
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
                placeholder="Search reference, order #, customer, supplier..."
                className="auzio-input pl-9"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value as 'ALL' | FinanceRecordType);
                setPage(1);
              }}
              className="auzio-input w-auto min-w-[160px]"
            >
              <option value="ALL">All Entries ({activeRecords.length})</option>
              <option value="invoice">Invoices</option>
              <option value="payment">Payments</option>
              <option value="expense">Expenses</option>
              <option value="reversal">Reversals</option>
            </select>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-6 w-6" />}
              title="No ledger entries yet"
              description="Invoices generate automatically when orders are created, or use the buttons above to record a payment or expense."
            />
          ) : (
            <div className="auzio-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-[#F7F8FA] border-b border-[#E5E7EB]">
                    <tr className="text-[12px] font-semibold text-[#6B7280]">
                      <th className="px-4 py-3">Reference</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Counterparty / Order</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB] text-[14px]">
                    {paged.map((r) => (
                      <tr key={r.id} className="hover:bg-[#F7F8FA]">
                        <td className="px-4 py-3.5 font-semibold text-[#0B1B33] tabular-nums">
                          {r.referenceCode}
                        </td>
                        <td className="px-4 py-3.5 capitalize">{r.type}</td>
                        <td className="px-4 py-3.5">
                          <div className="font-medium text-[#111827]">{r.counterpartyName}</div>
                          <div className="text-[12px] text-[#6B7280]">
                            {r.orderNumber ? `${r.orderNumber} · ` : ''}
                            {r.category}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold tabular-nums whitespace-nowrap">
                          {fmtRecordJpy(r)}
                        </td>
                        <td className="px-4 py-3.5 text-[#6B7280] tabular-nums whitespace-nowrap">
                          {formatDate(r.transactionDate)}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge
                            tone={
                              r.status === 'reconciled' || r.status === 'paid'
                                ? 'green'
                                : r.status === 'awaiting_approval' || r.status === 'pending'
                                  ? 'amber'
                                  : 'red'
                            }
                          >
                            {r.status.replace(/_/g, ' ')}
                          </StatusBadge>
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {r.type === 'invoice' && (
                              <button
                                type="button"
                                onClick={() => setPrintInvoice(r)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 text-[12px] font-medium text-[#111827] hover:bg-[#F7F8FA]"
                              >
                                <Printer className="h-3.5 w-3.5" /> PDF
                              </button>
                            )}
                            {canEdit && r.type === 'payment' && !r.reconciled && r.status !== 'reversed' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const ord = orders.find((o) => o.id === r.orderId);
                                  await verifyFinancePayment({
                                    record: r,
                                    order: ord,
                                    allFinanceForOrder: activeRecords.filter((x) => x.orderId === r.orderId),
                                    actorRole: currentRole,
                                    actorName: currentUser?.displayName || 'Finance',
                                  });
                                  onToast(`Verified payment ${r.referenceCode}`);
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#16A34A] px-2.5 text-[12px] font-semibold text-white hover:bg-[#15803D]"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Verify
                              </button>
                            )}
                            {isOwner && r.status === 'awaiting_approval' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await approveOwnerExpense({
                                    record: r,
                                    actorRole: currentRole,
                                    actorName: currentUser?.displayName || 'Owner',
                                  });
                                  onToast(`Approved expense ${r.referenceCode}`);
                                }}
                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0B1B33] px-2.5 text-[12px] font-semibold text-white"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" /> Approve
                              </button>
                            )}
                            {canEdit && r.type !== 'reversal' && r.status !== 'reversed' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReversalTarget(r);
                                  setReversalReason('');
                                }}
                                title="Reverse entry"
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#FCA5A5] bg-white px-2 text-[12px] font-medium text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                              >
                                <RotateCcw className="h-3.5 w-3.5" /> Reverse
                              </button>
                            )}
                            {isSuperAdmin && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRecord(r);
                                    const initJpy =
                                      r.currency === 'JPY' && typeof r.nativeAmount === 'number' && r.nativeAmount > 0
                                        ? Math.round(r.nativeAmount)
                                        : Math.round((r.amountUsd || 0) * jpyRate);
                                    setEditForm({
                                      type: r.type,
                                      referenceCode: r.referenceCode,
                                      counterpartyName: r.counterpartyName,
                                      category: r.category,
                                      amountJpy: initJpy,
                                      currency: 'JPY',
                                      status: r.status,
                                      transactionDate: r.transactionDate || '',
                                      dueDate: r.dueDate || '',
                                      notes: r.notes || '',
                                    });
                                  }}
                                  title={`Edit ${r.referenceCode}`}
                                  aria-label={`Edit ${r.referenceCode}`}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeletingRecord(r)}
                                  title={`Delete ${r.referenceCode} permanently`}
                                  aria-label={`Delete ${r.referenceCode}`}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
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
        </div>
      )}

      {/* TAB 2: PROFIT BREAKDOWN */}
      {activeTab === 'profit' && (
        <div className="space-y-4">
          <div className="auzio-card overflow-hidden">
            <div className="border-b border-[#E5E7EB] px-6 py-4">
              <h3 className="text-[16px] font-semibold text-[#111827]">
                Profit Breakdown per Order / Vehicle ({orderProfits.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-[#F7F8FA] border-b border-[#E5E7EB] text-[12px] font-semibold text-[#6B7280]">
                  <tr>
                    <th className="px-4 py-3">Order / Car</th>
                    <th className="px-4 py-3">Sales Rep</th>
                    <th className="px-4 py-3 text-right">Order Revenue</th>
                    <th className="px-4 py-3 text-right">Verified Paid</th>
                    <th className="px-4 py-3 text-right">Total Cost + Freight</th>
                    <th className="px-4 py-3 text-right">Gross Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB] text-[14px]">
                  {orderProfits.map((row) => (
                    <tr key={row.order.id}>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#0B1B33]">{row.order.orderNumber}</div>
                        <div className="text-[12px] text-[#6B7280]">{row.order.vehicleTitle}</div>
                      </td>
                      <td className="px-4 py-3 text-[#6B7280]">{row.order.assignedRepName || '—'}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {fmtJpy(row.revenueUsd)}
                      </td>
                      <td className="px-4 py-3 text-right text-[#16A34A] tabular-nums">
                        {fmtJpy(row.verifiedPaidUsd)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {fmtJpy(row.costUsd)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold tabular-nums ${
                          row.profitUsd >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
                        }`}
                      >
                        {fmtJpy(row.profitUsd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {containers.length > 0 && (
            <div className="auzio-card p-5">
              <h3 className="text-[16px] font-semibold text-[#111827] mb-3">
                Per-Container Freight Summary
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {containers.map((c) => (
                  <div key={c.id} className="rounded-lg border border-[#E5E7EB] p-3">
                    <div className="font-semibold text-[#0B1B33]">{c.containerNumber}</div>
                    <div className="text-[12px] text-[#6B7280]">
                      {c.orderIds.length} car(s) · {c.dischargePort}
                    </div>
                    <div className="mt-1 font-semibold text-[#111827] tabular-nums">
                      Freight: {fmtJpy(c.shippingCostUsd)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: OVERDUE 30 / 60 / 90 */}
      {activeTab === 'overdue' && (
        <div className="auzio-card overflow-hidden">
          {overdueRows.length === 0 ? (
            <div className="p-10 text-center text-[14px] text-[#6B7280]">
              No unpaid receivables outstanding.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-[#F7F8FA] border-b border-[#E5E7EB] text-[12px] font-semibold text-[#6B7280]">
                  <tr>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Order #</th>
                    <th className="px-4 py-3 text-right">Order Total</th>
                    <th className="px-4 py-3 text-right">Paid</th>
                    <th className="px-4 py-3 text-right">Balance Due</th>
                    <th className="px-4 py-3">Aging Bucket</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB] text-[14px]">
                  {overdueRows.map((row) => (
                    <tr key={row.order.id}>
                      <td className="px-4 py-3 font-medium text-[#111827]">
                        {row.order.customerCompany || row.order.customerName}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#0B1B33]">{row.order.orderNumber}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {fmtJpy(row.order.totalCifUsd)}
                      </td>
                      <td className="px-4 py-3 text-right text-[#16A34A] tabular-nums">
                        {fmtJpy(row.paid)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-[#DC2626] tabular-nums">
                        {fmtJpy(row.balanceUsd)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge tone={row.daysPast > 60 ? 'red' : row.daysPast > 30 ? 'amber' : 'blue'}>
                          {row.bucket} ({row.daysPast}d)
                        </StatusBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: BANK MATCH & OPENING BALANCES */}
      {activeTab === 'reconcile' && (
        <div className="auzio-card p-6 space-y-4">
          <h3 className="text-[16px] font-semibold text-[#111827]">
            Bank Statement Matching & Opening Balances Import
          </h3>
          <p className="text-[14px] text-[#6B7280]">
            Upload a CSV bank statement or opening balances file with columns{' '}
            <code>date,reference,counterparty,order_number,amount_usd,currency,category</code> to create pending entries for Finance verification.
          </p>
          {canEdit && (
            <label className="auzio-btn-primary inline-flex cursor-pointer">
              <Upload className="h-4 w-4" /> Import Bank / Opening Balances CSV
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleBankCsvImport(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>
          )}
        </div>
      )}

      {/* Create Invoice / Payment / Expense SlideDrawer */}
      <SlideDrawer
        open={Boolean(drawerMode)}
        onClose={() => setDrawerMode(null)}
        title={
          drawerMode === 'invoice'
            ? 'New Invoice'
            : drawerMode === 'payment'
              ? 'Record Customer Payment'
              : 'Add Supplier / Operating Expense'
        }
        subtitle="All amounts are recorded in JPY (¥ — Japanese Yen)."
        footer={
          <>
            <button type="button" onClick={() => setDrawerMode(null)} className="auzio-btn-secondary">
              Cancel
            </button>
            <button
              type="submit"
              form="finance-entry-form"
              disabled={saving}
              className="auzio-btn-primary"
            >
              {saving ? 'Saving...' : 'Save Entry'}
            </button>
          </>
        }
      >
        <form id="finance-entry-form" onSubmit={handleSaveEntry} className="space-y-4">
          {drawerMode === 'invoice' && (
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Invoice Kind</label>
              <select
                value={invoiceKind}
                onChange={(e) => setInvoiceKind(e.target.value as 'proforma' | 'commercial')}
                className="auzio-input"
              >
                <option value="proforma">Proforma Invoice</option>
                <option value="commercial">Commercial Invoice</option>
              </select>
            </div>
          )}

          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Link to Order (Optional)</label>
            <select
              value={orderId}
              onChange={(e) => {
                setOrderId(e.target.value);
                const ord = orders.find((o) => o.id === e.target.value);
                if (ord) {
                  setCounterpartyName(ord.customerCompany || ord.customerName);
                  const ordJpy =
                    ord.orderCurrency === 'JPY' && typeof ord.cnfPriceNative === 'number' && ord.cnfPriceNative > 0
                      ? Math.round(ord.cnfPriceNative)
                      : Math.round((ord.totalCifUsd || 0) * jpyRate);
                  setNativeAmount(ordJpy);
                }
              }}
              className="auzio-input"
            >
              <option value="">General / Not linked to a specific order</option>
              {orders
                .filter((o) => !o.archived)
                .map((o) => {
                  const ordJpy =
                    o.orderCurrency === 'JPY' && typeof o.cnfPriceNative === 'number' && o.cnfPriceNative > 0
                      ? Math.round(o.cnfPriceNative)
                      : Math.round((o.totalCifUsd || 0) * jpyRate);
                  return (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} — {o.customerCompany || o.customerName} (¥{ordJpy.toLocaleString()})
                    </option>
                  );
                })}
            </select>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">
              {drawerMode === 'expense' ? 'Supplier / Payee *' : 'Customer / Dealer *'}
            </label>
            <input
              type="text"
              value={counterpartyName}
              onChange={(e) => setCounterpartyName(e.target.value)}
              className="auzio-input"
            />
            <FieldError error={formErrors.counterparty} />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Currency</label>
              <div className="auzio-input bg-[#F8FAFC] flex items-center justify-between font-semibold text-[#0B1426]">
                <span>JPY (¥) — Japanese Yen</span>
                <span className="rounded bg-[#0B1426] px-1.5 py-0.5 text-[10px] font-bold text-white uppercase">
                  Locked
                </span>
              </div>
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">
                Amount (JPY ¥) *
              </label>
              <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden focus-within:border-[#0B1426]">
                <span className="inline-flex items-center px-2.5 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[12px] font-bold text-[#0B1426] shrink-0">
                  ¥ JPY
                </span>
                <input
                  type="number"
                  min={1}
                  step="any"
                  value={nativeAmount || ''}
                  onChange={(e) => setNativeAmount(Number(e.target.value))}
                  placeholder="e.g. 500000"
                  className="w-full h-10 px-3 text-[13.5px] bg-white tabular-nums font-semibold text-[#0F172A] focus:outline-none"
                />
              </div>
              {nativeAmount > 0 && (
                <p className="mt-1 text-[11px] font-medium text-[#64748B] tabular-nums">
                  Formatted: ¥{Math.round(nativeAmount).toLocaleString()}
                </p>
              )}
              <FieldError error={formErrors.amount} />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Date</label>
              <input type="date" value={txDate} onChange={(e) => setTxDate(e.target.value)} className="auzio-input" />
            </div>
            {drawerMode === 'invoice' ? (
              <div>
                <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Due Date</label>
                <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="auzio-input" />
              </div>
            ) : (
              <div>
                <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Category</label>
                <input type="text" value={category} onChange={(e) => setCategory(e.target.value)} className="auzio-input" />
              </div>
            )}
          </div>

          {drawerMode === 'payment' && (
            <div>
              <label className="block text-[12px] font-medium text-[#6B7280] mb-1">
                Upload SWIFT / Bank Receipt (Optional)
              </label>
              <input
                type="file"
                accept=".pdf,image/*"
                onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                className="block w-full text-[13px] text-[#6B7280]"
              />
            </div>
          )}

          <div>
            <label className="block text-[12px] font-medium text-[#6B7280] mb-1">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-[#E5E7EB] p-3 text-[14px]"
            />
          </div>
        </form>
      </SlideDrawer>

      {/* Printable Invoice Drawer */}
      <SlideDrawer
        open={Boolean(printInvoice)}
        onClose={() => setPrintInvoice(null)}
        title={printInvoice ? `Invoice ${printInvoice.referenceCode}` : 'Invoice'}
        footer={
          <button type="button" onClick={() => window.print()} className="auzio-btn-primary">
            <Printer className="h-4 w-4" /> Print / Save PDF
          </button>
        }
      >
        {printInvoice && (
          <div className="print-only-container space-y-6 text-[14px] text-[#111827]">
            <div className="flex items-start justify-between border-b border-[#E5E7EB] pb-4">
              <div>
                <h2 className="text-[20px] font-bold text-[#0B1B33]">
                  {companySettings?.legalName || companySettings?.companyName || 'Auzio Traders'}
                </h2>
                {companySettings?.officeAddress && (
                  <p className="text-[12px] text-[#6B7280]">{companySettings.officeAddress}</p>
                )}
                {companySettings?.vatNumber && (
                  <p className="text-[12px] text-[#6B7280]">VAT: {companySettings.vatNumber}</p>
                )}
              </div>
              <div className="text-right">
                <div className="text-[16px] font-bold uppercase text-[#C8102E]">
                  {printInvoice.invoiceKind === 'commercial' ? 'Commercial Invoice' : 'Proforma Invoice'}
                </div>
                <div className="text-[12px] text-[#6B7280] tabular-nums">{printInvoice.referenceCode}</div>
                <div className="text-[12px] text-[#6B7280]">Date: {formatDate(printInvoice.transactionDate)}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-[12px] font-semibold text-[#6B7280]">Bill To</div>
                <div className="font-semibold">{printInvoice.counterpartyName}</div>
                {printInvoice.orderNumber && (
                  <div className="text-[12px] text-[#6B7280]">Order: {printInvoice.orderNumber}</div>
                )}
              </div>
              <div className="text-right">
                <div className="text-[12px] font-semibold text-[#6B7280]">Total Amount (JPY ¥)</div>
                <div className="text-[24px] font-bold text-[#0B1B33] tabular-nums">
                  {fmtRecordJpy(printInvoice)}
                </div>
                {currency && currency !== 'JPY' && (
                  <div className="text-[11px] text-[#6B7280] tabular-nums mt-0.5">
                    Ref. equiv: {formatUsdInCurrency(printInvoice.amountUsd, currency, rates)}
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-[#E5E7EB] bg-[#F7F8FA] p-4 space-y-1 text-[12px]">
              <div className="font-semibold text-[#111827]">Corporate Wire Details</div>
              {companySettings?.bankName ? (
                <>
                  <div>Bank: {companySettings.bankName}</div>
                  <div>Account Name: {companySettings.accountName}</div>
                  <div>Account #: {companySettings.accountNumber}</div>
                  <div>SWIFT: {companySettings.swiftCode}</div>
                </>
              ) : (
                <div className="text-[#6B7280]">Configure corporate banking details in Settings → Banking Details.</div>
              )}
            </div>
          </div>
        )}
      </SlideDrawer>

      {/* Reverse Entry Confirmation Modal */}
      <ConfirmModal
        open={Boolean(reversalTarget)}
        title="Reverse Financial Entry"
        description={
          reversalTarget
            ? `Financial records are never deleted. Creating a reversal for ${reversalTarget.referenceCode} posts an equal negative offsetting entry and records an audit log.`
            : ''
        }
        confirmLabel="Post Reversal Entry"
        danger={true}
        onCancel={() => setReversalTarget(null)}
        onConfirm={async () => {
          if (!reversalTarget || !reversalReason.trim()) {
            onToast('Please enter a reason for reversing this entry.');
            return;
          }
          await createFinanceReversalEntry({
            original: reversalTarget,
            reason: reversalReason,
            actorRole: currentRole,
            actorName: currentUser?.displayName || 'Finance',
          });
          onToast(`Posted reversal for ${reversalTarget.referenceCode}`);
          setReversalTarget(null);
        }}
      >
        <textarea
          rows={3}
          value={reversalReason}
          onChange={(e) => setReversalReason(e.target.value)}
          placeholder="Explain why this entry is being reversed..."
          className="w-full rounded-lg border border-[#E5E7EB] p-3 text-[14px]"
        />
      </ConfirmModal>

      {/* Super Admin Edit Ledger Entry Drawer */}
      <SlideDrawer
        open={Boolean(editingRecord)}
        onClose={() => setEditingRecord(null)}
        widthClass="max-w-lg"
        title={editingRecord ? `Edit Entry · ${editingRecord.referenceCode}` : 'Edit Ledger Entry'}
        subtitle="Super Admin direct ledger adjustment"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingRecord(null)}
              className="auzio-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingEdit}
              onClick={async () => {
                if (!editingRecord) return;
                setSavingEdit(true);
                try {
                  const amountUsd = Math.round((Number(editForm.amountJpy) || 0) / jpyRate);
                  await updateFinanceRecordDetails({
                    record: editingRecord,
                    updates: {
                      type: editForm.type,
                      referenceCode: editForm.referenceCode,
                      counterpartyName: editForm.counterpartyName,
                      category: editForm.category,
                      amountUsd,
                      currency: 'JPY',
                      status: editForm.status,
                      transactionDate: editForm.transactionDate,
                      dueDate: editForm.dueDate,
                      notes: editForm.notes,
                    },
                    actorRole: currentRole,
                    actorName: currentUser?.displayName || 'Super Admin',
                  });
                  onToast(`Updated ledger entry ${editForm.referenceCode}.`);
                  setEditingRecord(null);
                } catch (err) {
                  onToast(err instanceof Error ? err.message : 'Failed to update entry.');
                } finally {
                  setSavingEdit(false);
                }
              }}
              className="auzio-btn-primary"
            >
              {savingEdit ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">
                Reference Code
              </label>
              <input
                type="text"
                value={editForm.referenceCode}
                onChange={(e) => setEditForm((f) => ({ ...f, referenceCode: e.target.value }))}
                className="auzio-input w-full tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">Type</label>
              <select
                value={editForm.type}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, type: e.target.value as FinanceRecordType }))
                }
                className="auzio-input w-full"
              >
                <option value="invoice">Invoice</option>
                <option value="payment">Payment</option>
                <option value="expense">Expense</option>
                <option value="reversal">Reversal</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">
                Counterparty
              </label>
              <input
                type="text"
                value={editForm.counterpartyName}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, counterpartyName: e.target.value }))
                }
                className="auzio-input w-full"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">
                Category
              </label>
              <input
                type="text"
                value={editForm.category}
                onChange={(e) => setEditForm((f) => ({ ...f, category: e.target.value }))}
                className="auzio-input w-full"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">
                Amount (JPY ¥)
              </label>
              <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden focus-within:border-[#0B1426]">
                <span className="inline-flex items-center px-2.5 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[12px] font-bold text-[#0B1426] shrink-0">
                  ¥ JPY
                </span>
                <input
                  type="number"
                  step="any"
                  value={editForm.amountJpy}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, amountJpy: Number(e.target.value) }))
                  }
                  className="w-full h-10 px-3 text-[13.5px] bg-white tabular-nums font-semibold text-[#0F172A] focus:outline-none"
                />
              </div>
              {editForm.amountJpy > 0 && (
                <p className="mt-1 text-[11px] font-medium text-[#64748B] tabular-nums">
                  ¥{Math.round(editForm.amountJpy).toLocaleString()}
                </p>
              )}
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">Status</label>
              <select
                value={editForm.status}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, status: e.target.value as FinanceRecordStatus }))
                }
                className="auzio-input w-full"
              >
                <option value="pending">Pending</option>
                <option value="paid">Paid</option>
                <option value="reconciled">Reconciled</option>
                <option value="awaiting_approval">Awaiting Approval</option>
                <option value="overdue">Overdue</option>
                <option value="reversed">Reversed</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">
                Transaction Date
              </label>
              <input
                type="date"
                value={editForm.transactionDate}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, transactionDate: e.target.value }))
                }
                className="auzio-input w-full"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">
                Due Date
              </label>
              <input
                type="date"
                value={editForm.dueDate}
                onChange={(e) => setEditForm((f) => ({ ...f, dueDate: e.target.value }))}
                className="auzio-input w-full"
              />
            </div>
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#0F172A] mb-1">Notes</label>
            <textarea
              rows={3}
              value={editForm.notes}
              onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))}
              className="auzio-input w-full"
            />
          </div>
        </div>
      </SlideDrawer>

      {/* Super Admin Permanent Delete Finance Record Confirmation */}
      <ConfirmModal
        open={Boolean(deletingRecord)}
        title="Delete Ledger Record Permanently?"
        description={
          deletingRecord
            ? `Permanently delete ${deletingRecord.type} ${deletingRecord.referenceCode} (${deletingRecord.counterpartyName} — ${fmtRecordJpy(deletingRecord)}) from Cloud Firestore? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Permanently"
        danger
        busy={deletingBusy}
        onCancel={() => setDeletingRecord(null)}
        onConfirm={async () => {
          if (!deletingRecord) return;
          setDeletingBusy(true);
          try {
            await permanentlyDeleteFinanceRecord({
              record: deletingRecord,
              actorRole: currentRole,
              actorName: currentUser?.displayName || 'Super Admin',
            });
            onToast(`Deleted ledger record ${deletingRecord.referenceCode}.`);
            setDeletingRecord(null);
          } catch (err) {
            onToast(err instanceof Error ? err.message : 'Failed to delete record.');
          } finally {
            setDeletingBusy(false);
          }
        }}
      />
    </div>
  );
}
