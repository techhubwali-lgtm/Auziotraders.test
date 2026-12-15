import {
  ArrowRightCircle,
  Bot,
  Calculator,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  FilePlus2,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Table2,
  Target,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { canExportCsv, isManagerPlusRole, isSuperAdminRole } from '../../data/permissions';
import { formatMoney, getPortById, GLOBAL_PORTS } from '../../data/ports';
import { DEFAULT_COMPANY_SETTINGS } from '../../data/seedData';
import {
  assignInquirySalesRep,
  createSalesRepCustomer,
  permanentlyDeleteClientProfile,
  permanentlyDeleteInquiry,
  permanentlyDeleteKycSubmission,
  permanentlyDeleteQuotation,
  permanentlyDeleteSalesTarget,
  reviewCustomerKyc,
  updateInquiryFollowUp,
  updateQuotationDetails,
} from '../../services/enterpriseService';
import { formatDateTime, getVehicleFixedPriceJpy } from '../../utils/formatters';
import { ConfirmModal, SlideDrawer } from '../ui/DesignSystem';
import { AddClientDrawer, QuickAddClientsModal } from './ClientOnboardingModals';
import {
  AddOrEditLeadDrawer,
  ConvertLeadDrawer,
  EditClientDrawer,
  EditKycDrawer,
} from './CrmLeadModals';
import {
  SalesRepCustomerDetailPage,
  type CustomerPageTab,
} from './SalesRepCustomerDetailPage';
import type {
  CompanySettings,
  CurrencyCode,
  ExportDocument,
  ExportOrder,
  FinanceRecord,
  Inquiry,
  KycSubmission,
  OrderMilestone,
  Quotation,
  SalesTarget,
  SourcingRequest,
  UserProfile,
  UserRole,
  Vehicle,
} from '../../types/portal';

interface CrmSalesPanelProps {
  mode: 'crm' | 'sales';
  currentRole?: UserRole;
  currentUser?: UserProfile | null;
  kycSubmissions?: KycSubmission[];
  financeRecords?: FinanceRecord[];
  companySettings?: CompanySettings;
  onToast?: (msg: string) => void;
  currency: CurrencyCode;
  fxRates: Record<string, number>;
  users: UserProfile[];
  inquiries: Inquiry[];
  sourcingRequests: SourcingRequest[];
  quotations: Quotation[];
  orders: ExportOrder[];
  documents?: ExportDocument[];
  vehicles: Vehicle[];
  salesTargets: SalesTarget[];
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canExport: boolean;
  onUpdateInquiry: (
    inquiryId: string,
    updates: { status: OrderMilestone; adminNotes: string }
  ) => Promise<void>;
  onCreateQuotation: (input: {
    sourcingRequestId: string;
    vehicleId: string;
    vehicleTitle: string;
    stockCode: string;
    customerId: string;
    customerName: string;
    customerCompany: string;
    destinationPortId: string;
    destinationPortName: string;
    currency: CurrencyCode;
    fobVehicleUsd: number;
    auctionFeeUsd: number;
    exportDocsUsd: number;
    jevicInspectionUsd: number;
    seaFreightUsd: number;
    marineInsuranceUsd: number;
    authorizedMaxBidUsd: number;
    notes: string;
  }) => Promise<void>;
  onConvertQuoteToOrder: (quotation: Quotation) => Promise<void>;
  onSaveSalesTarget: (
    input: Omit<SalesTarget, 'id' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteSalesTarget: (id: string) => Promise<void>;
  onOpenAiFollowup: (prompt: string) => void;
}

const STAFF_REP_ROLES = new Set([
  'owner',
  'admin',
  'sub_admin',
  'manager',
  'management',
  'sales_manager',
  'team_lead',
  'sales',
  'operations',
]);

const INQUIRY_STATUSES: Array<{ value: OrderMilestone; label: string }> = [
  { value: 'received', label: 'New Lead' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'proforma_issued', label: 'Proforma Sent' },
  { value: 'deposit_confirmed', label: 'Reservation' },
  { value: 'inspection_passed', label: 'Inspection Passed' },
  { value: 'vessel_booked', label: 'Vessel Booked' },
  { value: 'shipped', label: 'Shipped / Converted' },
  { value: 'cancelled', label: 'Closed / Lost' },
];

function getLeadStatusBadgeStyle(status: OrderMilestone): string {
  switch (status) {
    case 'received':
      return 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]';
    case 'contacted':
      return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
    case 'proforma_issued':
      return 'bg-[#FAF5FF] text-[#7E22CE] border-[#E9D5FF]';
    case 'deposit_confirmed':
      return 'bg-[#EEF2FF] text-[#4338CA] border-[#C7D2FE]';
    case 'inspection_passed':
    case 'vessel_booked':
      return 'bg-[#F0F9FF] text-[#0369A1] border-[#BAE6FD]';
    case 'shipped':
      return 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]';
    case 'cancelled':
      return 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]';
    default:
      return 'bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]';
  }
}

function getKycStatusBadgeStyle(status: KycSubmission['status']): string {
  switch (status) {
    case 'approved':
      return 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]';
    case 'under_review':
      return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
    case 'rejected':
      return 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]';
    default:
      return 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]';
  }
}

function buildWhatsAppHref(inq: Inquiry): string {
  const digits = (inq.buyerPhone || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  const greeting = `Hello ${inq.buyerName || 'there'}, this is Auzio Traders Japan following up on your inquiry ${inq.trackingCode} for ${inq.vehicleTitle} (${inq.destinationPortName}). How can we assist you with the quotation or booking?`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(greeting)}`;
}

type PendingDeleteTarget =
  | { kind: 'inquiry'; item: Inquiry }
  | { kind: 'client'; item: UserProfile }
  | { kind: 'kyc'; item: KycSubmission }
  | null;

export function CrmSalesPanel({
  mode,
  currentRole = 'sales',
  currentUser = null,
  kycSubmissions = [],
  financeRecords = [],
  companySettings,
  onToast,
  currency,
  fxRates,
  users,
  inquiries,
  sourcingRequests,
  quotations,
  orders,
  documents = [],
  vehicles,
  salesTargets,
  canCreate,
  canEdit,
  canDelete,
  canExport,
  onCreateQuotation,
  onConvertQuoteToOrder,
  onSaveSalesTarget,
  onDeleteSalesTarget,
  onOpenAiFollowup,
}: CrmSalesPanelProps) {
  const jpyRate = fxRates.JPY && fxRates.JPY > 0 ? fxRates.JPY : 152;
  const fmt = (usd: number) => formatMoney(usd, 'JPY', fxRates);
  const isSuperAdmin = isSuperAdminRole(currentRole, currentUser);
  const isSalesRepOnly = currentRole === 'sales';
  const isHrRole = currentRole === 'hr';
  const showCommissionCalc = !isSalesRepOnly && (isManagerPlusRole(currentRole) || isHrRole);
  const canEditSalesTargets = isSuperAdmin || isHrRole || (canEdit && isManagerPlusRole(currentRole));
  const allowCsvExport = canExport && canExportCsv(currentRole);
  const canReviewKyc = isManagerPlusRole(currentRole) || currentRole === 'accounts';

  // Super Admin Edit & Delete state for Sales mode (Quotations & Targets)
  const [editingQuotation, setEditingQuotation] = useState<Quotation | null>(null);
  const [quoteEditForm, setQuoteEditForm] = useState({
    customerName: '',
    customerCompany: '',
    vehicleTitle: '',
    destinationPortName: '',
    fobVehicleJpy: 0,
    auctionFeeUsd: 0,
    exportDocsUsd: 0,
    jevicInspectionUsd: 0,
    seaFreightJpy: 0,
    marineInsuranceUsd: 0,
    status: 'sent' as Quotation['status'],
    validUntil: '',
    notes: '',
  });
  const [savingQuoteEdit, setSavingQuoteEdit] = useState(false);
  const [deletingQuotation, setDeletingQuotation] = useState<Quotation | null>(null);
  const [deletingTarget, setDeletingTarget] = useState<SalesTarget | null>(null);
  const [editingTargetId, setEditingTargetId] = useState<string | undefined>(undefined);

  const staffRepOptions = useMemo(() => {
    const list = users.filter((u) => !u.archived && STAFF_REP_ROLES.has(u.role));
    if (currentUser && !list.some((u) => u.uid === currentUser.uid)) {
      return [currentUser, ...list];
    }
    return list;
  }, [users, currentUser]);

  // Role-scoped records (Sales Reps only see their own leads/customers/quotes/orders/targets)
  const scopedInquiries = useMemo(() => {
    const active = inquiries.filter((i) => !i.archived);
    if (!isSalesRepOnly || !currentUser) return active;
    return active.filter(
      (i) =>
        !i.assignedRepUid ||
        i.assignedRepUid === currentUser.uid ||
        (i.assignedRepEmail || '').toLowerCase() === currentUser.email.toLowerCase()
    );
  }, [inquiries, isSalesRepOnly, currentUser]);

  const scopedQuotations = useMemo(() => {
    if (!isSalesRepOnly || !currentUser) return quotations;
    return quotations.filter((q) => q.createdByUid === currentUser.uid);
  }, [quotations, isSalesRepOnly, currentUser]);

  const scopedTargets = useMemo(() => {
    if (!isSalesRepOnly || !currentUser) return salesTargets;
    return salesTargets.filter(
      (t) =>
        (t.staffEmail || '').toLowerCase() === currentUser.email.toLowerCase() ||
        t.staffName.toLowerCase() === currentUser.displayName.toLowerCase()
    );
  }, [salesTargets, isSalesRepOnly, currentUser]);

  // CRM State
  const [crmSubTab, setCrmSubTab] = useState<'leads' | 'customers' | 'kyc'>('leads');
  const [crmSearch, setCrmSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [repFilter, setRepFilter] = useState<string>('all');
  const [countryFilter, setCountryFilter] = useState<string>('all');

  // Modals & Drawers
  const [showAddClient, setShowAddClient] = useState(false);
  const [showQuickAddClients, setShowQuickAddClients] = useState(false);
  const [showAddLead, setShowAddLead] = useState(false);
  const [editingLeadModal, setEditingLeadModal] = useState<Inquiry | null>(null);
  const [editingClientModal, setEditingClientModal] = useState<UserProfile | null>(null);
  const [editingKycModal, setEditingKycModal] = useState<KycSubmission | null>(null);
  const [convertingInquiry, setConvertingInquiry] = useState<Inquiry | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDeleteTarget>(null);
  const [deletingCrmItem, setDeletingCrmItem] = useState(false);

  // Full Customer Detail Page state (cars, payments, logistics, papers & info)
  const [selectedCustomerUid, setSelectedCustomerUid] = useState<string | null>(null);
  const [selectedFallbackCustomer, setSelectedFallbackCustomer] = useState<UserProfile | null>(null);
  const [selectedCustomerTab, setSelectedCustomerTab] = useState<CustomerPageTab>('cars');
  const [openingLeadCustomerId, setOpeningLeadCustomerId] = useState<string | null>(null);

  // Follow-up Inline Drawer State
  const [followUpInquiryId, setFollowUpInquiryId] = useState<string | null>(null);
  const [inqStatusDraft, setInqStatusDraft] = useState<OrderMilestone>('received');
  const [inqNotesDraft, setInqNotesDraft] = useState('');
  const [inqNextDateDraft, setInqNextDateDraft] = useState('');
  const [savingInq, setSavingInq] = useState(false);
  const [assigningRepId, setAssigningRepId] = useState<string | null>(null);

  // Sales State
  const [salesSubTab, setSalesSubTab] = useState<'quotations' | 'targets' | 'commission'>(
    'quotations'
  );
  const [showTargetForm, setShowTargetForm] = useState(false);
  const [targetStaffName, setTargetStaffName] = useState('');
  const [targetStaffEmail, setTargetStaffEmail] = useState('');
  const [targetPeriod, setTargetPeriod] = useState(
    `${new Date().getFullYear()}-Q${Math.floor(new Date().getMonth() / 3) + 1}`
  );
  const [targetRevenueUsd, setTargetRevenueUsd] = useState(120000);
  const [achievedRevenueUsd, setAchievedRevenueUsd] = useState(0);
  const [targetUnits, setTargetUnits] = useState(10);
  const [soldUnits, setSoldUnits] = useState(0);
  const [targetCommPct, setTargetCommPct] = useState(2.5);
  const [targetNotes, setTargetNotes] = useState('');
  const [savingTarget, setSavingTarget] = useState(false);

  // Commission Calculator State (Managers/Owner only)
  const [calcDealCifUsd, setCalcDealCifUsd] = useState(24500);
  const [calcMarginUsd, setCalcMarginUsd] = useState(2200);
  const [calcBasis, setCalcBasis] = useState<'cif' | 'margin'>('margin');
  const [calcRatePct, setCalcRatePct] = useState(12);
  const [calcDealsCount, setCalcDealsCount] = useState(4);
  const [calcBonusUsd, setCalcBonusUsd] = useState(300);

  // Quotation Builder State
  const customerUsers = useMemo(() => {
    const base = users.filter((u) => !u.archived && (u.role === 'customer' || u.role === 'dealer'));
    if (!isSalesRepOnly || !currentUser) return base;
    return base.filter(
      (u) =>
        !u.assignedRepEmail ||
        u.assignedRepEmail.toLowerCase() === currentUser.email.toLowerCase()
    );
  }, [users, isSalesRepOnly, currentUser]);

  const [qCustomerId, setQCustomerId] = useState(customerUsers[0]?.uid || '');
  const [qSourcingId, setQSourcingId] = useState('');
  const [qVehicleId, setQVehicleId] = useState(vehicles[0]?.id || '');
  const [qTitle, setQTitle] = useState(
    vehicles[0] ? `${vehicles[0].year} ${vehicles[0].make} ${vehicles[0].model}` : ''
  );
  const [qStockCode, setQStockCode] = useState(vehicles[0]?.stockCode || '');
  const [qPortId, setQPortId] = useState('southampton-uk');
  const [qFobJpy, setQFobJpy] = useState(
    vehicles[0] ? getVehicleFixedPriceJpy(vehicles[0], jpyRate) : Math.round(18500 * jpyRate)
  );
  const [qAuctionFeeJpy, setQAuctionFeeJpy] = useState(85000);
  const [qExportDocsJpy, setQExportDocsJpy] = useState(38000);
  const [qJevicJpy, setQJevicJpy] = useState(43000);
  const [qFreightJpy, setQFreightJpy] = useState(220000);
  const [qInsuranceJpy, setQInsuranceJpy] = useState(47000);
  const [qMaxBidJpy, setQMaxBidJpy] = useState(
    vehicles[0] ? getVehicleFixedPriceJpy(vehicles[0], jpyRate) : Math.round(19000 * jpyRate)
  );
  const [qNotes, setQNotes] = useState(
    'Fixed fees: Export Docs & Inspection. Variable estimates: Auction Hammer (capped by Max Bid Ceiling) & Sea Freight.'
  );
  const [savingQuote, setSavingQuote] = useState(false);

  // Distinct Destination Countries across inquiries & customers
  const destinationCountries = useMemo(() => {
    const set = new Set<string>();
    for (const i of scopedInquiries) {
      if (i.buyerCountry?.trim()) set.add(i.buyerCountry.trim());
    }
    for (const c of customerUsers) {
      if (c.country?.trim()) set.add(c.country.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [scopedInquiries, customerUsers]);

  const filteredCustomers = useMemo(() => {
    const q = crmSearch.trim().toLowerCase();
    return customerUsers.filter((c) => {
      if (repFilter !== 'all') {
        if (repFilter === 'unassigned') {
          if (c.assignedRepUid || c.assignedRepName) return false;
        } else if (c.assignedRepUid !== repFilter) {
          return false;
        }
      }
      if (countryFilter !== 'all') {
        if ((c.country || '').trim().toLowerCase() !== countryFilter.toLowerCase()) return false;
      }
      if (!q) return true;
      return (
        c.displayName.toLowerCase().includes(q) ||
        c.companyName.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        c.country.toLowerCase().includes(q)
      );
    });
  }, [customerUsers, crmSearch, repFilter, countryFilter]);

  const filteredInquiries = useMemo(() => {
    const q = crmSearch.trim().toLowerCase();
    return scopedInquiries.filter((i) => {
      if (stageFilter !== 'all') {
        if (stageFilter === 'reservation') {
          if (i.type !== 'reservation' && i.status !== 'deposit_confirmed') return false;
        } else if (i.status !== stageFilter) {
          return false;
        }
      }
      if (repFilter !== 'all') {
        if (repFilter === 'unassigned') {
          if (i.assignedRepUid || i.assignedRepName) return false;
        } else if (i.assignedRepUid !== repFilter) {
          return false;
        }
      }
      if (countryFilter !== 'all') {
        if ((i.buyerCountry || '').trim().toLowerCase() !== countryFilter.toLowerCase()) {
          return false;
        }
      }
      if (!q) return true;
      return (
        i.buyerName.toLowerCase().includes(q) ||
        i.buyerEmail.toLowerCase().includes(q) ||
        (i.buyerPhone || '').toLowerCase().includes(q) ||
        i.buyerCountry.toLowerCase().includes(q) ||
        i.destinationPortName.toLowerCase().includes(q) ||
        i.vehicleTitle.toLowerCase().includes(q) ||
        i.vehicleStockCode.toLowerCase().includes(q) ||
        i.trackingCode.toLowerCase().includes(q)
      );
    });
  }, [scopedInquiries, crmSearch, stageFilter, repFilter, countryFilter]);

  const filteredKyc = useMemo(() => {
    const q = crmSearch.trim().toLowerCase();
    if (!q) return kycSubmissions;
    return kycSubmissions.filter(
      (k) =>
        k.customerName.toLowerCase().includes(q) ||
        (k.companyName || '').toLowerCase().includes(q) ||
        (k.customerEmail || '').toLowerCase().includes(q) ||
        (k.docCategory || '').toLowerCase().includes(q)
    );
  }, [kycSubmissions, crmSearch]);

  const hasActiveFilters =
    crmSearch.trim() !== '' ||
    stageFilter !== 'all' ||
    repFilter !== 'all' ||
    countryFilter !== 'all';

  const resetCrmFilters = () => {
    setCrmSearch('');
    setStageFilter('all');
    setRepFilter('all');
    setCountryFilter('all');
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || !isSuperAdmin) return;
    setDeletingCrmItem(true);
    try {
      const actorName = currentUser?.displayName || currentUser?.email || 'Super Admin';
      if (pendingDelete.kind === 'inquiry') {
        await permanentlyDeleteInquiry({
          inquiry: pendingDelete.item,
          actorRole: currentRole,
          actorName,
        });
        onToast?.(
          `Permanently deleted inquiry ${pendingDelete.item.trackingCode} (${pendingDelete.item.buyerName}).`
        );
      } else if (pendingDelete.kind === 'client') {
        await permanentlyDeleteClientProfile({
          client: pendingDelete.item,
          actorRole: currentRole,
          actorName,
        });
        onToast?.(
          `Permanently deleted client "${pendingDelete.item.companyName || pendingDelete.item.displayName}".`
        );
      } else if (pendingDelete.kind === 'kyc') {
        await permanentlyDeleteKycSubmission({
          kyc: pendingDelete.item,
          actorRole: currentRole,
          actorName,
        });
        onToast?.(`Permanently deleted KYC record for ${pendingDelete.item.customerName}.`);
      }
      setPendingDelete(null);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to delete record.');
    } finally {
      setDeletingCrmItem(false);
    }
  };

  const exportSalesCsv = () => {
    const rows = [
      ['Quote Number', 'Customer', 'Vehicle', 'Port', 'Total CIF (USD)', 'Max Bid (USD)', 'Status'],
      ...quotations.map((q) => [
        q.quoteNumber,
        q.customerCompany || q.customerName,
        q.vehicleTitle,
        q.destinationPortName,
        String(q.totalCifUsd),
        String(q.authorizedMaxBidUsd),
        q.status,
      ]),
    ];
    const csv = rows
      .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auzio-sales-quotations-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const singleDealCommissionUsd =
    ((calcBasis === 'cif' ? calcDealCifUsd : calcMarginUsd) * calcRatePct) / 100;
  const projectedMonthlyCommissionUsd = singleDealCommissionUsd * calcDealsCount + calcBonusUsd;

  const activeDetailCustomer = useMemo(() => {
    if (!selectedCustomerUid) return null;
    return users.find((u) => u.uid === selectedCustomerUid) || selectedFallbackCustomer;
  }, [selectedCustomerUid, users, selectedFallbackCustomer]);

  const openCustomerPage = (cust: UserProfile, tab: CustomerPageTab = 'cars') => {
    setSelectedFallbackCustomer(cust);
    setSelectedCustomerUid(cust.uid);
    setSelectedCustomerTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenCustomerFromLead = async (inq: Inquiry) => {
    if (openingLeadCustomerId) return;
    const emailLower = (inq.buyerEmail || '').trim().toLowerCase();
    const phoneDigits = (inq.buyerPhone || '').replace(/[^\d]/g, '');
    const nameLower = (inq.buyerName || '').trim().toLowerCase();

    const matched = customerUsers.find((c) => {
      if (inq.convertedCustomerId && c.uid === inq.convertedCustomerId) return true;
      if (emailLower && (c.email || '').trim().toLowerCase() === emailLower) return true;
      if (phoneDigits.length >= 7) {
        const cDigits = (c.phone || '').replace(/[^\d]/g, '');
        if (cDigits.length >= 7 && cDigits.slice(-9) === phoneDigits.slice(-9)) return true;
      }
      if (nameLower && (c.displayName || '').trim().toLowerCase() === nameLower) return true;
      return false;
    });

    if (matched) {
      openCustomerPage(matched, 'cars');
      return;
    }

    // Automatically register this lead as a customer so we can immediately track cars, payments & logistics
    setOpeningLeadCustomerId(inq.id);
    try {
      const safeDigits = phoneDigits || Date.now().toString();
      const safeEmail =
        emailLower || `wa-${safeDigits.slice(-10)}@client.auziotraders.local`;
      const matchedPort = GLOBAL_PORTS.find(
        (p) =>
          p.id === inq.destinationPortId ||
          p.name.toLowerCase() === (inq.destinationPortName || '').toLowerCase()
      );
      const portId = matchedPort?.id || inq.destinationPortId || 'southampton-uk';
      const repUidToAssign = inq.assignedRepUid || currentUser?.uid || '';
      const repNameToAssign = inq.assignedRepName || currentUser?.displayName || 'Admin';
      const repEmailToAssign = inq.assignedRepEmail || currentUser?.email || '';

      const newUid = await createSalesRepCustomer({
        displayName: inq.buyerName || 'Customer',
        companyName: inq.buyerName || 'Customer',
        email: safeEmail,
        phone: inq.buyerPhone || '',
        country: inq.buyerCountry || matchedPort?.country || 'United Kingdom',
        defaultPortId: portId,
        repNotes: [inq.message, inq.adminNotes].filter(Boolean).join(' · '),
        accountType: 'customer',
        repUid: repUidToAssign,
        repName: repNameToAssign,
        repEmail: repEmailToAssign,
        teamLeadUid: currentUser?.teamLeadUid,
        actorRole: currentRole,
      });

      const fallbackProfile: UserProfile = {
        uid: newUid,
        email: safeEmail,
        displayName: inq.buyerName || 'Customer',
        companyName: inq.buyerName || 'Customer',
        phone: inq.buyerPhone || '',
        country: inq.buyerCountry || matchedPort?.country || 'United Kingdom',
        defaultPortId: portId,
        consigneeAddress: '',
        role: 'customer',
        verified: false,
        assignedRepUid: repUidToAssign,
        assignedRepName: repNameToAssign,
        assignedRepEmail: repEmailToAssign,
        repNotes: [inq.message, inq.adminNotes].filter(Boolean).join(' · '),
        accountStatus: 'active',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      onToast?.(`Opened customer workspace for "${fallbackProfile.displayName}".`);
      openCustomerPage(fallbackProfile, 'cars');
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Could not open customer profile.'
      );
    } finally {
      setOpeningLeadCustomerId(null);
    }
  };

  // =========================================================================
  // CRM & LEADS MODE (Clean Enterprise Light Mode)
  // =========================================================================
  if (mode === 'crm') {
    if (activeDetailCustomer) {
      return (
        <div className="w-full max-w-[1600px] mx-auto">
          <SalesRepCustomerDetailPage
            key={`${activeDetailCustomer.uid}-${selectedCustomerTab}`}
            customer={activeDetailCustomer}
            initialTab={selectedCustomerTab}
            backLabel="Back to CRM & Customers"
            onBack={() => {
              setSelectedCustomerUid(null);
              setSelectedFallbackCustomer(null);
            }}
            role={currentRole}
            repUid={activeDetailCustomer.assignedRepUid || currentUser?.uid || ''}
            repName={activeDetailCustomer.assignedRepName || currentUser?.displayName || 'Staff'}
            teamLeadUid={currentUser?.teamLeadUid}
            fxRates={fxRates}
            settings={companySettings || DEFAULT_COMPANY_SETTINGS}
            myOrders={orders}
            allOrders={orders}
            documents={documents}
            onNotify={(msg) => onToast?.(msg)}
          />
        </div>
      );
    }

    const dealerCount = customerUsers.filter((u) => u.role === 'dealer').length;
    const verifiedCount = customerUsers.filter((u) => u.verified).length;
    const newLeadsCount = scopedInquiries.filter((i) => i.status === 'received').length;
    const activeOrders = orders.filter((o) => !o.archived);

    return (
      <div className="w-full max-w-[1600px] mx-auto space-y-5">
        {/* Crisp Light-Mode Enterprise Header */}
        <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-[#0F172A] tracking-tight">
              CRM &amp; Customer Management
            </h2>
            <p className="text-sm text-[#64748B] mt-1">
              Manage buyer inquiries, registered dealers, follow-up logs, sales rep assignments,
              and direct quote/order conversion.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canCreate && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setEditingLeadModal(null);
                    setShowAddLead(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg shadow-sm transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add Lead
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCrmSubTab('customers');
                    setShowQuickAddClients(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-[#0F172A] bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] rounded-lg transition-colors cursor-pointer"
                >
                  <Table2 className="w-4 h-4 text-[#475569]" />
                  Quick Add Multiple Clients
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCrmSubTab('customers');
                    setShowAddClient(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-white bg-[#0F172A] hover:bg-[#1E293B] rounded-lg transition-colors cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  Add Client / Dealer
                </button>
              </>
            )}
          </div>
        </div>

        {/* 4 Crisp White KPI Summary Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-5">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
              Total Buyer Accounts
            </div>
            <div className="text-2xl font-bold text-[#0F172A] mt-1.5 tabular-nums">
              {customerUsers.length}
            </div>
            <div className="text-xs text-[#64748B] mt-1">
              {dealerCount} dealer partner{dealerCount === 1 ? '' : 's'} · {verifiedCount} verified
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-5">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
              New Unworked Leads
            </div>
            <div className="text-2xl font-bold text-[#DC2626] mt-1.5 tabular-nums">
              {newLeadsCount}
            </div>
            <div className="text-xs text-[#64748B] mt-1">
              Of {scopedInquiries.length} active pipeline inquir
              {scopedInquiries.length === 1 ? 'y' : 'ies'}
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-5">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
              Active Sourcing Requests
            </div>
            <div className="text-2xl font-bold text-[#0F172A] mt-1.5 tabular-nums">
              {sourcingRequests.filter((r) => r.status !== 'closed').length}
            </div>
            <div className="text-xs text-[#64748B] mt-1">
              {sourcingRequests.filter((r) => r.status === 'new').length} awaiting auction options
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-5">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">
              Active Export Orders
            </div>
            <div className="text-2xl font-bold text-[#059669] mt-1.5 tabular-nums">
              {activeOrders.length}
            </div>
            <div className="text-xs text-[#64748B] mt-1">
              {fmt(activeOrders.reduce((s, o) => s + (o.totalCifUsd || 0), 0))} total CIF value
            </div>
          </div>
        </div>

        {/* Sub-Navigation Tabs + Full-Width Filter Bar */}
        <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setCrmSubTab('leads')}
                className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                  crmSubTab === 'leads'
                    ? 'bg-[#DC2626] text-white shadow-sm'
                    : 'bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                }`}
              >
                Leads &amp; Inquiries ({scopedInquiries.length})
              </button>
              <button
                type="button"
                onClick={() => setCrmSubTab('customers')}
                className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                  crmSubTab === 'customers'
                    ? 'bg-[#DC2626] text-white shadow-sm'
                    : 'bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                }`}
              >
                Customers &amp; Dealers ({customerUsers.length})
              </button>
              {canReviewKyc && (
                <button
                  type="button"
                  onClick={() => setCrmSubTab('kyc')}
                  className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                    crmSubTab === 'kyc'
                      ? 'bg-[#DC2626] text-white shadow-sm'
                      : 'bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                  }`}
                >
                  KYC Review ({kycSubmissions.filter((k) => k.status !== 'approved').length})
                </button>
              )}
            </div>

            {isSuperAdmin && (
              <span className="text-xs font-medium text-[#64748B] bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-1 rounded-md">
                Super Admin Mode · Full Edit &amp; Delete Enabled
              </span>
            )}
          </div>

          {/* Expanded Full-Width Filter Row */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            <div className="relative md:col-span-5">
              <Search className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={crmSearch}
                onChange={(e) => setCrmSearch(e.target.value)}
                placeholder={
                  crmSubTab === 'leads'
                    ? 'Search inquiries by buyer, AUZ code, phone, port, or vehicle...'
                    : crmSubTab === 'customers'
                      ? 'Search clients by name, company, email, phone, or country...'
                      : 'Search KYC queue by buyer name, company, or document...'
                }
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#0F172A]"
              />
            </div>

            {crmSubTab === 'leads' && (
              <div className="md:col-span-2">
                <select
                  aria-label="Filter by Lead Stage"
                  value={stageFilter}
                  onChange={(e) => setStageFilter(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
                >
                  <option value="all">All Stages</option>
                  <option value="received">New Lead</option>
                  <option value="contacted">Contacted</option>
                  <option value="proforma_issued">Proforma Sent</option>
                  <option value="reservation">Reservation</option>
                  <option value="inspection_passed">Inspection Passed</option>
                  <option value="vessel_booked">Vessel Booked</option>
                  <option value="shipped">Shipped / Converted</option>
                  <option value="cancelled">Closed / Lost</option>
                </select>
              </div>
            )}

            {crmSubTab !== 'kyc' && (
              <>
                <div className={crmSubTab === 'leads' ? 'md:col-span-2' : 'md:col-span-3'}>
                  <select
                    aria-label="Filter by Assigned Sales Rep"
                    value={repFilter}
                    onChange={(e) => setRepFilter(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
                  >
                    <option value="all">All Sales Reps</option>
                    <option value="unassigned">Unassigned</option>
                    {staffRepOptions.map((rep) => (
                      <option key={rep.uid} value={rep.uid}>
                        {rep.displayName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className={crmSubTab === 'leads' ? 'md:col-span-2' : 'md:col-span-3'}>
                  <select
                    aria-label="Filter by Destination Country"
                    value={countryFilter}
                    onChange={(e) => setCountryFilter(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
                  >
                    <option value="all">All Countries</option>
                    {destinationCountries.map((country) => (
                      <option key={country} value={country}>
                        {country}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {hasActiveFilters && (
              <div className="md:col-span-1 flex justify-end">
                <button
                  type="button"
                  onClick={resetCrmFilters}
                  className="inline-flex items-center gap-1 px-3 py-2.5 text-xs font-semibold text-[#475569] hover:text-[#0F172A] bg-[#F8FAFC] border border-[#E2E8F0] hover:bg-[#F1F5F9] rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
              </div>
            )}
          </div>
        </div>

        {/* ================================================================= */}
        {/* TAB 1: LEADS & INQUIRIES                                          */}
        {/* ================================================================= */}
        {crmSubTab === 'leads' && (
          <div className="space-y-3">
            {filteredInquiries.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-12 text-center space-y-3">
                <p className="text-sm font-medium text-[#475569]">
                  No buyer inquiries match your current filter.
                </p>
                <p className="text-xs text-[#64748B]">
                  Incoming public quote requests, 48-hour vehicle holds, and manual leads appear
                  here in real time.
                </p>
                {canCreate && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingLeadModal(null);
                      setShowAddLead(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add Manual Lead
                  </button>
                )}
              </div>
            ) : (
              filteredInquiries.map((inq) => {
                const isFollowUpOpen = followUpInquiryId === inq.id;
                const waHref = buildWhatsAppHref(inq);
                const statusLabel =
                  INQUIRY_STATUSES.find((s) => s.value === inq.status)?.label || inq.status;
                const historyList = Array.isArray(inq.followUpHistory) ? inq.followUpHistory : [];

                return (
                  <div
                    key={inq.id}
                    onClick={() => void handleOpenCustomerFromLead(inq)}
                    className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-5 space-y-4 hover:border-[#0B1426]/40 hover:bg-[#FAFBFD] transition-colors cursor-pointer group"
                  >
                    {/* Card Top Row: Badges + Title + Super Admin Edit/Delete */}
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="tabular-nums text-xs font-bold text-[#DC2626] tracking-wide">
                            {inq.trackingCode}
                          </span>
                          <span
                            className={`px-2 py-0.5 text-[11px] font-semibold uppercase rounded-md border ${
                              inq.type === 'reservation'
                                ? 'bg-[#EEF2FF] text-[#4338CA] border-[#C7D2FE]'
                                : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                            }`}
                          >
                            {inq.type === 'reservation' ? 'Reservation' : 'Inquiry'}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 text-[11px] font-semibold rounded-md border ${getLeadStatusBadgeStyle(
                              inq.status
                            )}`}
                          >
                            {statusLabel}
                          </span>
                          {inq.nextFollowUpDate && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A] tabular-nums">
                              <CalendarClock className="w-3 h-3" />
                              Follow-up: {inq.nextFollowUpDate}
                            </span>
                          )}
                        </div>

                        <h3 className="text-base font-bold text-[#0F172A] group-hover:text-[#C8102E] transition-colors leading-snug inline-flex flex-wrap items-center gap-1">
                          <span>{inq.buyerName}</span>
                          <ChevronRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#C8102E] group-hover:translate-x-0.5 transition-all shrink-0" />
                          <span className="font-normal text-[#94A3B8]">—</span>{' '}
                          <span className="text-[#1E293B]">{inq.vehicleTitle}</span>
                          {inq.vehicleStockCode && (
                            <span className="ml-2 text-xs font-semibold text-[#64748B] tabular-nums">
                              [{inq.vehicleStockCode}]
                            </span>
                          )}
                        </h3>

                        {/* Contact & Port Details with Clickable WhatsApp & Email */}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#475569]">
                          {inq.buyerEmail && (
                            <a
                              href={`mailto:${inq.buyerEmail}?subject=${encodeURIComponent(
                                `Auzio Traders Inquiry ${inq.trackingCode} — ${inq.vehicleTitle}`
                              )}`}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1.5 text-[#334155] hover:text-[#0F172A] hover:underline"
                            >
                              <Mail className="w-3.5 h-3.5 text-[#64748B]" />
                              {inq.buyerEmail}
                            </a>
                          )}

                          {inq.buyerPhone && (
                            <a
                              href={waHref || `tel:${inq.buyerPhone}`}
                              target={waHref ? '_blank' : undefined}
                              rel={waHref ? 'noopener noreferrer' : undefined}
                              onClick={(e) => e.stopPropagation()}
                              title="Open WhatsApp chat with pre-filled inquiry greeting"
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] hover:bg-[#D1FAE5] font-semibold tabular-nums transition-colors"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              {inq.buyerPhone}
                            </a>
                          )}

                          <span className="text-[#475569]">
                            Destination:{' '}
                            <strong className="font-semibold text-[#0F172A]">
                              {inq.destinationPortName}
                            </strong>{' '}
                            ({inq.buyerCountry || '—'})
                          </span>

                          {inq.quotedCifUsd > 0 && (
                            <span className="tabular-nums font-bold text-[#0F172A]">
                              Quoted CIF: {fmt(inq.quotedCifUsd)}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Top-Right Controls: Assigned Rep Selector + STRICT Super Admin-Only Edit & Delete */}
                      <div
                        className="flex flex-wrap items-center gap-2 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-1.5">
                          <label
                            htmlFor={`rep-select-${inq.id}`}
                            className="text-[11px] font-semibold text-[#64748B]"
                          >
                            Rep:
                          </label>
                          <select
                            id={`rep-select-${inq.id}`}
                            disabled={assigningRepId === inq.id}
                            value={inq.assignedRepUid || ''}
                            onChange={async (e) => {
                              const nextUid = e.target.value;
                              const rep = staffRepOptions.find((r) => r.uid === nextUid) || null;
                              setAssigningRepId(inq.id);
                              try {
                                await assignInquirySalesRep({
                                  inquiry: inq,
                                  repUid: rep?.uid || '',
                                  repName: rep?.displayName || '',
                                  repEmail: rep?.email || '',
                                  actorRole: currentRole,
                                  actorName:
                                    currentUser?.displayName || currentUser?.email || 'Staff',
                                });
                                onToast?.(
                                  rep
                                    ? `Assigned ${inq.trackingCode} to ${rep.displayName}.`
                                    : `Cleared sales rep assignment on ${inq.trackingCode}.`
                                );
                              } catch (err) {
                                onToast?.(
                                  err instanceof Error
                                    ? err.message
                                    : 'Failed to update sales rep.'
                                );
                              } finally {
                                setAssigningRepId(null);
                              }
                            }}
                            className="px-2.5 py-1.5 text-xs font-medium bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A] max-w-[165px]"
                          >
                            <option value="">Unassigned</option>
                            {staffRepOptions.map((rep) => (
                              <option key={rep.uid} value={rep.uid}>
                                {rep.displayName}
                              </option>
                            ))}
                          </select>
                        </div>

                        {isSuperAdmin && (
                          <div className="flex items-center gap-1 pl-1 border-l border-[#E2E8F0]">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingLeadModal(inq);
                                setShowAddLead(true);
                              }}
                              title="Edit Inquiry (Super Admin Only)"
                              aria-label={`Edit inquiry ${inq.trackingCode}`}
                              className="p-1.5 text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded-lg border border-transparent hover:border-[#E2E8F0] transition-colors cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDelete({ kind: 'inquiry', item: inq })}
                              title="Permanently Delete Inquiry (Super Admin Only)"
                              aria-label={`Delete inquiry ${inq.trackingCode}`}
                              className="p-1.5 text-[#DC2626] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg border border-transparent hover:border-[#FECACA] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Buyer Message & Latest Follow-up Notes */}
                    {(inq.message || (inq.adminNotes && !isFollowUpOpen)) && (
                      <div className="space-y-2">
                        {inq.message && (
                          <p className="text-xs text-[#334155] bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 py-2">
                            <span className="font-semibold text-[#0F172A]">Buyer Message:</span>{' '}
                            &ldquo;{inq.message}&rdquo;
                          </p>
                        )}
                        {inq.adminNotes && !isFollowUpOpen && (
                          <p className="text-xs text-[#065F46] bg-[#ECFDF5] border border-[#A7F3D0] rounded-lg px-3 py-2">
                            <span className="font-semibold">Latest Follow-up Note:</span>{' '}
                            {inq.adminNotes}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Action Bar: AI Follow-up, Update Follow-up, Crimson Create Quote / Order */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#F1F5F9]">
                      <div className="text-[11px] text-[#64748B] flex items-center gap-2">
                        <Clock className="w-3.5 h-3.5 text-[#94A3B8]" />
                        <span>Received {formatDateTime(inq.createdAt)}</span>
                        {historyList.length > 0 && (
                          <span>
                            · {historyList.length} follow-up log
                            {historyList.length === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>

                      <div
                        className="flex flex-wrap items-center gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={openingLeadCustomerId === inq.id}
                          onClick={() => void handleOpenCustomerFromLead(inq)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B1426] hover:bg-[#1E293B] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                        >
                          <Users className="w-3.5 h-3.5" />
                          {openingLeadCustomerId === inq.id ? 'Opening...' : 'Open Customer Page'}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onOpenAiFollowup(
                              `Draft a professional, concise follow-up email and WhatsApp message to ${inq.buyerName} (${inq.buyerCountry}) regarding their inquiry ${inq.trackingCode} for ${inq.vehicleTitle} shipping to ${inq.destinationPortName}. Quoted CIF: $${inq.quotedCifUsd.toLocaleString()} USD. Buyer notes: "${inq.message || 'Interested in export quotation'}".`
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F172A] bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] rounded-lg transition-colors cursor-pointer"
                        >
                          <Bot className="w-3.5 h-3.5 text-[#DC2626]" />
                          AI Follow-up
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (isFollowUpOpen) {
                              setFollowUpInquiryId(null);
                            } else {
                              setFollowUpInquiryId(inq.id);
                              setInqStatusDraft(inq.status);
                              setInqNotesDraft(inq.adminNotes || '');
                              setInqNextDateDraft(inq.nextFollowUpDate || '');
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F172A] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-lg transition-colors cursor-pointer"
                        >
                          <Phone className="w-3.5 h-3.5 text-[#475569]" />
                          {isFollowUpOpen ? 'Close Follow-up' : 'Update Follow-up'}
                        </button>

                        {canCreate && (
                          <button
                            type="button"
                            onClick={() => setConvertingInquiry(inq)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg shadow-sm transition-colors cursor-pointer"
                          >
                            <ArrowRightCircle className="w-3.5 h-3.5" />
                            Create Quote / Order
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Inline Follow-up Update Form + Timestamped History */}
                    {isFollowUpOpen && (
                      <div
                        className="p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl space-y-4"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            setSavingInq(true);
                            try {
                              await updateInquiryFollowUp({
                                inquiry: inq,
                                status: inqStatusDraft,
                                adminNotes: inqNotesDraft,
                                nextFollowUpDate: inqNextDateDraft,
                                actorRole: currentRole,
                                actorName:
                                  currentUser?.displayName || currentUser?.email || 'Sales Rep',
                                actorUid: currentUser?.uid || '',
                              });
                              onToast?.(
                                `Logged follow-up for ${inq.trackingCode} (${inq.buyerName}).`
                              );
                              setFollowUpInquiryId(null);
                            } catch (err) {
                              onToast?.(
                                err instanceof Error ? err.message : 'Failed to save follow-up.'
                              );
                            } finally {
                              setSavingInq(false);
                            }
                          }}
                          className="space-y-3"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                            <div className="sm:col-span-3">
                              <label className="block text-xs font-semibold text-[#334155] mb-1">
                                Pipeline Stage
                              </label>
                              <select
                                value={inqStatusDraft}
                                onChange={(e) =>
                                  setInqStatusDraft(e.target.value as OrderMilestone)
                                }
                                className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                              >
                                {INQUIRY_STATUSES.map((s) => (
                                  <option key={s.value} value={s.value}>
                                    {s.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="sm:col-span-3">
                              <label className="block text-xs font-semibold text-[#334155] mb-1">
                                Next Follow-up Date
                              </label>
                              <input
                                type="date"
                                value={inqNextDateDraft}
                                onChange={(e) => setInqNextDateDraft(e.target.value)}
                                className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] tabular-nums"
                              />
                            </div>
                            <div className="sm:col-span-6">
                              <label className="block text-xs font-semibold text-[#334155] mb-1">
                                Follow-up &amp; Call Log Note
                              </label>
                              <input
                                type="text"
                                value={inqNotesDraft}
                                onChange={(e) => setInqNotesDraft(e.target.value)}
                                placeholder="e.g., Called via WhatsApp, sent proforma invoice, awaiting deposit..."
                                className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                              />
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="submit"
                              disabled={savingInq}
                              className="px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer disabled:opacity-60"
                            >
                              {savingInq ? 'Saving...' : 'Save Follow-up Update'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setFollowUpInquiryId(null)}
                              className="px-3 py-2 text-xs font-semibold text-[#475569] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-lg cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </form>

                        {historyList.length > 0 && (
                          <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
                            <div className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                              Follow-up History ({historyList.length})
                            </div>
                            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                              {historyList.map((entry, idx) => (
                                <div
                                  key={`${entry.timestamp}-${idx}`}
                                  className="text-xs bg-white border border-[#E2E8F0] rounded-lg px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
                                >
                                  <div className="text-[#0F172A]">
                                    <span className="font-semibold">{entry.actorName}</span>:{' '}
                                    {entry.note}
                                    {entry.nextFollowUpDate && (
                                      <span className="ml-2 text-[#B45309] font-medium">
                                        (Next: {entry.nextFollowUpDate})
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-[#64748B] tabular-nums shrink-0">
                                    {INQUIRY_STATUSES.find((s) => s.value === entry.stage)?.label ||
                                      entry.stage}{' '}
                                    · {formatDateTime(entry.timestamp)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: CUSTOMERS & DEALERS                                        */}
        {/* ================================================================= */}
        {crmSubTab === 'customers' && (
          <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm overflow-x-auto">
            {filteredCustomers.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm text-[#64748B]">
                  No registered customers or dealers match your filter.
                </p>
                {canCreate && (
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddClient(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" /> Add First Client / Dealer
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowQuickAddClients(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-[#0F172A] bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] rounded-lg cursor-pointer"
                    >
                      <Table2 className="w-4 h-4" /> Quick Add Multiple
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs uppercase text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3">Customer / Company</th>
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3">Type &amp; Status</th>
                    <th className="px-4 py-3">Country &amp; Port</th>
                    <th className="px-4 py-3">Assigned Rep</th>
                    <th className="px-4 py-3 text-right">Advance Credit (JPY)</th>
                    <th className="px-4 py-3 text-right">Orders / Value</th>
                    {isSuperAdmin && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filteredCustomers.map((c) => {
                    const custOrders = orders.filter((o) => !o.archived && o.customerId === c.uid);
                    const totalSpend = custOrders.reduce((s, o) => s + (o.totalCifUsd || 0), 0);
                    const creditJpy = Number(c.openingBalanceJpy) || 0;
                    const phoneDigits = (c.phone || '').replace(/[^0-9]/g, '');
                    return (
                      <tr
                        key={c.uid}
                        onClick={() => openCustomerPage(c, 'cars')}
                        className="hover:bg-[#F8FAFC] transition-colors cursor-pointer group"
                      >
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-[#0F172A] group-hover:text-[#C8102E] transition-colors flex items-center gap-1.5">
                            <span>{c.companyName || c.displayName}</span>
                            {c.verified && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                            )}
                            <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8] group-hover:text-[#C8102E] group-hover:translate-x-0.5 transition-all shrink-0" />
                          </div>
                          <div className="text-xs text-[#64748B]">{c.displayName}</div>
                        </td>
                        <td
                          className="px-4 py-3.5 text-xs text-[#475569] space-y-0.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div>
                            {c.email ? (
                              <a
                                href={`mailto:${c.email}`}
                                className="hover:text-[#0F172A] hover:underline"
                              >
                                {c.email}
                              </a>
                            ) : (
                              '—'
                            )}
                          </div>
                          <div className="tabular-nums">
                            {phoneDigits ? (
                              <a
                                href={`https://wa.me/${phoneDigits}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#047857] hover:underline font-medium"
                              >
                                <MessageCircle className="w-3 h-3" />
                                {c.phone}
                              </a>
                            ) : (
                              <span className="text-[#64748B]">{c.phone || '—'}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold uppercase border ${
                                c.role === 'dealer'
                                  ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
                                  : 'bg-[#F8FAFC] text-[#334155] border-[#E2E8F0]'
                              }`}
                            >
                              {c.role === 'dealer' ? 'Dealer Partner' : 'Individual Buyer'}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                c.verified
                                  ? 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]'
                                  : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                              }`}
                            >
                              {c.verified ? 'Verified' : 'Pending KYC'}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#334155]">
                          <div className="font-medium text-[#0F172A]">{c.country || 'Not set'}</div>
                          <div className="text-[#64748B]">
                            {c.defaultPortId ? getPortById(c.defaultPortId).name : '—'}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#334155]">
                          {c.assignedRepName || 'Unassigned'}
                        </td>
                        <td className="px-4 py-3.5 text-right tabular-nums text-xs">
                          {creditJpy > 0 ? (
                            <span className="font-semibold text-[#047857]">
                              ¥{creditJpy.toLocaleString()}
                            </span>
                          ) : (
                            <span className="text-[#94A3B8]">¥0</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right tabular-nums text-xs">
                          <div className="font-bold text-[#0F172A]">{fmt(totalSpend)}</div>
                          <div className="text-[#64748B]">
                            {custOrders.length} order{custOrders.length === 1 ? '' : 's'}
                          </div>
                        </td>
                        {isSuperAdmin && (
                          <td
                            className="px-4 py-3.5 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setEditingClientModal(c)}
                                title="Edit Client (Super Admin Only)"
                                aria-label={`Edit client ${c.displayName}`}
                                className="p-1.5 text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded-lg transition-colors cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDelete({ kind: 'client', item: c })}
                                title="Permanently Delete Client (Super Admin Only)"
                                aria-label={`Delete client ${c.displayName}`}
                                className="p-1.5 text-[#DC2626] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 3: KYC REVIEW QUEUE                                           */}
        {/* ================================================================= */}
        {crmSubTab === 'kyc' && canReviewKyc && (
          <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0F172A]">
                  Customer KYC Verification Queue
                </h3>
                <p className="text-xs text-[#64748B]">
                  Review uploaded buyer IDs and dealer trade registrations (Pending → Under Review →
                  Approved / Rejected).
                </p>
              </div>
            </div>
            {filteredKyc.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#64748B]">
                No customer KYC documents match your filter.
              </div>
            ) : (
              <div className="divide-y divide-[#E2E8F0]">
                {filteredKyc.map((kyc) => (
                  <div
                    key={kyc.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs hover:bg-[#F8FAFC] transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#0F172A] text-sm">{kyc.customerName}</span>
                        <span
                          className={`px-2 py-0.5 rounded-md font-semibold uppercase text-[11px] border ${getKycStatusBadgeStyle(
                            kyc.status
                          )}`}
                        >
                          {kyc.status.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="text-[#475569]">
                        {kyc.companyName || kyc.customerEmail || 'Dealer Account'} · Document:{' '}
                        <strong className="text-[#0F172A]">
                          {(kyc.docCategory || 'ID / Business KYC').replace(/_/g, ' ')}
                        </strong>{' '}
                        ({kyc.idDocumentName || kyc.fileName || 'Document'})
                      </div>
                      <div className="text-[#64748B]">
                        Submitted {formatDateTime(kyc.createdAt)}
                        {kyc.reviewNote || kyc.reviewerNote
                          ? ` · Note: ${kyc.reviewNote || kyc.reviewerNote}`
                          : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(kyc.idDocumentUrl || kyc.fileUrl) && (
                        <a
                          href={kyc.idDocumentUrl || kyc.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-lg border border-[#CBD5E1] text-[#0F172A] font-semibold bg-white hover:bg-[#F8FAFC]"
                        >
                          View File
                        </a>
                      )}
                      {kyc.status !== 'under_review' && kyc.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await reviewCustomerKyc({
                              kyc,
                              nextStatus: 'under_review',
                              note: 'Marked under review',
                              actorName: currentUser?.displayName || 'Manager',
                              actorRole: currentRole,
                            });
                            onToast?.(`KYC for ${kyc.customerName} marked Under Review.`);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-[#B45309] font-semibold cursor-pointer hover:bg-[#FEF3C7]"
                        >
                          Under Review
                        </button>
                      )}
                      {kyc.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await reviewCustomerKyc({
                              kyc,
                              nextStatus: 'approved',
                              note: 'KYC verified and approved',
                              actorName: currentUser?.displayName || 'Manager',
                              actorRole: currentRole,
                            });
                            onToast?.(`KYC approved for ${kyc.customerName}.`);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-[#047857] text-white font-semibold cursor-pointer"
                        >
                          Approve KYC
                        </button>
                      )}
                      {kyc.status !== 'rejected' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await reviewCustomerKyc({
                              kyc,
                              nextStatus: 'rejected',
                              note: 'Unclear document — please re-upload clear copy',
                              actorName: currentUser?.displayName || 'Manager',
                              actorRole: currentRole,
                            });
                            onToast?.(`KYC rejected for ${kyc.customerName}.`);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] font-semibold cursor-pointer hover:bg-[#FEE2E2]"
                        >
                          Reject
                        </button>
                      )}

                      {isSuperAdmin && (
                        <div className="flex items-center gap-1 pl-1 border-l border-[#E2E8F0]">
                          <button
                            type="button"
                            onClick={() => setEditingKycModal(kyc)}
                            title="Edit KYC Record (Super Admin Only)"
                            aria-label={`Edit KYC for ${kyc.customerName}`}
                            className="p-1.5 text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded-lg cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete({ kind: 'kyc', item: kyc })}
                            title="Permanently Delete KYC Record (Super Admin Only)"
                            aria-label={`Delete KYC for ${kyc.customerName}`}
                            className="p-1.5 text-[#DC2626] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Modals & Drawers */}
        <AddClientDrawer
          open={showAddClient}
          onClose={() => setShowAddClient(false)}
          users={users}
          currentUser={currentUser}
          currentRole={currentRole}
          jpyRate={jpyRate}
          onToast={onToast}
        />
        <QuickAddClientsModal
          open={showQuickAddClients}
          onClose={() => setShowQuickAddClients(false)}
          users={users}
          currentUser={currentUser}
          currentRole={currentRole}
          jpyRate={jpyRate}
          onToast={onToast}
        />
        <AddOrEditLeadDrawer
          open={showAddLead}
          onClose={() => {
            setShowAddLead(false);
            setEditingLeadModal(null);
          }}
          editingInquiry={editingLeadModal}
          vehicles={vehicles}
          users={users}
          currentUser={currentUser}
          currentRole={currentRole}
          currency="JPY"
          jpyRate={jpyRate}
          onToast={onToast}
        />
        <EditClientDrawer
          open={Boolean(editingClientModal)}
          onClose={() => setEditingClientModal(null)}
          client={editingClientModal}
          users={users}
          currentUser={currentUser}
          currentRole={currentRole}
          jpyRate={jpyRate}
          onToast={onToast}
        />
        <EditKycDrawer
          open={Boolean(editingKycModal)}
          onClose={() => setEditingKycModal(null)}
          kyc={editingKycModal}
          currentUser={currentUser}
          currentRole={currentRole}
          onToast={onToast}
        />
        <ConvertLeadDrawer
          open={Boolean(convertingInquiry)}
          onClose={() => setConvertingInquiry(null)}
          inquiry={convertingInquiry}
          users={users}
          orders={orders}
          financeRecords={financeRecords}
          companySettings={companySettings}
          currentUser={currentUser}
          currentRole={currentRole}
          currency={currency}
          fxRates={fxRates}
          onCreateQuotation={onCreateQuotation}
          onToast={onToast}
        />
        <ConfirmModal
          open={Boolean(pendingDelete)}
          onCancel={() => setPendingDelete(null)}
          onConfirm={handleConfirmDelete}
          danger
          loading={deletingCrmItem}
          confirmLabel="Delete Permanently"
          title={
            pendingDelete?.kind === 'inquiry'
              ? `Delete Inquiry ${pendingDelete.item.trackingCode}?`
              : pendingDelete?.kind === 'client'
                ? `Delete Client "${pendingDelete.item.companyName || pendingDelete.item.displayName}"?`
                : `Delete KYC Submission for ${pendingDelete?.item.customerName || ''}?`
          }
          description={
            pendingDelete?.kind === 'inquiry'
              ? `This will permanently remove the inquiry from ${pendingDelete.item.buyerName} (${pendingDelete.item.vehicleTitle}) from Cloud Firestore. This action cannot be undone.`
              : pendingDelete?.kind === 'client'
                ? `This will permanently remove ${pendingDelete.item.displayName} (${pendingDelete.item.email}) from the customer directory in Cloud Firestore. This action cannot be undone.`
                : 'This will permanently delete this KYC verification submission from Cloud Firestore. This action cannot be undone.'
          }
        />
      </div>
    );
  }

  // =========================================================================
  // SALES DEPARTMENT MODE (Clean Enterprise Light Mode)
  // =========================================================================
  return (
    <div className="w-full max-w-[1600px] mx-auto space-y-6">
      <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-[#0F172A] tracking-tight">Sales Department</h2>
          <p className="text-sm text-[#64748B] mt-1">
            Issue itemized CIF quotations, track team revenue targets, and calculate sales
            commissions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSalesSubTab('quotations')}
            className={`px-3.5 py-2 text-sm font-semibold rounded-lg cursor-pointer transition-colors ${
              salesSubTab === 'quotations'
                ? 'bg-[#DC2626] text-white shadow-sm'
                : 'bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0] hover:bg-[#F1F5F9]'
            }`}
          >
            Quotations ({scopedQuotations.length})
          </button>
          <button
            type="button"
            onClick={() => setSalesSubTab('targets')}
            className={`px-3.5 py-2 text-sm font-semibold rounded-lg cursor-pointer transition-colors ${
              salesSubTab === 'targets'
                ? 'bg-[#DC2626] text-white shadow-sm'
                : 'bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0] hover:bg-[#F1F5F9]'
            }`}
          >
            Targets &amp; Performance ({scopedTargets.length})
          </button>
          {showCommissionCalc && (
            <button
              type="button"
              onClick={() => setSalesSubTab('commission')}
              className={`px-3.5 py-2 text-sm font-semibold rounded-lg cursor-pointer transition-colors ${
                salesSubTab === 'commission'
                  ? 'bg-[#DC2626] text-white shadow-sm'
                  : 'bg-[#F8FAFC] text-[#475569] border border-[#E2E8F0] hover:bg-[#F1F5F9]'
              }`}
            >
              Commission Calculator
            </button>
          )}
          {allowCsvExport && (
            <button
              type="button"
              onClick={exportSalesCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-[#0F172A] bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] rounded-lg cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Export CSV
            </button>
          )}
        </div>
      </div>

      {/* SUBTAB 1: QUOTATIONS */}
      {salesSubTab === 'quotations' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Issued Quotations */}
          <div className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-5 space-y-4">
            <h3 className="text-base font-bold text-[#0F172A]">
              Issued Quotations ({scopedQuotations.length})
            </h3>
            {scopedQuotations.length === 0 ? (
              <p className="text-sm text-[#64748B] py-6 text-center">
                No quotations issued yet. Create one using the CIF builder.
              </p>
            ) : (
              <div className="space-y-3 max-h-[640px] overflow-y-auto pr-1">
                {scopedQuotations.map((q) => (
                  <div
                    key={q.id}
                    className="p-4 border border-[#E2E8F0] rounded-xl space-y-2.5 bg-[#F8FAFC]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="tabular-nums text-xs font-bold text-[#DC2626]">
                          {q.quoteNumber} · {q.customerCompany}
                        </div>
                        <div className="font-bold text-sm text-[#0F172A] mt-0.5">
                          {q.vehicleTitle}
                        </div>
                        <div className="tabular-nums text-xs text-[#64748B] mt-0.5">
                          CIF {fmt(q.totalCifUsd)} · Ceiling {fmt(q.authorizedMaxBidUsd)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`px-2 py-0.5 text-[11px] font-semibold uppercase rounded-md border ${
                            q.status === 'approved'
                              ? 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]'
                              : q.status === 'declined'
                                ? 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
                                : 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
                          }`}
                        >
                          {q.status}
                        </span>
                        {isSuperAdmin && (
                          <>
                            <button
                              type="button"
                              title="Edit quotation (Super Admin)"
                              onClick={() => {
                                setEditingQuotation(q);
                                setQuoteEditForm({
                                  customerName: q.customerName || '',
                                  customerCompany: q.customerCompany || '',
                                  vehicleTitle: q.vehicleTitle || '',
                                  destinationPortName: q.destinationPortName || '',
                                  fobVehicleJpy: Math.round((q.fobVehicleUsd || 0) * jpyRate),
                                  auctionFeeUsd: q.auctionFeeUsd || 0,
                                  exportDocsUsd: q.exportDocsUsd || 0,
                                  jevicInspectionUsd: q.jevicInspectionUsd || 0,
                                  seaFreightJpy: Math.round((q.seaFreightUsd || 0) * jpyRate),
                                  marineInsuranceUsd: q.marineInsuranceUsd || 0,
                                  status: q.status,
                                  validUntil: q.validUntil || '',
                                  notes: q.notes || '',
                                });
                              }}
                              className="p-1 text-[#475569] hover:text-[#0F172A] hover:bg-white rounded-md cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete quotation permanently (Super Admin)"
                              onClick={() => setDeletingQuotation(q)}
                              className="p-1 text-[#DC2626] hover:bg-[#FEF2F2] rounded-md cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    {q.status === 'approved' && canEdit && (
                      <button
                        type="button"
                        onClick={() => void onConvertQuoteToOrder(q)}
                        className="w-full py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer"
                      >
                        Convert Approved Quote → Export Order
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Itemized CIF Quotation Builder */}
          {canCreate ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSavingQuote(true);
                try {
                  const cust =
                    users.find((u) => u.uid === qCustomerId) || customerUsers[0] || null;
                  const port = getPortById(qPortId);
                  await onCreateQuotation({
                    sourcingRequestId: qSourcingId,
                    vehicleId: qVehicleId,
                    vehicleTitle: qTitle,
                    stockCode: qStockCode,
                    customerId: cust?.uid || qCustomerId || 'cust-pending',
                    customerName: cust?.displayName || 'Registered Buyer',
                    customerCompany: cust?.companyName || 'Overseas Buyer',
                    destinationPortId: port.id,
                    destinationPortName: `${port.name}, ${port.country}`,
                    currency: 'JPY',
                    fobVehicleUsd: Math.round((Number(qFobJpy) || 0) / jpyRate),
                    auctionFeeUsd: Math.round((Number(qAuctionFeeJpy) || 0) / jpyRate),
                    exportDocsUsd: Math.round((Number(qExportDocsJpy) || 0) / jpyRate),
                    jevicInspectionUsd: Math.round((Number(qJevicJpy) || 0) / jpyRate),
                    seaFreightUsd: Math.round((Number(qFreightJpy) || 0) / jpyRate),
                    marineInsuranceUsd: Math.round((Number(qInsuranceJpy) || 0) / jpyRate),
                    authorizedMaxBidUsd: Math.round((Number(qMaxBidJpy) || 0) / jpyRate),
                    notes: qNotes,
                  });
                } finally {
                  setSavingQuote(false);
                }
              }}
              className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
                    <FilePlus2 className="w-4 h-4 text-[#DC2626]" />
                    Issue Itemized CIF Quotation
                  </h3>
                  <span className="rounded bg-[#0B1426] px-2 py-0.5 text-[10.5px] font-bold text-white uppercase">
                    ¥ JPY Only
                  </span>
                </div>
                {sourcingRequests.length > 0 && (
                  <select
                    value={qSourcingId}
                    onChange={(e) => {
                      const req = sourcingRequests.find((r) => r.id === e.target.value);
                      setQSourcingId(e.target.value);
                      if (req) {
                        setQCustomerId(req.customerId);
                        setQTitle(`${req.yearMax} ${req.make} ${req.model}`);
                        setQPortId(req.destinationPortId);
                        const exactBudget =
                          typeof req.maxBudgetJpy === 'number' && req.maxBudgetJpy > 0
                            ? Math.round(req.maxBudgetJpy)
                            : Math.round(req.maxBudgetUsd * jpyRate);
                        setQFobJpy(exactBudget);
                        setQMaxBidJpy(exactBudget);
                      }
                    }}
                    className="px-2.5 py-1.5 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                  >
                    <option value="">Prefill from Sourcing Request...</option>
                    {sourcingRequests.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.requestCode} — {r.make} {r.model}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Customer / Dealer
                  </label>
                  <select
                    value={qCustomerId}
                    onChange={(e) => setQCustomerId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                  >
                    {customerUsers.map((c) => (
                      <option key={c.uid} value={c.uid}>
                        {c.companyName || c.displayName} ({c.displayName})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Destination Port
                  </label>
                  <select
                    value={qPortId}
                    onChange={(e) => setQPortId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                  >
                    {GLOBAL_PORTS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.country} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Vehicle Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={qTitle}
                    onChange={(e) => setQTitle(e.target.value)}
                    placeholder="e.g. 2022 Toyota Land Cruiser Prado TX-L"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Stock / Lot Code *
                  </label>
                  <input
                    type="text"
                    required
                    value={qStockCode}
                    onChange={(e) => setQStockCode(e.target.value.toUpperCase())}
                    placeholder="AUZ-2026-001"
                    className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                {[
                  { label: 'Vehicle FOB (JPY ¥)', val: qFobJpy, set: setQFobJpy },
                  { label: 'Auction Fee (JPY ¥)', val: qAuctionFeeJpy, set: setQAuctionFeeJpy },
                  { label: 'Export Docs (JPY ¥)', val: qExportDocsJpy, set: setQExportDocsJpy },
                  { label: 'Inspection (JPY ¥)', val: qJevicJpy, set: setQJevicJpy },
                  { label: 'Sea Freight (JPY ¥)', val: qFreightJpy, set: setQFreightJpy },
                  { label: 'Insurance (JPY ¥)', val: qInsuranceJpy, set: setQInsuranceJpy },
                ].map((f) => (
                  <div key={f.label}>
                    <label className="block text-xs font-semibold text-[#334155] mb-1">
                      {f.label}
                    </label>
                    <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden focus-within:border-[#0B1426]">
                      <span className="inline-flex items-center px-2 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[11px] font-bold text-[#0B1426] shrink-0">
                        ¥
                      </span>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={f.val}
                        onChange={(e) => f.set(Number(e.target.value))}
                        className="w-full px-2.5 py-2 text-sm tabular-nums bg-white text-[#0F172A] focus:outline-none"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-xl grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div>
                  <label className="block text-xs font-bold text-[#991B1B] mb-1">
                    Authorized Max Bid Ceiling (JPY ¥) *
                  </label>
                  <div className="flex items-stretch rounded-lg border border-[#F87171] bg-white overflow-hidden">
                    <span className="inline-flex items-center px-2.5 bg-[#FEF2F2] border-r border-[#FECACA] text-[12px] font-bold text-[#991B1B] shrink-0">
                      ¥ JPY
                    </span>
                    <input
                      type="number"
                      required
                      min={0}
                      step="any"
                      value={qMaxBidJpy}
                      onChange={(e) => setQMaxBidJpy(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm tabular-nums font-bold bg-white text-[#0F172A] focus:outline-none"
                    />
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-[#64748B]">Calculated Total CIF (JPY ¥)</div>
                  <div className="text-2xl font-extrabold tabular-nums text-[#0F172A]">
                    ¥
                    {Math.round(
                      qFobJpy + qAuctionFeeJpy + qExportDocsJpy + qJevicJpy + qFreightJpy + qInsuranceJpy
                    ).toLocaleString()}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  Quotation Terms &amp; Notes
                </label>
                <textarea
                  rows={2}
                  value={qNotes}
                  onChange={(e) => setQNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                />
              </div>

              <button
                type="submit"
                disabled={savingQuote}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {savingQuote ? 'Issuing...' : 'Issue Quotation to Buyer Portal'}
              </button>
            </form>
          ) : (
            <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-8 text-center text-sm text-[#64748B]">
              You have view-only access to Sales Quotations. Request Sales Create permission from an
              administrator to issue new quotes.
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: SALES TARGETS & TEAM PERFORMANCE */}
      {salesSubTab === 'targets' && (
        <div className="space-y-5">
          {(canCreate || canEditSalesTargets) && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowTargetForm((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {showTargetForm ? 'Close Form' : 'Assign Sales Target'}
              </button>
            </div>
          )}

          {showTargetForm && (canCreate || canEditSalesTargets) && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSavingTarget(true);
                try {
                  await onSaveSalesTarget(
                    {
                      staffName: targetStaffName,
                      staffEmail: targetStaffEmail,
                      period: targetPeriod,
                      targetRevenueUsd,
                      achievedRevenueUsd,
                      targetUnits,
                      soldUnits,
                      commissionRatePct: targetCommPct,
                      notes: targetNotes,
                    },
                    editingTargetId
                  );
                  setShowTargetForm(false);
                  setEditingTargetId(undefined);
                  setTargetStaffName('');
                  setTargetStaffEmail('');
                  setTargetNotes('');
                } finally {
                  setSavingTarget(false);
                }
              }}
              className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-5 space-y-4"
            >
              <h3 className="text-base font-bold text-[#0F172A] flex items-center gap-2">
                <Target className="w-4 h-4 text-[#DC2626]" />
                {editingTargetId ? 'Edit Sales Target Plan' : 'New Sales Target Plan'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Sales Executive Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={targetStaffName}
                    onChange={(e) => setTargetStaffName(e.target.value)}
                    placeholder="Sales executive full name"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Staff Email
                  </label>
                  <input
                    type="email"
                    value={targetStaffEmail}
                    onChange={(e) => setTargetStaffEmail(e.target.value)}
                    placeholder="sales@auziotraders.com"
                    className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Period (Month / Quarter) *
                  </label>
                  <input
                    type="text"
                    required
                    value={targetPeriod}
                    onChange={(e) => setTargetPeriod(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Revenue Target (USD)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={targetRevenueUsd}
                    onChange={(e) => setTargetRevenueUsd(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Achieved Revenue (USD)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={achievedRevenueUsd}
                    onChange={(e) => setAchievedRevenueUsd(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Units Target / Sold
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      value={targetUnits}
                      onChange={(e) => setTargetUnits(Number(e.target.value))}
                      placeholder="Target"
                      className="px-2.5 py-2 text-sm tabular-nums bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                    />
                    <input
                      type="number"
                      min={0}
                      value={soldUnits}
                      onChange={(e) => setSoldUnits(Number(e.target.value))}
                      placeholder="Sold"
                      className="px-2.5 py-2 text-sm tabular-nums bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Commission Rate (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={35}
                    value={targetCommPct}
                    onChange={(e) => setTargetCommPct(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm tabular-nums bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#334155] mb-1">Notes</label>
                  <input
                    type="text"
                    value={targetNotes}
                    onChange={(e) => setTargetNotes(e.target.value)}
                    placeholder="Market focus or bonus tier criteria..."
                    className="w-full px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={savingTarget}
                className="px-5 py-2 text-sm font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer"
              >
                {savingTarget ? 'Saving...' : 'Save Sales Target'}
              </button>
            </form>
          )}

          {salesTargets.length === 0 ? (
            <div className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-10 text-center space-y-2">
              <Users className="w-8 h-8 text-[#94A3B8] mx-auto" />
              <div className="text-sm font-semibold text-[#0F172A]">
                No sales targets configured yet
              </div>
              <p className="text-xs text-[#64748B]">
                Assign quarterly or monthly revenue and unit goals to track real team performance
                and earned commissions.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {salesTargets.map((t) => {
                const pct =
                  t.targetRevenueUsd > 0
                    ? Math.min(100, Math.round((t.achievedRevenueUsd / t.targetRevenueUsd) * 100))
                    : 0;
                const earnedCommission = Math.round(
                  (t.achievedRevenueUsd * (t.commissionRatePct || 0)) / 100
                );
                return (
                  <div
                    key={t.id}
                    className="bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs tabular-nums font-semibold text-[#DC2626]">
                          {t.period}
                        </div>
                        <div className="text-base font-bold text-[#0F172A]">{t.staffName}</div>
                        {t.staffEmail && (
                          <div className="text-xs text-[#64748B]">{t.staffEmail}</div>
                        )}
                      </div>
                      {(canEditSalesTargets || isSuperAdmin) && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingTargetId(t.id);
                              setTargetStaffName(t.staffName);
                              setTargetStaffEmail(t.staffEmail || '');
                              setTargetPeriod(t.period);
                              setTargetRevenueUsd(t.targetRevenueUsd);
                              setAchievedRevenueUsd(t.achievedRevenueUsd);
                              setTargetUnits(t.targetUnits);
                              setSoldUnits(t.soldUnits);
                              setTargetCommPct(t.commissionRatePct || 0);
                              setTargetNotes(t.notes || '');
                              setShowTargetForm(true);
                            }}
                            title={`Edit target for ${t.staffName}`}
                            aria-label={`Edit target for ${t.staffName}`}
                            className="p-1.5 text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded-md cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          {isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => setDeletingTarget(t)}
                              title={`Delete target for ${t.staffName}`}
                              aria-label={`Delete target for ${t.staffName}`}
                              className="p-1.5 text-[#DC2626] hover:bg-[#FEF2F2] rounded-md cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="flex justify-between text-xs mb-1.5">
                        <span className="text-[#64748B]">Revenue Attainment</span>
                        <span className="tabular-nums font-bold text-[#0F172A]">
                          {fmt(t.achievedRevenueUsd)} / {fmt(t.targetRevenueUsd)} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2.5 bg-[#F1F5F9] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#DC2626] rounded-full transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#F1F5F9] text-xs">
                      <div>
                        <div className="text-[#64748B]">Units Sold</div>
                        <div className="tabular-nums font-bold text-[#0F172A]">
                          {t.soldUnits} / {t.targetUnits}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#64748B]">Comm. Rate</div>
                        <div className="tabular-nums font-bold text-[#0F172A]">
                          {t.commissionRatePct}%
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[#64748B]">Est. Payout</div>
                        <div className="tabular-nums font-bold text-[#059669]">
                          {fmt(earnedCommission)}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: SALES COMMISSION CALCULATOR (MANAGERS / OWNER ONLY) */}
      {salesSubTab === 'commission' && showCommissionCalc && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-6 space-y-5">
            <div className="flex items-center gap-2 border-b border-[#E2E8F0] pb-3">
              <Calculator className="w-5 h-5 text-[#DC2626]" />
              <h3 className="text-base font-bold text-[#0F172A]">Sales Commission Calculator</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  Calculation Basis
                </label>
                <select
                  value={calcBasis}
                  onChange={(e) => setCalcBasis(e.target.value as 'cif' | 'margin')}
                  className="w-full px-3 py-2.5 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                >
                  <option value="margin">Percentage of Net Deal Margin</option>
                  <option value="cif">Percentage of Total CIF Value</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  Commission Rate (%)
                </label>
                <input
                  type="number"
                  step="any"
                  min={0}
                  max={50}
                  value={calcRatePct}
                  onChange={(e) => setCalcRatePct(Number(e.target.value))}
                  className="w-full px-3 py-2.5 text-sm tabular-nums bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  Average Deal CIF Value (USD)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={calcDealCifUsd}
                  onChange={(e) => setCalcDealCifUsd(Number(e.target.value))}
                  className="w-full px-3 py-2.5 text-sm tabular-nums bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  Average Net Margin per Vehicle (USD)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={calcMarginUsd}
                  onChange={(e) => setCalcMarginUsd(Number(e.target.value))}
                  className="w-full px-3 py-2.5 text-sm tabular-nums bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  Closed Vehicles in Period
                </label>
                <input
                  type="number"
                  min={1}
                  value={calcDealsCount}
                  onChange={(e) => setCalcDealsCount(Math.max(0, Number(e.target.value)))}
                  className="w-full px-3 py-2.5 text-sm tabular-nums bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  Volume Milestone Bonus (USD)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={calcBonusUsd}
                  onChange={(e) => setCalcBonusUsd(Number(e.target.value))}
                  className="w-full px-3 py-2.5 text-sm tabular-nums bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A]"
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#DC2626]">
                Projected Payout Breakdown
              </div>
              <div>
                <div className="text-xs text-[#64748B]">Commission per Vehicle</div>
                <div className="text-2xl font-extrabold tabular-nums text-[#0F172A] mt-0.5">
                  {fmt(Math.round(singleDealCommissionUsd))}
                </div>
              </div>
              <div className="border-t border-[#E2E8F0] pt-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-[#64748B]">
                    {calcDealsCount} closed vehicle{calcDealsCount === 1 ? '' : 's'}
                  </span>
                  <span className="tabular-nums font-semibold text-[#0F172A]">
                    {fmt(Math.round(singleDealCommissionUsd * calcDealsCount))}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Volume Bonus</span>
                  <span className="tabular-nums font-semibold text-[#0F172A]">
                    {fmt(calcBonusUsd)}
                  </span>
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0]">
              <div className="text-xs font-medium text-[#065F46]">
                Total Estimated Commission Payout
              </div>
              <div className="text-3xl font-extrabold tabular-nums text-[#047857] mt-1">
                {fmt(Math.round(projectedMonthlyCommissionUsd))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Super Admin Edit Quotation Drawer */}
      <SlideDrawer
        open={Boolean(editingQuotation)}
        onClose={() => setEditingQuotation(null)}
        title={
          editingQuotation
            ? `Edit Quotation · ${editingQuotation.quoteNumber}`
            : 'Edit Quotation'
        }
        subtitle="Super Admin full edit access"
        widthClass="max-w-lg"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingQuotation(null)}
              className="auzio-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingQuoteEdit}
              onClick={async () => {
                if (!editingQuotation) return;
                setSavingQuoteEdit(true);
                try {
                  await updateQuotationDetails({
                    quotation: editingQuotation,
                    updates: {
                      customerName: quoteEditForm.customerName,
                      customerCompany: quoteEditForm.customerCompany,
                      vehicleTitle: quoteEditForm.vehicleTitle,
                      destinationPortName: quoteEditForm.destinationPortName,
                      fobVehicleUsd: Math.round((Number(quoteEditForm.fobVehicleJpy) || 0) / jpyRate),
                      auctionFeeUsd: quoteEditForm.auctionFeeUsd,
                      exportDocsUsd: quoteEditForm.exportDocsUsd,
                      jevicInspectionUsd: quoteEditForm.jevicInspectionUsd,
                      seaFreightUsd: Math.round((Number(quoteEditForm.seaFreightJpy) || 0) / jpyRate),
                      marineInsuranceUsd: quoteEditForm.marineInsuranceUsd,
                      status: quoteEditForm.status,
                      validUntil: quoteEditForm.validUntil,
                      notes: quoteEditForm.notes,
                    },
                    actorRole: currentRole,
                    actorName: currentUser?.displayName || 'Super Admin',
                  });
                  onToast?.(`Updated quotation ${editingQuotation.quoteNumber}.`);
                  setEditingQuotation(null);
                } catch (err) {
                  onToast?.(err instanceof Error ? err.message : 'Failed to update quotation.');
                } finally {
                  setSavingQuoteEdit(false);
                }
              }}
              className="auzio-btn-primary"
            >
              {savingQuoteEdit ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Customer Name
              </label>
              <input
                type="text"
                value={quoteEditForm.customerName}
                onChange={(e) =>
                  setQuoteEditForm((f) => ({ ...f, customerName: e.target.value }))
                }
                className="auzio-input w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Company</label>
              <input
                type="text"
                value={quoteEditForm.customerCompany}
                onChange={(e) =>
                  setQuoteEditForm((f) => ({ ...f, customerCompany: e.target.value }))
                }
                className="auzio-input w-full"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Vehicle</label>
              <input
                type="text"
                value={quoteEditForm.vehicleTitle}
                onChange={(e) =>
                  setQuoteEditForm((f) => ({ ...f, vehicleTitle: e.target.value }))
                }
                className="auzio-input w-full"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                FOB Vehicle (JPY ¥)
              </label>
              <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden">
                <span className="inline-flex items-center px-2.5 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[12px] font-bold text-[#0B1426] shrink-0">
                  ¥ JPY
                </span>
                <input
                  type="number"
                  step="any"
                  value={quoteEditForm.fobVehicleJpy}
                  onChange={(e) =>
                    setQuoteEditForm((f) => ({ ...f, fobVehicleJpy: Number(e.target.value) }))
                  }
                  className="w-full h-10 px-3 text-[13.5px] bg-white tabular-nums font-semibold text-[#0F172A] focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Sea Freight (JPY ¥)
              </label>
              <div className="flex items-stretch rounded-lg border border-[#CBD5E1] bg-white overflow-hidden">
                <span className="inline-flex items-center px-2.5 bg-[#F1F5F9] border-r border-[#CBD5E1] text-[12px] font-bold text-[#0B1426] shrink-0">
                  ¥ JPY
                </span>
                <input
                  type="number"
                  step="any"
                  value={quoteEditForm.seaFreightJpy}
                  onChange={(e) =>
                    setQuoteEditForm((f) => ({ ...f, seaFreightJpy: Number(e.target.value) }))
                  }
                  className="w-full h-10 px-3 text-[13.5px] bg-white tabular-nums font-semibold text-[#0F172A] focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">Status</label>
              <select
                value={quoteEditForm.status}
                onChange={(e) =>
                  setQuoteEditForm((f) => ({
                    ...f,
                    status: e.target.value as Quotation['status'],
                  }))
                }
                className="auzio-input w-full"
              >
                <option value="draft">Draft</option>
                <option value="sent">Sent</option>
                <option value="approved">Approved</option>
                <option value="declined">Declined</option>
                <option value="expired">Expired</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Destination Port
              </label>
              <input
                type="text"
                value={quoteEditForm.destinationPortName}
                onChange={(e) =>
                  setQuoteEditForm((f) => ({ ...f, destinationPortName: e.target.value }))
                }
                className="auzio-input w-full"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#0F172A] mb-1">Notes</label>
            <textarea
              rows={3}
              value={quoteEditForm.notes}
              onChange={(e) => setQuoteEditForm((f) => ({ ...f, notes: e.target.value }))}
              className="auzio-input w-full"
            />
          </div>
        </div>
      </SlideDrawer>

      {/* Super Admin Delete Quotation Confirm */}
      <ConfirmModal
        open={Boolean(deletingQuotation)}
        title="Delete Quotation Permanently?"
        description={
          deletingQuotation
            ? `Permanently delete quotation ${deletingQuotation.quoteNumber} (${deletingQuotation.vehicleTitle} for ${deletingQuotation.customerName})? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Quotation"
        danger
        onCancel={() => setDeletingQuotation(null)}
        onConfirm={async () => {
          if (!deletingQuotation) return;
          try {
            await permanentlyDeleteQuotation({
              quotation: deletingQuotation,
              actorRole: currentRole,
              actorName: currentUser?.displayName || 'Super Admin',
            });
            onToast?.(`Deleted quotation ${deletingQuotation.quoteNumber}.`);
            setDeletingQuotation(null);
          } catch (err) {
            onToast?.(err instanceof Error ? err.message : 'Failed to delete quotation.');
          }
        }}
      />

      {/* Super Admin Delete Sales Target Confirm */}
      <ConfirmModal
        open={Boolean(deletingTarget)}
        title="Delete Sales Target?"
        description={
          deletingTarget
            ? `Permanently remove the ${deletingTarget.period} sales target for ${deletingTarget.staffName}?`
            : ''
        }
        confirmLabel="Delete Target"
        danger
        onCancel={() => setDeletingTarget(null)}
        onConfirm={async () => {
          if (!deletingTarget) return;
          try {
            await permanentlyDeleteSalesTarget({
              targetId: deletingTarget.id,
              staffName: deletingTarget.staffName,
              actorRole: currentRole,
              actorName: currentUser?.displayName || 'Super Admin',
            });
            await onDeleteSalesTarget(deletingTarget.id).catch(() => undefined);
            onToast?.(`Deleted sales target for ${deletingTarget.staffName}.`);
            setDeletingTarget(null);
          } catch (err) {
            onToast?.(err instanceof Error ? err.message : 'Failed to delete target.');
          }
        }}
      />
    </div>
  );
}
