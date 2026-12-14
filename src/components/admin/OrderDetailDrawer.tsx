import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  Lock,
  MessageSquare,
  Package,
  Pencil,
  Send,
  Ship,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { TRADE_MILESTONE_META, TRADE_MILESTONE_ORDER } from '../../data/ports';
import { uploadFileAsset } from '../../lib/firebase';
import { createExportDocument, postOrderMessage } from '../../services/firestoreService';
import {
  advanceOrderMilestoneWithHistory,
  assignOrderLogistics,
  formatRepMoney,
  getOrderJpyPricing,
  logOrderPaymentAndSyncAccounts,
  releaseDocumentWithLockCheck,
} from '../../services/enterpriseService';
import { formatDate, formatDateTime, formatUsdInCurrency } from '../../utils/formatters';
import { SlideDrawer, StatusBadge } from '../ui/DesignSystem';
import { EditFinancialValueModal } from './EditFinancialValueModal';
import type {
  ContainerShipment,
  CurrencyCode,
  ExportDocType,
  ExportDocument,
  ExportOrder,
  FinanceRecord,
  OrderMessage,
  PersistedUserRole,
  ShippingMethod,
  TradeOrderMilestone,
  UserProfile,
  UserRole,
} from '../../types/portal';

type OrderDrawerTab = 'stage' | 'logistics' | 'payments' | 'documents';

interface OrderDetailDrawerProps {
  order: ExportOrder | null;
  paidUsd: number;
  containers: ContainerShipment[];
  financeRecords: FinanceRecord[];
  documents: ExportDocument[];
  messages: OrderMessage[];
  currency: CurrencyCode;
  rates: Record<string, number>;
  currentUser: UserProfile | null;
  currentRole: UserRole;
  canEdit: boolean;
  isSuperAdmin: boolean;
  onClose: () => void;
  onRequestDelete: (order: ExportOrder) => void;
  onToast: (msg: string) => void;
}

const DOC_UPLOAD_OPTIONS: Array<{ value: ExportDocType; label: string }> = [
  { value: 'auction_sheet', label: 'Auction Sheet' },
  { value: 'proforma_invoice', label: 'Proforma Invoice' },
  { value: 'commercial_invoice', label: 'Commercial Invoice' },
  { value: 'export_certificate', label: 'Export Certificate' },
  { value: 'bill_of_lading', label: 'Bill of Lading (B/L)' },
  { value: 'english_translation', label: 'English Translation' },
  { value: 'inspection_report', label: 'Inspection Report (JEVIC/QISJ)' },
  { value: 'payment_receipt', label: 'Bank TT Payment Receipt' },
];

export function OrderDetailDrawer({
  order,
  paidUsd,
  containers,
  financeRecords,
  documents,
  messages,
  currency,
  rates,
  currentUser,
  currentRole,
  canEdit,
  isSuperAdmin,
  onClose,
  onRequestDelete,
  onToast,
}: OrderDetailDrawerProps) {
  const [tab, setTab] = useState<OrderDrawerTab>('stage');
  const [financialEditField, setFinancialEditField] = useState<'cnf' | 'paid' | null>(null);

  // Stage progression state
  const [drawerMilestone, setDrawerMilestone] = useState<TradeOrderMilestone>('vehicle_purchased');
  const [milestoneNote, setMilestoneNote] = useState('');
  const [savingMilestone, setSavingMilestone] = useState(false);

  // Logistics assignment state
  const [selectedContainerId, setSelectedContainerId] = useState('');
  const [containerNumber, setContainerNumber] = useState('');
  const [vesselName, setVesselName] = useState('');
  const [voyageNumber, setVoyageNumber] = useState('');
  const [blNumber, setBlNumber] = useState('');
  const [etdDate, setEtdDate] = useState('');
  const [etaDate, setEtaDate] = useState('');
  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>('roro');
  const [savingLogistics, setSavingLogistics] = useState(false);

  // Payment logging state (locked to JPY ¥)
  const [payAmount, setPayAmount] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payNotes, setPayNotes] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);

  // Document upload state
  const [docType, setDocType] = useState<ExportDocType>('auction_sheet');
  const [docTitle, setDocTitle] = useState('Auction Sheet');
  const [docVisibleToCustomer, setDocVisibleToCustomer] = useState(true);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [togglingDocId, setTogglingDocId] = useState<string | null>(null);

  // Notes / Messages state
  const [noteBody, setNoteBody] = useState('');
  const [noteIsInternal, setNoteIsInternal] = useState(true);
  const [sendingNote, setSendingNote] = useState(false);

  useEffect(() => {
    if (!order) return;
    setDrawerMilestone(order.milestone);
    setMilestoneNote('');
    setSelectedContainerId(order.containerId || '');
    setContainerNumber(order.containerNumber || '');
    setVesselName(order.vesselName || '');
    setVoyageNumber(order.voyageNumber || '');
    setBlNumber(order.blNumber || '');
    setEtdDate(order.etdDate || '');
    setEtaDate(order.etaDate || '');
    setShippingMethod(order.shippingMethod || 'roro');
    setPayAmount('');
    setPayRef('');
    setPayNotes('');
  }, [order]);

  const orderFinance = useMemo(
    () => (order ? financeRecords.filter((f) => f.orderId === order.id && !f.archived) : []),
    [financeRecords, order]
  );

  const orderDocs = useMemo(
    () => (order ? documents.filter((d) => d.orderId === order.id && !d.archived) : []),
    [documents, order]
  );

  const orderMessages = useMemo(
    () => (order ? messages.filter((m) => m.orderId === order.id) : []),
    [messages, order]
  );

  if (!order) return null;

  const balanceUsd = Math.max(0, (order.totalCifUsd || 0) - paidUsd);
  const jpyRate = rates.JPY && rates.JPY > 0 ? rates.JPY : 152;
  const jpyPricing = getOrderJpyPricing(order, rates);
  const totalJpy = jpyPricing.cnf;
  const paidJpy = Math.max(jpyPricing.paid, Math.round(paidUsd * jpyRate));
  const balanceJpy = Math.max(0, totalJpy - paidJpy);
  const actorName = currentUser?.displayName || currentUser?.email || 'Staff';

  const currentStageIdx = TRADE_MILESTONE_ORDER.indexOf(order.milestone);
  const nextLogicalStage =
    currentStageIdx >= 0 && currentStageIdx < TRADE_MILESTONE_ORDER.length - 1
      ? TRADE_MILESTONE_ORDER[currentStageIdx + 1]
      : null;

  const handleSelectExistingContainer = (cntId: string) => {
    setSelectedContainerId(cntId);
    const cnt = containers.find((c) => c.id === cntId);
    if (cnt) {
      setContainerNumber(cnt.containerNumber);
      setVesselName(cnt.vesselName);
      setVoyageNumber(cnt.voyageNumber);
      setBlNumber(cnt.blNumber);
      setEtdDate(cnt.etdDate);
      setEtaDate(cnt.etaDate);
      if (shippingMethod === 'roro') setShippingMethod('container_40ft');
    }
  };

  const handleAdvanceMilestone = async (targetMilestone?: TradeOrderMilestone) => {
    const next = targetMilestone || drawerMilestone;
    setSavingMilestone(true);
    try {
      await advanceOrderMilestoneWithHistory({
        order,
        nextMilestone: next,
        note: milestoneNote,
        actorRole: currentRole,
        actorName,
      });
      setDrawerMilestone(next);
      setMilestoneNote('');
      onToast(`Order ${order.orderNumber} updated to ${TRADE_MILESTONE_META[next]?.shortLabel}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update stage.');
    } finally {
      setSavingMilestone(false);
    }
  };

  const handleSaveLogistics = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingLogistics(true);
    try {
      const linkedContainer = containers.find((c) => c.id === selectedContainerId) || null;
      await assignOrderLogistics({
        order,
        container: linkedContainer,
        containerNumber,
        vesselName,
        voyageNumber,
        blNumber,
        etdDate,
        etaDate,
        shippingMethod,
        actorRole: currentRole,
        actorName,
      });
      onToast(`Saved container & vessel assignment on ${order.orderNumber}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save logistics details.');
    } finally {
      setSavingLogistics(false);
    }
  };

  const handleLogPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmt = Number(payAmount);
    if (!Number.isFinite(numericAmt) || numericAmt <= 0) {
      onToast('Enter a valid payment amount greater than 0.');
      return;
    }
    setSavingPayment(true);
    try {
      await logOrderPaymentAndSyncAccounts({
        order,
        existingFinance: financeRecords,
        amountNative: numericAmt,
        currency: 'JPY',
        fxRateToUsd: jpyRate,
        referenceCode: payRef,
        transactionDate: payDate,
        notes: payNotes,
        actorRole: currentRole,
        actorName,
      });
      setPayAmount('');
      setPayRef('');
      setPayNotes('');
      onToast(
        `Logged ¥${Math.round(numericAmt).toLocaleString()} (JPY) and synced to Accounts`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to log payment.');
    } finally {
      setSavingPayment(false);
    }
  };

  const handleUploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile) {
      onToast('Select a PDF or image file to upload.');
      return;
    }
    setUploadingDoc(true);
    try {
      const uploaded = await uploadFileAsset(`documents/${order.id}`, docFile);
      const isBalanceLocked =
        (docType === 'bill_of_lading' || docType === 'export_certificate') && balanceUsd > 0;
      const shouldExpose = docVisibleToCustomer && !isBalanceLocked;

      await createExportDocument({
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerId: order.customerId,
        title: docTitle.trim() || docFile.name,
        docType,
        fileName: uploaded.fileName,
        fileUrl: uploaded.url,
        isCustomerVisible: shouldExpose,
        uploadedByName: actorName,
        notes: `Uploaded from Order ${order.orderNumber} drawer`,
      });
      setDocFile(null);
      onToast(
        isBalanceLocked && docVisibleToCustomer
          ? `Uploaded "${docTitle}" to Documents Vault (kept internal until balance is settled)`
          : `Uploaded "${docTitle}" — synced to Documents Vault${shouldExpose ? ' & Customer Portal' : ''}`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to upload document.');
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleToggleDocVisibility = async (docRec: ExportDocument) => {
    setTogglingDocId(docRec.id);
    try {
      const res = await releaseDocumentWithLockCheck({
        docRecord: docRec,
        nextVisible: !docRec.isCustomerVisible,
        balanceDueUsd: balanceUsd,
        overrideReason: isSuperAdmin && balanceUsd > 0 ? 'Super Admin release override from Orders' : undefined,
        actorRole: currentRole,
        actorName,
      });
      if (!res.ok) {
        onToast(res.error || 'Could not toggle document visibility.');
      } else {
        onToast(
          !docRec.isCustomerVisible
            ? `"${docRec.title}" is now visible in Customer Portal`
            : `"${docRec.title}" set to Staff Only`
        );
      }
    } finally {
      setTogglingDocId(null);
    }
  };

  const handleSendNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteBody.trim() || !currentUser) return;
    setSendingNote(true);
    try {
      await postOrderMessage({
        orderId: order.id,
        customerId: order.customerId,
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

  const docChecklist = [
    {
      label: 'Auction Sheet',
      matched: orderDocs.find((d) => d.docType === 'auction_sheet'),
    },
    {
      label: 'Invoice',
      matched: orderDocs.find(
        (d) => d.docType === 'proforma_invoice' || d.docType === 'commercial_invoice'
      ),
    },
    {
      label: 'Export Cert',
      matched: orderDocs.find((d) => d.docType === 'export_certificate'),
    },
    {
      label: 'Bill of Lading',
      matched: orderDocs.find((d) => d.docType === 'bill_of_lading'),
    },
  ];

  return (
    <SlideDrawer
      open={Boolean(order)}
      onClose={onClose}
      widthClass="max-w-3xl"
      title={`${order.orderNumber} — ${order.vehicleTitle}`}
      subtitle={`${order.customerCompany || order.customerName} · ${order.destinationPortName} · Tracking: ${order.trackingCode}`}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <div>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => onRequestDelete(order)}
                className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 text-[13px] font-semibold text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer"
              >
                <Trash2 className="h-4 w-4" /> Delete Order
              </button>
            )}
          </div>
          <button type="button" onClick={onClose} className="auzio-btn-primary auzio-btn-admin">
            Done
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Financial Summary Strip (Click-to-Edit) */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-3 gap-3">
            <button
              type="button"
              disabled={!canEdit && !isSuperAdmin}
              onClick={() => setFinancialEditField('cnf')}
              title={canEdit || isSuperAdmin ? 'Click to edit Order Total / C&F Price' : undefined}
              className={`group rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-left transition-all ${
                canEdit || isSuperAdmin
                  ? 'hover:border-[#0B1426] hover:bg-white hover:shadow-xs cursor-pointer'
                  : 'cursor-default'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[#64748B]">
                <span>Order Total</span>
                {(canEdit || isSuperAdmin) && (
                  <Pencil className="h-3 w-3 text-[#94A3B8] group-hover:text-[#0B1426] transition-colors" />
                )}
              </div>
              <div className="mt-1 text-[16px] font-bold text-[#0F172A] tabular-nums">
                {formatRepMoney(totalJpy, 'JPY')}
              </div>
              <div className="text-[11px] text-[#64748B] tabular-nums">
                JPY (¥)
              </div>
            </button>
            <button
              type="button"
              disabled={!canEdit && !isSuperAdmin}
              onClick={() => setFinancialEditField('paid')}
              title={canEdit || isSuperAdmin ? 'Click to edit Verified Paid amount (JPY ¥)' : undefined}
              className={`group rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-left transition-all ${
                canEdit || isSuperAdmin
                  ? 'hover:border-[#16A34A] hover:bg-[#F0FDF4]/60 hover:shadow-xs cursor-pointer'
                  : 'cursor-default'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[#64748B]">
                <span>Verified Paid</span>
                {(canEdit || isSuperAdmin) && (
                  <Pencil className="h-3 w-3 text-[#94A3B8] group-hover:text-[#15803D] transition-colors" />
                )}
              </div>
              <div className="mt-1 text-[16px] font-bold text-[#16A34A] tabular-nums">
                {formatRepMoney(paidJpy, 'JPY')}
              </div>
              <div className="text-[11px] text-[#64748B] tabular-nums">
                {totalJpy > 0 ? Math.min(100, Math.round((paidJpy / totalJpy) * 100)) : 0}% settled
              </div>
            </button>
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div className="text-[11px] font-medium text-[#64748B]">Balance Due</div>
              <div
                className={`mt-1 text-[16px] font-bold tabular-nums ${
                  balanceJpy > 0 ? 'text-[#C8102E]' : 'text-[#16A34A]'
                }`}
              >
                {formatRepMoney(balanceJpy, 'JPY')}
              </div>
              <div className="text-[11px] text-[#64748B]">
                {balanceJpy === 0 ? 'Cleared' : 'Pending settlement'}
              </div>
            </div>
          </div>
          {/* Payment Progress Bar (Green when 100% paid, Red while balance remains) */}
          <div className="h-2 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                balanceUsd <= 0 && order.totalCifUsd > 0 ? 'bg-[#16A34A]' : 'bg-[#C8102E]'
              }`}
              style={{
                width: `${
                  order.totalCifUsd > 0
                    ? Math.min(100, Math.round((paidUsd / order.totalCifUsd) * 100))
                    : 0
                }%`,
              }}
            />
          </div>
        </div>

        {/* Drawer Tabs */}
        <div className="flex gap-1 border-b border-[#E2E8F0] overflow-x-auto">
          {(
            [
              { id: 'stage', label: 'Stage & Notes' },
              { id: 'logistics', label: 'Container & Vessel' },
              { id: 'payments', label: `Payments (${orderFinance.filter((f) => f.type === 'payment').length})` },
              { id: 'documents', label: `Documents (${orderDocs.length})` },
            ] as Array<{ id: OrderDrawerTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2.5 text-[13px] font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
                tab === t.id
                  ? 'border-[#DC2626] text-[#DC2626]'
                  : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* TAB 1: STAGE PROGRESSION & NOTES */}
        {tab === 'stage' && (
          <div className="space-y-5">
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[15px] font-semibold text-[#0F172A]">Export Stage Progression</h3>
                  <p className="text-[12px] text-[#64748B]">
                    Chassis/VIN: <strong className="font-mono text-[#0F172A]">{order.chassisCode || order.vehicleStockCode}</strong> · Rep: {order.assignedRepName || 'Unassigned'}
                  </p>
                </div>
                <StatusBadge tone={order.milestone === 'completed' ? 'green' : 'blue'}>
                  {TRADE_MILESTONE_META[order.milestone]?.shortLabel || order.milestone}
                </StatusBadge>
              </div>

              {canEdit && (
                <div className="space-y-3">
                  {nextLogicalStage && (
                    <button
                      type="button"
                      disabled={savingMilestone}
                      onClick={() => void handleAdvanceMilestone(nextLogicalStage)}
                      className="flex w-full items-center justify-between rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-[13px] font-semibold text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer"
                    >
                      <span>Advance to Next Stage: {TRADE_MILESTONE_META[nextLogicalStage].label}</span>
                      <ArrowRight className="h-4 w-4 shrink-0" />
                    </button>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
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
                      onClick={() => void handleAdvanceMilestone()}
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
                </div>
              )}

              {order.milestoneHistory && order.milestoneHistory.length > 0 && (
                <div className="space-y-2 border-t border-[#E2E8F0] pt-3">
                  <div className="text-[12px] font-semibold text-[#64748B]">Milestone History</div>
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {order.milestoneHistory
                      .slice()
                      .reverse()
                      .map((h, i) => (
                        <div key={i} className="flex items-start justify-between gap-2 text-[12px]">
                          <div>
                            <span className="font-semibold text-[#0F172A]">
                              {TRADE_MILESTONE_META[h.milestone]?.shortLabel || h.milestone}
                            </span>{' '}
                            <span className="text-[#64748B]">by {h.actorName}</span>
                            {h.note && <p className="text-[#64748B]">{h.note}</p>}
                          </div>
                          <span className="text-[#64748B] tabular-nums whitespace-nowrap">
                            {formatDateTime(h.timestamp)}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>

            {/* Order Notes & Messages */}
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
              <div className="flex items-center gap-2 text-[15px] font-semibold text-[#0F172A]">
                <MessageSquare className="h-4 w-4 text-[#0F172A]" /> Order Notes & Messages
              </div>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {orderMessages.length === 0 ? (
                  <p className="text-[12px] text-[#64748B]">No notes recorded for this order yet.</p>
                ) : (
                  orderMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`rounded-lg border p-3 text-[13px] ${
                        msg.isInternalStaffOnly
                          ? 'border-[#FDE68A] bg-[#FFFBEB]'
                          : 'border-[#BFDBFE] bg-[#EFF6FF]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-semibold text-[#0F172A]">{msg.senderName}</span>
                        <StatusBadge tone={msg.isInternalStaffOnly ? 'amber' : 'blue'}>
                          {msg.isInternalStaffOnly ? (
                            <>
                              <Lock className="h-3 w-3" /> Internal
                            </>
                          ) : (
                            'Customer Visible'
                          )}
                        </StatusBadge>
                      </div>
                      <p className="text-[#334155] whitespace-pre-wrap">{msg.body}</p>
                    </div>
                  ))
                )}
              </div>
              <form onSubmit={handleSendNote} className="space-y-2 border-t border-[#E2E8F0] pt-3">
                <div className="flex flex-wrap items-center gap-4 text-[12px]">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-[#0F172A]">
                    <input
                      type="radio"
                      checked={noteIsInternal}
                      onChange={() => setNoteIsInternal(true)}
                      className="accent-[#D97706]"
                    />
                    Internal Staff Note
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-medium text-[#0F172A]">
                    <input
                      type="radio"
                      checked={!noteIsInternal}
                      onChange={() => setNoteIsInternal(false)}
                      className="accent-[#2563EB]"
                    />
                    Customer-Visible Update
                  </label>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    placeholder={noteIsInternal ? 'Write internal staff note...' : 'Write update for Customer Portal...'}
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

        {/* TAB 2: ASSIGN CONTAINER / VESSEL */}
        {tab === 'logistics' && (
          <form onSubmit={handleSaveLogistics} className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-4">
            <div className="flex items-center gap-2 text-[15px] font-semibold text-[#0F172A]">
              <Ship className="h-4 w-4 text-[#0F172A]" /> Assign Container & Vessel
            </div>

            {containers.length > 0 && (
              <div>
                <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                  Link Existing Active Container (Optional)
                </label>
                <select
                  value={selectedContainerId}
                  onChange={(e) => handleSelectExistingContainer(e.target.value)}
                  disabled={!canEdit}
                  className="auzio-input"
                >
                  <option value="">Manual Container / Ro-Ro Assignment</option>
                  {containers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.containerNumber} — {c.vesselName || 'Vessel TBD'} ({c.dischargePort})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[12px] font-medium text-[#64748B] mb-1">Shipping Type</label>
                <select
                  value={shippingMethod}
                  disabled={!canEdit}
                  onChange={(e) => setShippingMethod(e.target.value as ShippingMethod)}
                  className="auzio-input"
                >
                  <option value="roro">Ro-Ro Vessel</option>
                  <option value="container_20ft">20ft Container</option>
                  <option value="container_40ft">40ft Container</option>
                </select>
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[#64748B] mb-1">Container Number</label>
                <input
                  type="text"
                  value={containerNumber}
                  disabled={!canEdit}
                  onChange={(e) => setContainerNumber(e.target.value.toUpperCase())}
                  placeholder="e.g. MSCU4829104"
                  className="auzio-input font-mono"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[#64748B] mb-1">Vessel Name</label>
                <input
                  type="text"
                  value={vesselName}
                  disabled={!canEdit}
                  onChange={(e) => setVesselName(e.target.value)}
                  placeholder="e.g. NYK Delphinus"
                  className="auzio-input"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[#64748B] mb-1">Voyage Number</label>
                <input
                  type="text"
                  value={voyageNumber}
                  disabled={!canEdit}
                  onChange={(e) => setVoyageNumber(e.target.value)}
                  placeholder="e.g. V.042W"
                  className="auzio-input"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[#64748B] mb-1">Bill of Lading (B/L #)</label>
                <input
                  type="text"
                  value={blNumber}
                  disabled={!canEdit}
                  onChange={(e) => setBlNumber(e.target.value.toUpperCase())}
                  placeholder="e.g. NYKSJP883920"
                  className="auzio-input font-mono"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[#64748B] mb-1">Destination Port</label>
                <input
                  type="text"
                  value={order.destinationPortName}
                  disabled
                  className="auzio-input bg-[#F8FAFC] text-[#64748B]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[#64748B] mb-1">ETD (Departure)</label>
                <input
                  type="date"
                  value={etdDate}
                  disabled={!canEdit}
                  onChange={(e) => setEtdDate(e.target.value)}
                  className="auzio-input"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-[#64748B] mb-1">ETA (Arrival)</label>
                <input
                  type="date"
                  value={etaDate}
                  disabled={!canEdit}
                  onChange={(e) => setEtaDate(e.target.value)}
                  className="auzio-input"
                />
              </div>
            </div>

            {canEdit && (
              <div className="flex justify-end pt-1">
                <button type="submit" disabled={savingLogistics} className="auzio-btn-primary">
                  <Package className="h-4 w-4" />
                  {savingLogistics ? 'Saving...' : 'Save Container & Vessel Assignment'}
                </button>
              </div>
            )}
          </form>
        )}

        {/* TAB 3: LOG PAYMENT (SYNCS TO ACCOUNTS) */}
        {tab === 'payments' && (
          <div className="space-y-4">
            {canEdit && (
              <form
                onSubmit={handleLogPayment}
                className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[15px] font-semibold text-[#0F172A]">
                    <CreditCard className="h-4 w-4 text-[#0F172A]" /> Log Payment (Syncs to Accounts)
                  </div>
                  <span className="text-[11px] font-medium text-[#16A34A]">
                    Auto-updates Balance & Finance Ledger
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                      Amount Paid (JPY ¥) *
                    </label>
                    <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden focus-within:border-[#0B1426]">
                      <span className="inline-flex items-center px-2.5 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[12px] font-bold text-[#0B1426] shrink-0">
                        ¥ JPY
                      </span>
                      <input
                        type="number"
                        min={1}
                        step="any"
                        required
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        placeholder="e.g. 500000"
                        className="w-full h-10 px-3 text-[13.5px] bg-white tabular-nums font-semibold text-[#0F172A] focus:outline-none"
                      />
                    </div>
                    {Number(payAmount) > 0 && (
                      <p className="mt-1 text-[11px] font-medium text-[#16A34A] tabular-nums">
                        ¥{Math.round(Number(payAmount)).toLocaleString()}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#64748B] mb-1">Currency</label>
                    <div className="auzio-input bg-[#F8FAFC] flex items-center justify-between font-semibold text-[#0B1426]">
                      <span>JPY (¥)</span>
                      <span className="rounded bg-[#0B1426] px-1.5 py-0.5 text-[10px] font-bold text-white uppercase">
                        Locked
                      </span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#64748B] mb-1">Payment Date</label>
                    <input
                      type="date"
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="auzio-input"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[12px] font-medium text-[#64748B] mb-1">
                      Bank TT / Wire Reference
                    </label>
                    <input
                      type="text"
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                      placeholder="e.g. TT-MUFG-98431"
                      className="auzio-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#64748B] mb-1">Notes</label>
                    <input
                      type="text"
                      value={payNotes}
                      onChange={(e) => setPayNotes(e.target.value)}
                      placeholder="Deposit / Balance"
                      className="auzio-input"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button type="submit" disabled={savingPayment || !payAmount} className="auzio-btn-primary">
                    <CheckCircle2 className="h-4 w-4" />
                    {savingPayment ? 'Recording...' : 'Record Payment & Sync Accounts'}
                  </button>
                </div>
              </form>
            )}

            <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
              <div className="border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                Linked Accounts Entries ({orderFinance.length})
              </div>
              {orderFinance.length === 0 ? (
                <div className="p-5 text-center text-[13px] text-[#64748B]">
                  No payments or invoices linked to this order yet.
                </div>
              ) : (
                <div className="divide-y divide-[#E2E8F0] max-h-56 overflow-y-auto">
                  {orderFinance.map((rec) => (
                    <div key={rec.id} className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0F172A]">
                          {rec.referenceCode} · <span className="capitalize">{rec.type}</span>
                        </div>
                        <div className="text-[12px] text-[#64748B]">
                          {formatDate(rec.transactionDate)} {rec.notes ? `· ${rec.notes}` : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`font-semibold tabular-nums ${
                            rec.type === 'payment' ? 'text-[#16A34A]' : 'text-[#0F172A]'
                          }`}
                        >
                          {rec.currency === 'JPY' && typeof rec.nativeAmount === 'number' && rec.nativeAmount > 0
                            ? formatRepMoney(rec.nativeAmount, 'JPY')
                            : formatUsdInCurrency(rec.amountUsd, 'JPY', rates)}
                        </div>
                        <StatusBadge tone={rec.reconciled ? 'green' : 'amber'}>
                          {rec.reconciled ? 'Verified' : rec.status}
                        </StatusBadge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: UPLOAD DOCUMENTS (SYNCS TO DOCUMENTS VAULT & CUSTOMER PORTAL) */}
        {tab === 'documents' && (
          <div className="space-y-4">
            {/* 4-Doc Compliance Overview */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {docChecklist.map((item) => (
                <div
                  key={item.label}
                  className={`rounded-xl border p-3 text-center ${
                    item.matched
                      ? 'border-[#BBF7D0] bg-[#F0FDF4]'
                      : 'border-[#E2E8F0] bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex justify-center mb-1">
                    {item.matched ? (
                      <FileCheck2 className="h-4 w-4 text-[#16A34A]" />
                    ) : (
                      <FileText className="h-4 w-4 text-[#94A3B8]" />
                    )}
                  </div>
                  <div className="text-[12px] font-semibold text-[#0F172A]">{item.label}</div>
                  <div
                    className={`text-[11px] font-medium ${
                      item.matched ? 'text-[#15803D]' : 'text-[#64748B]'
                    }`}
                  >
                    {item.matched
                      ? item.matched.isCustomerVisible
                        ? 'Released'
                        : 'Uploaded'
                      : 'Missing'}
                  </div>
                </div>
              ))}
            </div>

            {/* Inline Upload Form */}
            {canEdit && (
              <form
                onSubmit={handleUploadDoc}
                className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3"
              >
                <div className="flex items-center gap-2 text-[14px] font-semibold text-[#0F172A]">
                  <Upload className="h-4 w-4 text-[#0F172A]" /> Upload Document (Syncs to Vault & Customer Portal)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-medium text-[#64748B] mb-1">Document Type</label>
                    <select
                      value={docType}
                      onChange={(e) => {
                        const val = e.target.value as ExportDocType;
                        setDocType(val);
                        const match = DOC_UPLOAD_OPTIONS.find((o) => o.value === val);
                        if (match) setDocTitle(match.label);
                      }}
                      className="auzio-input"
                    >
                      {DOC_UPLOAD_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[#64748B] mb-1">Document Title</label>
                    <input
                      type="text"
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      className="auzio-input"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[12px] font-medium text-[#64748B] mb-1">Select PDF / Image File *</label>
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp"
                      onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                      className="block w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2 text-[13px] text-[#0F172A]"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <label className="inline-flex items-center gap-2 text-[12px] font-medium text-[#334155] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={docVisibleToCustomer}
                      onChange={(e) => setDocVisibleToCustomer(e.target.checked)}
                      className="accent-[#DC2626]"
                    />
                    Release immediately to Customer Portal
                  </label>
                  <button type="submit" disabled={uploadingDoc || !docFile} className="auzio-btn-primary">
                    <Upload className="h-4 w-4" />
                    {uploadingDoc ? 'Uploading...' : 'Upload & Sync'}
                  </button>
                </div>
              </form>
            )}

            {/* Existing Documents List */}
            <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
              <div className="border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                Order Documents ({orderDocs.length})
              </div>
              {orderDocs.length === 0 ? (
                <div className="p-5 text-center text-[13px] text-[#64748B]">
                  No documents uploaded for {order.orderNumber} yet.
                </div>
              ) : (
                <div className="divide-y divide-[#E2E8F0] max-h-52 overflow-y-auto">
                  {orderDocs.map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#0F172A] truncate">{d.title}</div>
                        <div className="text-[12px] text-[#64748B] truncate">
                          {d.fileName} · {d.docType.replace(/_/g, ' ')}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {d.fileUrl && d.fileUrl.startsWith('http') && (
                          <a
                            href={d.fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[12px] font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" /> Open
                          </a>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            disabled={togglingDocId === d.id}
                            onClick={() => void handleToggleDocVisibility(d)}
                            className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-medium cursor-pointer ${
                              d.isCustomerVisible
                                ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                                : 'border-[#E2E8F0] bg-white text-[#64748B]'
                            }`}
                          >
                            {d.isCustomerVisible ? (
                              <>
                                <Eye className="h-3.5 w-3.5" /> Portal Visible
                              </>
                            ) : (
                              <>
                                <EyeOff className="h-3.5 w-3.5" /> Staff Only
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Click-to-Edit Financial Value Modal */}
      <EditFinancialValueModal
        open={Boolean(financialEditField)}
        onClose={() => setFinancialEditField(null)}
        mode="order"
        initialOrder={order}
        initialFocusField={financialEditField || 'cnf'}
        fxRates={rates}
        actorRole={currentRole}
        actorUid={currentUser?.uid || ''}
        actorName={actorName}
        onSaved={(msg) => onToast(msg)}
      />
    </SlideDrawer>
  );
}
