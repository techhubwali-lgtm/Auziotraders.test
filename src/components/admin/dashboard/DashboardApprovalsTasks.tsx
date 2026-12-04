import {
  BellRing,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  Edit3,
  MessageSquarePlus,
  Plus,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatMoney } from '../../../data/ports';
import type {
  CurrencyCode,
  CustomerTestimonial,
  ExportOrder,
  FinanceRecord,
  HrEmployee,
  HrLeaveRequest,
  Quotation,
  SourcingRequest,
  TeamTask,
  UserProfile,
} from '../../../types/portal';
import { parseRecordDateMs } from './dashboardMetrics';

export interface ApprovalActionHandlers {
  onApprovePayment: (rec: FinanceRecord) => Promise<void>;
  onRejectPayment: (rec: FinanceRecord, reason: string) => Promise<void>;
  onApproveLeave: (req: HrLeaveRequest) => Promise<void>;
  onRejectLeave: (req: HrLeaveRequest, reason: string) => Promise<void>;
  onApproveCustomerVerification: (user: UserProfile) => Promise<void>;
  onRejectCustomerVerification: (user: UserProfile, reason: string) => Promise<void>;
  onApproveTestimonial: (t: CustomerTestimonial) => Promise<void>;
  onRejectTestimonial: (t: CustomerTestimonial, reason: string) => Promise<void>;
  onConvertApprovedQuote: (q: Quotation) => Promise<void>;
  onRequestApprovalInfo: (title: string, targetRef: string, assignee: string) => Promise<void>;
}

interface DashboardApprovalsTasksProps {
  staffProfile: UserProfile | null;
  currency: CurrencyCode;
  fxRates: Record<string, number>;
  canApproveAccounts: boolean;
  canApproveHr: boolean;
  canApproveUsers: boolean;
  canApproveCms: boolean;
  canConvertSales: boolean;
  financeRecords: FinanceRecord[];
  leaveRequests: HrLeaveRequest[];
  users: UserProfile[];
  quotations: Quotation[];
  sourcingRequests: SourcingRequest[];
  orders: ExportOrder[];
  testimonials: CustomerTestimonial[];
  teamTasks: TeamTask[];
  hrEmployees: HrEmployee[];
  showApprovals: boolean;
  showTasks: boolean;
  showQuickActions: boolean;
  compactStack?: boolean;
  approvalHandlers: ApprovalActionHandlers;
  onCreateTask: (input: Omit<TeamTask, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdateTaskDetails: (
    id: string,
    updates: Partial<
      Pick<
        TeamTask,
        'title' | 'description' | 'department' | 'assignedToName' | 'priority' | 'status' | 'dueDate'
      >
    >
  ) => Promise<void>;
  onQuickAction: (actionId: string) => void;
  onNavigateSection: (section: string) => void;
}

interface UnifiedApprovalItem {
  id: string;
  kind: 'payment' | 'leave' | 'customer_kyc' | 'quote_convert' | 'testimonial';
  typeLabel: string;
  reference: string;
  requestedBy: string;
  department: string;
  dateLabel: string;
  priority: 'high' | 'medium' | 'urgent';
  amountUsd?: number;
  details: string;
  status: string;
  raw: FinanceRecord | HrLeaveRequest | UserProfile | Quotation | CustomerTestimonial;
}

export function DashboardApprovalsTasks({
  staffProfile,
  currency,
  fxRates,
  canApproveAccounts,
  canApproveHr,
  canApproveUsers,
  canApproveCms,
  canConvertSales,
  financeRecords,
  leaveRequests,
  users,
  quotations,
  sourcingRequests,
  orders,
  testimonials,
  teamTasks,
  hrEmployees,
  showApprovals,
  showTasks,
  compactStack = false,
  approvalHandlers,
  onCreateTask,
  onUpdateTaskDetails,
  onNavigateSection,
}: DashboardApprovalsTasksProps) {
  const fmt = (usd: number) => formatMoney(usd, currency, fxRates);
  const todayStr = new Date().toISOString().slice(0, 10);

  // Approvals state
  const [approvalFilter, setApprovalFilter] = useState<'ALL' | UnifiedApprovalItem['kind']>('ALL');
  const [busyApprovalId, setBusyApprovalId] = useState<string | null>(null);
  const [rejectModalItem, setRejectModalItem] = useState<UnifiedApprovalItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [detailModalItem, setDetailModalItem] = useState<UnifiedApprovalItem | null>(null);

  // Tasks state
  const [taskTab, setTaskTab] = useState<
    'my' | 'department' | 'pending' | 'overdue' | 'completed' | 'upcoming' | 'reminders'
  >('pending');
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TeamTask | null>(null);
  const [taskDraft, setTaskDraft] = useState({
    title: '',
    description: '',
    department: staffProfile?.department || 'Operations',
    assignedToName: staffProfile?.displayName || '',
    priority: 'medium' as TeamTask['priority'],
    status: 'todo' as TeamTask['status'],
    dueDate: todayStr,
  });
  const [savingTask, setSavingTask] = useState(false);

  // Build real pending approval queue from live Firestore records
  const pendingApprovals = useMemo<UnifiedApprovalItem[]>(() => {
    const items: UnifiedApprovalItem[] = [];

    if (canApproveUsers) {
      for (const u of users.filter(
        (usr) => (usr.role === 'customer' || usr.role === 'dealer') && !usr.verified
      )) {
        const ms = parseRecordDateMs(u.createdAt);
        items.push({
          id: `kyc-${u.uid}`,
          kind: 'customer_kyc',
          typeLabel: u.role === 'dealer' ? 'Dealer Verification' : 'Customer KYC Approval',
          reference: u.email,
          requestedBy: u.displayName,
          department: 'CRM & Onboarding',
          dateLabel: ms ? new Date(ms).toISOString().slice(0, 10) : 'Pending KYC',
          priority: u.role === 'dealer' ? 'high' : 'medium',
          details: `${u.companyName || 'Individual Buyer'} · ${u.country || 'Unspecified country'} · ${u.phone || 'No phone'}`,
          status: 'UNVERIFIED',
          raw: u,
        });
      }
    }

    if (canApproveAccounts) {
      for (const f of financeRecords.filter(
        (r) =>
          (r.type === 'payment' || r.type === 'expense') &&
          (r.status === 'pending' || r.status === 'overdue')
      )) {
        items.push({
          id: `pay-${f.id}`,
          kind: 'payment',
          typeLabel: f.type === 'payment' ? 'Payment Verification' : 'Expense Approval',
          reference: f.referenceCode || f.orderNumber || f.id,
          requestedBy: f.createdByName || f.counterpartyName,
          department: 'Accounts & Finance',
          dateLabel: f.transactionDate || '—',
          priority: f.status === 'overdue' ? 'urgent' : 'high',
          amountUsd: f.amountUsd,
          details: `${f.counterpartyName} · ${f.category}${f.notes ? ` · ${f.notes}` : ''}`,
          status: f.status.toUpperCase(),
          raw: f,
        });
      }
    }

    if (canApproveHr) {
      for (const lv of leaveRequests.filter((l) => l.status === 'pending')) {
        items.push({
          id: `lv-${lv.id}`,
          kind: 'leave',
          typeLabel: 'Employee Leave Request',
          reference: `${lv.leaveType.toUpperCase()} (${lv.days}d)`,
          requestedBy: lv.employeeName,
          department: lv.department || 'HR',
          dateLabel: `${lv.startDate} → ${lv.endDate}`,
          priority: lv.days >= 5 ? 'high' : 'medium',
          details: lv.reason || 'Standard leave request awaiting HR/Super Admin approval.',
          status: 'PENDING',
          raw: lv,
        });
      }
    }

    if (canConvertSales) {
      const convertedQuoteIds = new Set(orders.map((o) => o.quotationId).filter(Boolean));
      for (const q of quotations.filter(
        (qt) => qt.status === 'approved' && !convertedQuoteIds.has(qt.id)
      )) {
        items.push({
          id: `qt-${q.id}`,
          kind: 'quote_convert',
          typeLabel: 'Order Conversion & Bid Auth',
          reference: q.quoteNumber,
          requestedBy: q.customerName,
          department: 'Sales & Auctions',
          dateLabel: q.approvedAt ? q.approvedAt.slice(0, 10) : q.validUntil,
          priority: 'high',
          amountUsd: q.totalCifUsd,
          details: `${q.vehicleTitle} · Max Bid: ${fmt(q.authorizedMaxBidUsd)} · Port: ${q.destinationPortName}`,
          status: 'APPROVED QUOTE',
          raw: q,
        });
      }
    }

    if (canApproveCms) {
      for (const t of testimonials.filter((rev) => !rev.approved)) {
        items.push({
          id: `rev-${t.id}`,
          kind: 'testimonial',
          typeLabel: 'Website Review Publication',
          reference: `${t.rating}★ Review`,
          requestedBy: t.customerName,
          department: 'Website CMS',
          dateLabel: t.country,
          priority: 'medium',
          details: `${t.vehiclePurchased}: "${t.reviewText.slice(0, 140)}"`,
          status: 'PENDING CMS',
          raw: t,
        });
      }
    }

    return items;
  }, [
    canApproveAccounts,
    canApproveHr,
    canApproveUsers,
    canApproveCms,
    canConvertSales,
    financeRecords,
    leaveRequests,
    users,
    quotations,
    orders,
    testimonials,
  ]);

  const filteredApprovals = useMemo(
    () =>
      approvalFilter === 'ALL'
        ? pendingApprovals
        : pendingApprovals.filter((a) => a.kind === approvalFilter),
    [pendingApprovals, approvalFilter]
  );

  const handleApprove = async (item: UnifiedApprovalItem) => {
    setBusyApprovalId(item.id);
    try {
      if (item.kind === 'payment') {
        await approvalHandlers.onApprovePayment(item.raw as FinanceRecord);
      } else if (item.kind === 'leave') {
        await approvalHandlers.onApproveLeave(item.raw as HrLeaveRequest);
      } else if (item.kind === 'customer_kyc') {
        await approvalHandlers.onApproveCustomerVerification(item.raw as UserProfile);
      } else if (item.kind === 'quote_convert') {
        await approvalHandlers.onConvertApprovedQuote(item.raw as Quotation);
      } else if (item.kind === 'testimonial') {
        await approvalHandlers.onApproveTestimonial(item.raw as CustomerTestimonial);
      }
    } finally {
      setBusyApprovalId(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectModalItem || !rejectReason.trim()) return;
    setBusyApprovalId(rejectModalItem.id);
    try {
      const reason = rejectReason.trim();
      if (rejectModalItem.kind === 'payment') {
        await approvalHandlers.onRejectPayment(rejectModalItem.raw as FinanceRecord, reason);
      } else if (rejectModalItem.kind === 'leave') {
        await approvalHandlers.onRejectLeave(rejectModalItem.raw as HrLeaveRequest, reason);
      } else if (rejectModalItem.kind === 'customer_kyc') {
        await approvalHandlers.onRejectCustomerVerification(
          rejectModalItem.raw as UserProfile,
          reason
        );
      } else if (rejectModalItem.kind === 'testimonial') {
        await approvalHandlers.onRejectTestimonial(
          rejectModalItem.raw as CustomerTestimonial,
          reason
        );
      } else if (rejectModalItem.kind === 'quote_convert') {
        await approvalHandlers.onRequestApprovalInfo(
          `Hold order conversion for ${rejectModalItem.reference}`,
          reason,
          rejectModalItem.requestedBy
        );
      }
      setRejectModalItem(null);
      setRejectReason('');
    } finally {
      setBusyApprovalId(null);
    }
  };

  const operationalReminders = useMemo(() => {
    const list: Array<{
      id: string;
      category: string;
      title: string;
      due: string;
      section: string;
      urgent: boolean;
    }> = [];
    for (const inv of financeRecords.filter(
      (f) => f.type === 'invoice' && (f.status === 'overdue' || f.status === 'pending')
    )) {
      list.push({
        id: `rem-pay-${inv.id}`,
        category: 'Payment Reminder',
        title: `${inv.referenceCode} (${inv.counterpartyName}) — ${fmt(inv.amountUsd)} ${inv.status}`,
        due: inv.transactionDate || todayStr,
        section: 'accounts',
        urgent: inv.status === 'overdue',
      });
    }
    for (const sr of sourcingRequests.filter(
      (s) => s.status === 'new' || s.status === 'options_sent'
    )) {
      list.push({
        id: `rem-auc-${sr.id}`,
        category: 'Auction Sourcing',
        title: `${sr.requestCode}: ${sr.make} ${sr.model} for ${sr.customerName}`,
        due: todayStr,
        section: 'auctions',
        urgent: sr.status === 'new',
      });
    }
    for (const o of orders.filter((ord) =>
      ['export_docs_ready', 'shipment_booked', 'shipped'].includes(ord.milestone)
    )) {
      list.push({
        id: `rem-ship-${o.id}`,
        category: 'Shipping Milestone',
        title: `${o.orderNumber} (${o.vehicleTitle}) → ${o.destinationPortName}`,
        due: o.etaDate || o.etdDate || todayStr,
        section: 'logistics',
        urgent: Boolean(o.etaDate && o.etaDate < todayStr),
      });
    }
    return list.slice(0, 12);
  }, [financeRecords, sourcingRequests, orders, todayStr]);

  const filteredTasks = useMemo(() => {
    const myName = (staffProfile?.displayName || '').toLowerCase();
    const myDept = (staffProfile?.department || '').toLowerCase();
    const inSevenDays = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

    return teamTasks.filter((t) => {
      if (taskTab === 'my') return myName && t.assignedToName.toLowerCase().includes(myName);
      if (taskTab === 'department') return !myDept || t.department.toLowerCase() === myDept;
      if (taskTab === 'pending') return t.status !== 'done';
      if (taskTab === 'overdue')
        return t.status !== 'done' && Boolean(t.dueDate && t.dueDate < todayStr);
      if (taskTab === 'completed') return t.status === 'done';
      if (taskTab === 'upcoming')
        return (
          t.status !== 'done' &&
          Boolean(t.dueDate && t.dueDate >= todayStr && t.dueDate <= inSevenDays)
        );
      return true;
    });
  }, [teamTasks, taskTab, staffProfile, todayStr]);

  const openCreateTask = () => {
    setEditingTask(null);
    setTaskDraft({
      title: '',
      description: '',
      department: staffProfile?.department || 'Operations',
      assignedToName: staffProfile?.displayName || hrEmployees[0]?.fullName || '',
      priority: 'medium',
      status: 'todo',
      dueDate: todayStr,
    });
    setTaskModalOpen(true);
  };

  const openEditTask = (t: TeamTask) => {
    setEditingTask(t);
    setTaskDraft({
      title: t.title,
      description: t.description || '',
      department: t.department || 'Operations',
      assignedToName: t.assignedToName || '',
      priority: t.priority,
      status: t.status,
      dueDate: t.dueDate || todayStr,
    });
    setTaskModalOpen(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskDraft.title.trim()) return;
    setSavingTask(true);
    try {
      if (editingTask) {
        await onUpdateTaskDetails(editingTask.id, taskDraft);
      } else {
        await onCreateTask({
          ...taskDraft,
          createdByUid: staffProfile?.uid || 'admin',
          createdByName: staffProfile?.displayName || 'Super Admin',
        });
      }
      setTaskModalOpen(false);
    } finally {
      setSavingTask(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ===================================================================== */}
      {/* PENDING APPROVALS CENTER (Crisp Light Enterprise Surface) */}
      {/* ===================================================================== */}
      {showApprovals && (
        <section className="bg-white border border-[#E2E8F0] shadow-sm rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-100 text-[#DC2626] flex items-center justify-center shrink-0">
                  <ClipboardCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-[#0F172A] tracking-tight">
                    Pending Approvals Center ({pendingApprovals.length})
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    Review and approve KYC, payments, leave &amp; quotes immediately
                  </p>
                </div>
              </div>
            </div>

            {compactStack ? (
              <select
                aria-label="Filter pending approvals"
                value={approvalFilter}
                onChange={(e) =>
                  setApprovalFilter(e.target.value as 'ALL' | UnifiedApprovalItem['kind'])
                }
                className="h-9 px-2.5 text-xs font-semibold rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] cursor-pointer"
              >
                <option value="ALL">All Queues ({pendingApprovals.length})</option>
                <option value="customer_kyc">Customer KYC</option>
                <option value="payment">Payments</option>
                <option value="leave">HR Leave</option>
                <option value="quote_convert">Orders / Quotes</option>
                <option value="testimonial">Website CMS</option>
              </select>
            ) : (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {(
                  [
                    ['ALL', 'All'],
                    ['customer_kyc', 'Customer KYC'],
                    ['payment', 'Payments'],
                    ['leave', 'HR Leave'],
                    ['quote_convert', 'Orders / Quotes'],
                    ['testimonial', 'Website CMS'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setApprovalFilter(k)}
                    className={`px-2.5 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                      approvalFilter === k
                        ? 'bg-[#DC2626] text-white'
                        : 'bg-[#F8FAFC] border border-[#E2E8F0] text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}
          </div>

          {filteredApprovals.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-center space-y-1.5">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
              <div className="text-sm font-semibold text-[#0F172A]">
                Zero pending approvals in this queue
              </div>
              <div className="text-xs text-[#64748B]">
                All authorized KYC checks, payment verifications, leave requests, and quotes are up to date.
              </div>
            </div>
          ) : (
            <div
              className={
                compactStack
                  ? 'space-y-3 max-h-[680px] overflow-y-auto pr-0.5'
                  : 'grid grid-cols-1 lg:grid-cols-2 gap-4'
              }
            >
              {filteredApprovals.slice(0, compactStack ? 8 : 12).map((item) => {
                const isBusy = busyApprovalId === item.id;
                return (
                  <div
                    key={item.id}
                    className="p-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-white transition-colors flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-[#DC2626] truncate">
                          {item.typeLabel} · {item.department}
                        </span>
                        <span
                          className={`font-semibold uppercase shrink-0 ${
                            item.priority === 'urgent'
                              ? 'text-[#DC2626]'
                              : item.priority === 'high'
                              ? 'text-amber-600'
                              : 'text-[#64748B]'
                          }`}
                        >
                          {item.priority}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="text-sm font-bold text-[#0F172A] truncate">
                          {item.requestedBy}
                        </div>
                        {typeof item.amountUsd === 'number' && item.amountUsd > 0 && (
                          <div className="text-sm font-bold tabular-nums text-[#0F172A] shrink-0">
                            {fmt(item.amountUsd)}
                          </div>
                        )}
                      </div>
                      <div className="text-xs font-medium text-[#64748B] truncate">
                        {item.reference}
                      </div>
                      <p className="text-xs text-[#64748B] line-clamp-2">{item.details}</p>
                      <div className="text-[11px] tabular-nums text-[#64748B]">
                        Date: {item.dateLabel} · {item.status}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-[#E2E8F0]">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleApprove(item)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg cursor-pointer transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                        {isBusy
                          ? 'Saving...'
                          : item.kind === 'quote_convert'
                          ? 'Approve & Order'
                          : 'Approve'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setRejectModalItem(item);
                          setRejectReason('');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#DC2626] bg-white border border-rose-200 hover:bg-rose-50 rounded-lg cursor-pointer transition-colors"
                      >
                        <X className="w-3.5 h-3.5" /> Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetailModalItem(item)}
                        className="px-2.5 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-slate-200/70 rounded-lg cursor-pointer"
                      >
                        Details
                      </button>
                      {!compactStack && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void approvalHandlers.onRequestApprovalInfo(
                              `Info requested: ${item.typeLabel} (${item.reference})`,
                              `Follow up with ${item.requestedBy} regarding ${item.details}`,
                              item.requestedBy
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#64748B] hover:text-[#0F172A] cursor-pointer ml-auto"
                        >
                          <MessageSquarePlus className="w-3.5 h-3.5" /> Request Info
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* TASK & REMINDER MANAGEMENT (Crisp Light Enterprise Surface) */}
      {/* ===================================================================== */}
      {showTasks && (
        <section className="bg-white border border-[#E2E8F0] shadow-sm rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-[#DC2626]" />
                <h3 className="text-base font-bold text-[#0F172A] tracking-tight">
                  Task &amp; Operational Reminder Management
                </h3>
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">
                Create, assign, complete, and reschedule tasks synced live to Firestore
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateTask}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" /> New Task
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs border-b border-[#E2E8F0] pb-3">
            {(
              [
                ['pending', `Pending (${teamTasks.filter((t) => t.status !== 'done').length})`],
                ['my', 'My Tasks'],
                ['department', 'Department'],
                [
                  'overdue',
                  `Overdue (${teamTasks.filter((t) => t.status !== 'done' && t.dueDate && t.dueDate < todayStr).length})`,
                ],
                ['upcoming', 'Upcoming 7d'],
                ['completed', 'Completed'],
                ['reminders', `Reminders (${operationalReminders.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTaskTab(id)}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                  taskTab === id
                    ? 'bg-[#DC2626] text-white'
                    : 'text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {taskTab === 'reminders' ? (
            <div className="space-y-2">
              {operationalReminders.length === 0 ? (
                <p className="text-xs text-[#64748B] py-4 text-center">
                  No active operational reminders.
                </p>
              ) : (
                operationalReminders.map((r) => (
                  <div
                    key={r.id}
                    onClick={() => onNavigateSection(r.section)}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-white cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <BellRing
                        className={`w-4 h-4 shrink-0 ${
                          r.urgent ? 'text-[#DC2626]' : 'text-amber-600'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[#64748B]">{r.category}</div>
                        <div className="text-xs font-semibold text-[#0F172A] truncate">{r.title}</div>
                      </div>
                    </div>
                    <span className="text-[11px] tabular-nums text-[#64748B] shrink-0">{r.due}</span>
                  </div>
                ))
              )}
            </div>
          ) : filteredTasks.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#64748B]">
              No tasks in this view. Click <strong className="text-[#0F172A]">New Task</strong> to assign work.
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden">
              {filteredTasks.slice(0, 10).map((t) => {
                const isOverdue = t.status !== 'done' && Boolean(t.dueDate && t.dueDate < todayStr);
                return (
                  <div
                    key={t.id}
                    className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white hover:bg-[#F8FAFC]"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() =>
                          void onUpdateTaskDetails(t.id, {
                            status: t.status === 'done' ? 'todo' : 'done',
                          })
                        }
                        aria-label="Toggle task completion"
                        className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 cursor-pointer ${
                          t.status === 'done'
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {t.status === 'done' && <Check className="w-3 h-3" />}
                      </button>
                      <div className="min-w-0">
                        <div
                          className={`text-xs font-bold ${
                            t.status === 'done' ? 'line-through text-[#94A3B8]' : 'text-[#0F172A]'
                          }`}
                        >
                          {t.title}
                        </div>
                        <div className="text-[11px] text-[#64748B] mt-0.5">
                          {t.department} · Assigned to {t.assignedToName || 'Unassigned'} · Priority:{' '}
                          <span className="uppercase font-semibold">{t.priority}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 text-xs shrink-0">
                      <span
                        className={`inline-flex items-center gap-1 tabular-nums text-[11px] ${
                          isOverdue ? 'text-[#DC2626] font-bold' : 'text-[#64748B]'
                        }`}
                      >
                        <Calendar className="w-3 h-3" />
                        {t.dueDate || 'No date'}
                      </span>
                      <button
                        type="button"
                        onClick={() => openEditTask(t)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] bg-[#F8FAFC] border border-[#E2E8F0] hover:bg-slate-100 rounded-md cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" /> Edit
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Reject Reason Confirmation Modal */}
      {rejectModalItem && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8F0] rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#0F172A]">
                Confirm Rejection — {rejectModalItem.reference}
              </h4>
              <button
                type="button"
                onClick={() => setRejectModalItem(null)}
                className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#64748B]">
              A mandatory rejection reason is required and will be permanently logged in the Audit Trail.
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Enter specific reason for rejecting this request..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#DC2626]/20 focus:border-[#DC2626]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModalItem(null)}
                className="px-3 py-1.5 text-xs font-semibold text-[#64748B] hover:bg-[#F8FAFC] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!rejectReason.trim() || busyApprovalId === rejectModalItem.id}
                onClick={() => void handleConfirmReject()}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 rounded-lg cursor-pointer"
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Approval Details Modal */}
      {detailModalItem && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8F0] rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#0F172A]">{detailModalItem.typeLabel}</h4>
              <button
                type="button"
                onClick={() => setDetailModalItem(null)}
                className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs space-y-2 text-[#0F172A]">
              <div>
                <span className="text-[#64748B]">Reference:</span>{' '}
                <strong>{detailModalItem.reference}</strong>
              </div>
              <div>
                <span className="text-[#64748B]">Requested By:</span>{' '}
                <strong>{detailModalItem.requestedBy}</strong>
              </div>
              <div>
                <span className="text-[#64748B]">Department:</span>{' '}
                <strong>{detailModalItem.department}</strong>
              </div>
              <div>
                <span className="text-[#64748B]">Date:</span>{' '}
                <strong>{detailModalItem.dateLabel}</strong>
              </div>
              {typeof detailModalItem.amountUsd === 'number' && (
                <div>
                  <span className="text-[#64748B]">Amount:</span>{' '}
                  <strong className="tabular-nums">{fmt(detailModalItem.amountUsd)}</strong>
                </div>
              )}
              <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F172A]">
                {detailModalItem.details}
              </div>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setDetailModalItem(null)}
                className="px-3.5 py-1.5 text-xs font-semibold bg-[#0F172A] text-white rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit / Reschedule Task Modal */}
      {taskModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveTask}
            className="bg-white border border-[#E2E8F0] rounded-2xl max-w-md w-full p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#0F172A]">
                {editingTask ? 'Edit / Reschedule Task' : 'Create & Assign Task'}
              </h4>
              <button
                type="button"
                onClick={() => setTaskModalOpen(false)}
                className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2.5 text-xs">
              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">Task Title</label>
                <input
                  required
                  type="text"
                  value={taskDraft.title}
                  onChange={(e) => setTaskDraft((d) => ({ ...d, title: e.target.value }))}
                  placeholder="e.g., Verify TT remittance for ORD-AUZ-2026-712"
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#0F172A] mb-1">Description</label>
                <textarea
                  rows={2}
                  value={taskDraft.description}
                  onChange={(e) => setTaskDraft((d) => ({ ...d, description: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Assign To</label>
                  <input
                    type="text"
                    value={taskDraft.assignedToName}
                    onChange={(e) =>
                      setTaskDraft((d) => ({ ...d, assignedToName: e.target.value }))
                    }
                    list="staff-assignee-list"
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A]"
                  />
                  <datalist id="staff-assignee-list">
                    {hrEmployees.map((e) => (
                      <option key={e.id} value={e.fullName} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Department</label>
                  <select
                    value={taskDraft.department}
                    onChange={(e) => setTaskDraft((d) => ({ ...d, department: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A]"
                  >
                    {['Management', 'Sales', 'Operations', 'Accounts', 'Logistics', 'HR', 'IT'].map(
                      (dep) => (
                        <option key={dep} value={dep}>
                          {dep}
                        </option>
                      )
                    )}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Priority</label>
                  <select
                    value={taskDraft.priority}
                    onChange={(e) =>
                      setTaskDraft((d) => ({
                        ...d,
                        priority: e.target.value as TeamTask['priority'],
                      }))
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A]"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Status</label>
                  <select
                    value={taskDraft.status}
                    onChange={(e) =>
                      setTaskDraft((d) => ({
                        ...d,
                        status: e.target.value as TeamTask['status'],
                      }))
                    }
                    className="w-full px-2.5 py-2 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A]"
                  >
                    <option value="todo">To Do</option>
                    <option value="in_progress">In Progress</option>
                    <option value="review">Review</option>
                    <option value="done">Done</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">Due Date</label>
                  <input
                    type="date"
                    value={taskDraft.dueDate}
                    onChange={(e) => setTaskDraft((d) => ({ ...d, dueDate: e.target.value }))}
                    className="w-full px-2 py-2 rounded-lg border border-[#E2E8F0] bg-white text-[#0F172A]"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTaskModalOpen(false)}
                className="px-3.5 py-2 text-xs font-semibold text-[#64748B] hover:bg-[#F8FAFC] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingTask}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 rounded-lg cursor-pointer"
              >
                {savingTask ? 'Saving...' : editingTask ? 'Save Changes' : 'Create Task'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
