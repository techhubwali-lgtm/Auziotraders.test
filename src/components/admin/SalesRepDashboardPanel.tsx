import {
  ArrowRightLeft,
  Calendar,
  Car,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  FileText,
  LogOut,
  MessageCircle,
  Pencil,
  PhoneCall,
  Plus,
  Search,
  StickyNote,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { OFFICIAL_LOGO_URL } from '../../data/landingDefaults';
import { isSuperAdminRole } from '../../data/permissions';
import { GLOBAL_PORTS, getPortById } from '../../data/ports';
import {
  createConnectedExportOrder,
  createSalesRepCustomer,
  createSalesRepDailyLead,
  createSalesRepQuoteRequest,
  formatRepMoney,
  getOrderJpyPricing,
  permanentlyDeleteInquiry,
  updateSalesRepCustomerNote,
  updateSalesRepLeadNote,
} from '../../services/enterpriseService';
import type {
  CompanySettings,
  CurrencyCode,
  ExportDocument,
  ExportOrder,
  FinanceRecord,
  Inquiry,
  Quotation,
  SalesTarget,
  SourcingRequest,
  UserProfile,
  UserRole,
  Vehicle,
} from '../../types/portal';
import {
  formatDate,
  formatUsdInCurrency,
  getVehicleFixedPriceJpy,
  isValidEmail,
} from '../../utils/formatters';
import {
  ConfirmModal,
  EmptyState,
  FieldError,
  KpiStatStrip,
  SlideDrawer,
  StatusBadge,
} from '../ui/DesignSystem';
import {
  SalesRepCustomerDetailPage,
  type CustomerPageTab,
} from './SalesRepCustomerDetailPage';
import { SalesRepOrdersTab } from './SalesRepOrdersTab';

type RepTab = 'leads' | 'customers' | 'orders';

type CallStatusKey =
  | 'called_no_answer'
  | 'interested'
  | 'send_stock_list'
  | 'quote_requested'
  | 'converted_customer';

interface SalesRepDashboardPanelProps {
  role: UserRole;
  staffProfile: UserProfile | null;
  currency: CurrencyCode;
  fxRates: Record<string, number>;
  settings: CompanySettings;
  users: UserProfile[];
  vehicles: Vehicle[];
  orders: ExportOrder[];
  documents?: ExportDocument[];
  quotations: Quotation[];
  inquiries: Inquiry[];
  sourcingRequests: SourcingRequest[];
  salesTargets: SalesTarget[];
  financeRecords: FinanceRecord[];
  onNotify: (msg: string) => void;
  onExitConsole?: () => void;
  onSignOut?: () => void;
  staffInitials?: string;
  notificationBell?: ReactNode;
  externalNavRequest?: { tab: 'leads' | 'orders' | 'customers'; orderId?: string; nonce: number } | null;
}

const CALL_STATUS_META: Record<
  CallStatusKey,
  { label: string; textClass: string; dotClass: string }
> = {
  called_no_answer: {
    label: 'Called - No Answer',
    textClass: 'text-[#64748B]',
    dotClass: 'bg-[#94A3B8]',
  },
  interested: {
    label: 'Interested',
    textClass: 'text-[#1D4ED8]',
    dotClass: 'bg-[#2563EB]',
  },
  send_stock_list: {
    label: 'Send Stock List',
    textClass: 'text-[#B45309]',
    dotClass: 'bg-[#D97706]',
  },
  quote_requested: {
    label: 'Quote Requested',
    textClass: 'text-[#C8102E]',
    dotClass: 'bg-[#C8102E]',
  },
  converted_customer: {
    label: 'Moved to Customer',
    textClass: 'text-[#15803D]',
    dotClass: 'bg-[#16A34A]',
  },
};

const CALL_STATUS_OPTIONS: { value: Exclude<CallStatusKey, 'converted_customer'>; label: string }[] =
  [
    { value: 'called_no_answer', label: 'Called - No Answer' },
    { value: 'interested', label: 'Interested' },
    { value: 'send_stock_list', label: 'Send Stock List' },
    { value: 'quote_requested', label: 'Quote Requested' },
  ];

function getCallStatusFromInquiry(inq: Inquiry): CallStatusKey {
  if (inq.callStatus && CALL_STATUS_META[inq.callStatus]) {
    return inq.callStatus;
  }
  if (inq.convertedCustomerId) return 'converted_customer';
  if (inq.status === 'proforma_issued') return 'quote_requested';
  if (inq.status === 'deposit_confirmed' || inq.status === 'shipped') return 'converted_customer';
  return 'interested';
}

function toTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof val === 'object' && val !== null) {
    const maybeTs = val as { toMillis?: () => number; seconds?: number };
    if (typeof maybeTs.toMillis === 'function') return maybeTs.toMillis();
    if (typeof maybeTs.seconds === 'number') return maybeTs.seconds * 1000;
  }
  return 0;
}

function isSameLocalDay(ms: number): boolean {
  if (!ms) return false;
  const d = new Date(ms);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function buildWhatsAppHref(phone?: string, message?: string): string {
  const digits = (phone || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  const textParam = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${digits}${textParam}`;
}

export function SalesRepDashboardPanel({
  role,
  staffProfile,
  currency,
  fxRates,
  settings,
  users,
  vehicles,
  orders,
  documents = [],
  quotations,
  inquiries,
  sourcingRequests,
  financeRecords,
  onNotify,
  onExitConsole,
  onSignOut,
  staffInitials = 'SR',
  notificationBell,
  externalNavRequest,
}: SalesRepDashboardPanelProps) {
  const repUid = staffProfile?.uid || '';
  const repName = staffProfile?.displayName || 'Sales Rep';
  const repEmail = (staffProfile?.email || '').toLowerCase();
  const isSuperAdmin = isSuperAdminRole(role, staffProfile);

  const [activeTab, setActiveTab] = useState<RepTab>('leads');

  // Search & filter state per tab
  const [leadSearch, setLeadSearch] = useState('');
  const [leadStatusFilter, setLeadStatusFilter] = useState<'ALL' | CallStatusKey>('ALL');
  const [customerSearch, setCustomerSearch] = useState('');

  // Drawers & Modals
  const [leadDrawerOpen, setLeadDrawerOpen] = useState(false);
  const [customerDrawerOpen, setCustomerDrawerOpen] = useState(false);
  const [noteLeadTarget, setNoteLeadTarget] = useState<Inquiry | null>(null);
  const [convertLeadTarget, setConvertLeadTarget] = useState<Inquiry | null>(null);
  const [deleteLeadTarget, setDeleteLeadTarget] = useState<Inquiry | null>(null);
  const [noteCustomerTarget, setNoteCustomerTarget] = useState<UserProfile | null>(null);
  const [quoteDrawerCustomer, setQuoteDrawerCustomer] = useState<UserProfile | null>(null);
  const [customerDetailUid, setCustomerDetailUid] = useState<string | null>(null);
  const [customerDetailTab, setCustomerDetailTab] = useState<CustomerPageTab>('cars');
  const [customerDetailAutoAddCar, setCustomerDetailAutoAddCar] = useState(false);
  const [pendingOpenOrderId, setPendingOpenOrderId] = useState<string | null>(null);

  useEffect(() => {
    if (!externalNavRequest) return;
    setCustomerDetailUid(null);
    setCustomerDetailAutoAddCar(false);
    setActiveTab(externalNavRequest.tab);
    if (externalNavRequest.orderId) {
      setPendingOpenOrderId(externalNavRequest.orderId);
    }
  }, [externalNavRequest]);

  // ---------------------------------------------------------------------------
  // Scoped Data (Strictly this Sales Rep's own Leads, Customers & Deals)
  // ---------------------------------------------------------------------------
  const myLeads = useMemo(() => {
    return inquiries
      .filter(
        (i) =>
          !i.archived &&
          (i.assignedRepUid === repUid ||
            (repEmail && (i.assignedRepEmail || '').toLowerCase() === repEmail))
      )
      .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
  }, [inquiries, repUid, repEmail]);

  const myCustomers = useMemo(() => {
    return users
      .filter(
        (u) =>
          !u.archived &&
          (u.role === 'customer' || u.role === 'dealer') &&
          (u.assignedRepUid === repUid ||
            (repEmail && (u.assignedRepEmail || '').toLowerCase() === repEmail))
      )
      .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt));
  }, [users, repUid, repEmail]);

  const myOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          !o.archived &&
          (o.assignedRepUid === repUid ||
            (!o.assignedRepUid &&
              (o.assignedRepName || '').toLowerCase() === repName.toLowerCase()))
      ),
    [orders, repUid, repName]
  );

  const myQuotations = useMemo(
    () =>
      quotations.filter(
        (q) =>
          q.preparedByStaffId === repUid ||
          q.createdByUid === repUid ||
          (q.preparedByName || '').toLowerCase() === repName.toLowerCase()
      ),
    [quotations, repUid, repName]
  );

  const mySourcing = useMemo(
    () =>
      sourcingRequests
        .filter(
          (r) =>
            r.assignedStaffId === repUid ||
            (r.assignedStaffName || '').toLowerCase() === repName.toLowerCase()
        )
        .sort((a, b) => toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt)),
    [sourcingRequests, repUid, repName]
  );

  const availableVehicles = useMemo(
    () => vehicles.filter((v) => !v.archived && v.status === 'available'),
    [vehicles]
  );

  // ---------------------------------------------------------------------------
  // 3 Simple KPI Calculations
  // ---------------------------------------------------------------------------
  const leadsAddedTodayCount = useMemo(
    () => myLeads.filter((l) => isSameLocalDay(toTimestampMs(l.createdAt))).length,
    [myLeads]
  );

  const activeLeadsCount = useMemo(
    () => myLeads.filter((l) => getCallStatusFromInquiry(l) !== 'converted_customer').length,
    [myLeads]
  );

  const dealerCustomerCount = useMemo(
    () => myCustomers.filter((c) => c.role === 'dealer').length,
    [myCustomers]
  );

  const retailCustomerCount = useMemo(
    () => myCustomers.filter((c) => c.role === 'customer').length,
    [myCustomers]
  );

  const myActiveDealsCount = useMemo(() => {
    const activeQuotes = myQuotations.filter(
      (q) => q.status === 'draft' || q.status === 'sent' || q.status === 'approved'
    ).length;
    const openSourcing = mySourcing.filter((s) => s.status !== 'closed').length;
    return myOrders.length + activeQuotes + openSourcing;
  }, [myOrders, myQuotations, mySourcing]);

  const jpyRate = fxRates.JPY && fxRates.JPY > 0 ? fxRates.JPY : 152;

  const myActiveDealsValueJpy = useMemo(() => {
    const orderTotal = myOrders.reduce(
      (sum, o) => sum + getOrderJpyPricing(o, fxRates).cnf,
      0
    );
    const quoteTotal = myQuotations
      .filter((q) => q.status === 'draft' || q.status === 'sent')
      .reduce((sum, q) => sum + Math.round((Number(q.totalCifUsd) || 0) * jpyRate), 0);
    const sourcingTotal = mySourcing
      .filter((s) => s.status === 'new' || s.status === 'options_sent')
      .reduce(
        (sum, s) =>
          sum +
          (typeof s.maxBudgetJpy === 'number' && s.maxBudgetJpy > 0
            ? Math.round(s.maxBudgetJpy)
            : Math.round((Number(s.maxBudgetUsd) || 0) * jpyRate)),
        0
      );
    return Math.round(orderTotal + quoteTotal + sourcingTotal);
  }, [myOrders, myQuotations, mySourcing, fxRates, jpyRate]);

  const fmt = (usd: number) => formatUsdInCurrency(usd, 'JPY', fxRates);

  // Filtered lists
  const filteredLeads = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    return myLeads.filter((lead) => {
      const st = getCallStatusFromInquiry(lead);
      if (leadStatusFilter !== 'ALL' && st !== leadStatusFilter) return false;
      if (!q) return true;
      return (
        (lead.buyerName || '').toLowerCase().includes(q) ||
        (lead.buyerPhone || '').toLowerCase().includes(q) ||
        (lead.buyerCountry || '').toLowerCase().includes(q) ||
        (lead.destinationPortName || '').toLowerCase().includes(q) ||
        (lead.vehicleTitle || '').toLowerCase().includes(q) ||
        (lead.adminNotes || '').toLowerCase().includes(q)
      );
    });
  }, [myLeads, leadSearch, leadStatusFilter]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return myCustomers;
    return myCustomers.filter(
      (c) =>
        (c.displayName || '').toLowerCase().includes(q) ||
        (c.companyName || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.country || '').toLowerCase().includes(q) ||
        (c.repNotes || c.kycNote || '').toLowerCase().includes(q)
    );
  }, [myCustomers, customerSearch]);

  // ---------------------------------------------------------------------------
  // 1. Add Daily Lead Form State
  // ---------------------------------------------------------------------------
  const [leadDealerName, setLeadDealerName] = useState('');
  const [leadWhatsapp, setLeadWhatsapp] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadCountry, setLeadCountry] = useState('United Kingdom');
  const [leadPortId, setLeadPortId] = useState('southampton-uk');
  const [leadCarWanted, setLeadCarWanted] = useState('');
  const [leadCallStatus, setLeadCallStatus] =
    useState<Exclude<CallStatusKey, 'converted_customer'>>('interested');
  const [leadNextFollowUp, setLeadNextFollowUp] = useState(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow.toISOString().slice(0, 10);
  });
  const [leadNotes, setLeadNotes] = useState('');
  const [leadErrors, setLeadErrors] = useState<Record<string, string>>({});
  const [savingLead, setSavingLead] = useState(false);

  const openNewLeadDrawer = () => {
    setLeadDealerName('');
    setLeadWhatsapp('');
    setLeadEmail('');
    setLeadCountry('United Kingdom');
    setLeadPortId('southampton-uk');
    setLeadCarWanted('');
    setLeadCallStatus('interested');
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    setLeadNextFollowUp(tomorrow.toISOString().slice(0, 10));
    setLeadNotes('');
    setLeadErrors({});
    setLeadDrawerOpen(true);
  };

  const handleSaveDailyLead = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (leadDealerName.trim().length < 2) errs.dealerName = 'Please enter the dealer or buyer name.';
    if (leadWhatsapp.trim().length < 6) errs.whatsapp = 'Please enter a WhatsApp or phone number.';
    if (leadEmail.trim() && !isValidEmail(leadEmail)) {
      errs.email = 'Please enter a valid email address or leave it blank.';
    }
    if (leadCarWanted.trim().length < 2) errs.carWanted = 'Please enter what car they are looking for.';
    setLeadErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const port = getPortById(leadPortId);
    setSavingLead(true);
    try {
      await createSalesRepDailyLead({
        dealerName: leadDealerName,
        whatsappPhone: leadWhatsapp,
        email: leadEmail,
        country: leadCountry || port.country || 'United Kingdom',
        destinationPortId: port.id,
        destinationPortName: port.name,
        carWanted: leadCarWanted,
        callStatus: leadCallStatus,
        nextFollowUpDate: leadNextFollowUp,
        notes: leadNotes,
        currency,
        repUid,
        repName,
        repEmail,
        teamLeadUid: staffProfile?.teamLeadUid,
        actorRole: role,
      });
      onNotify(`Saved daily lead for "${leadDealerName.trim()}".`);
      setLeadDrawerOpen(false);
      setActiveTab('leads');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save lead. Please try again.');
    } finally {
      setSavingLead(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 2. Update Lead Note Drawer State
  // ---------------------------------------------------------------------------
  const [editLeadStatus, setEditLeadStatus] = useState<CallStatusKey>('interested');
  const [editLeadFollowUp, setEditLeadFollowUp] = useState('');
  const [editLeadNoteText, setEditLeadNoteText] = useState('');
  const [savingLeadNote, setSavingLeadNote] = useState(false);

  const openLeadNoteDrawer = (lead: Inquiry) => {
    setNoteLeadTarget(lead);
    setEditLeadStatus(getCallStatusFromInquiry(lead));
    setEditLeadFollowUp(lead.nextFollowUpDate || '');
    setEditLeadNoteText(lead.adminNotes || lead.message || '');
  };

  const handleSaveLeadNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteLeadTarget) return;
    setSavingLeadNote(true);
    try {
      await updateSalesRepLeadNote({
        inquiry: noteLeadTarget,
        callStatus: editLeadStatus,
        notes: editLeadNoteText,
        nextFollowUpDate: editLeadFollowUp,
        actorRole: role,
        actorName: repName,
        actorUid: repUid,
      });
      onNotify(`Updated note for "${noteLeadTarget.buyerName}".`);
      setNoteLeadTarget(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save note.');
    } finally {
      setSavingLeadNote(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 3. Move Lead to Customer (1-Click Pre-Filled Conversion)
  // ---------------------------------------------------------------------------
  const [convType, setConvType] = useState<'dealer' | 'customer'>('dealer');
  const [convCompany, setConvCompany] = useState('');
  const [convEmail, setConvEmail] = useState('');
  const [convNotes, setConvNotes] = useState('');
  const [convertingLead, setConvertingLead] = useState(false);

  const openMoveToCustomerDrawer = (lead: Inquiry) => {
    setConvertLeadTarget(lead);
    setConvType('dealer');
    setConvCompany(lead.buyerName || '');
    setConvEmail(lead.buyerEmail || '');
    const initialNote = [
      lead.vehicleTitle ? `Looking for: ${lead.vehicleTitle}` : '',
      lead.adminNotes || '',
    ]
      .filter(Boolean)
      .join(' · ');
    setConvNotes(initialNote);
  };

  const handleConfirmMoveToCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertLeadTarget) return;
    if (convEmail.trim() && !isValidEmail(convEmail)) {
      onNotify('Please enter a valid email address or leave it blank.');
      return;
    }

    setConvertingLead(true);
    try {
      const digits = (convertLeadTarget.buyerPhone || '').replace(/[^\d]/g, '') || Date.now().toString();
      const safeEmail = convEmail.trim() || `wa-${digits.slice(-10)}@client.auziotraders.local`;
      const newUid = await createSalesRepCustomer({
        displayName: convertLeadTarget.buyerName,
        companyName: convCompany.trim() || convertLeadTarget.buyerName,
        email: safeEmail,
        phone: convertLeadTarget.buyerPhone,
        country: convertLeadTarget.buyerCountry || 'United Kingdom',
        defaultPortId: convertLeadTarget.destinationPortId || 'southampton-uk',
        repNotes: convNotes,
        accountType: convType,
        repUid,
        repName,
        repEmail,
        teamLeadUid: staffProfile?.teamLeadUid,
        actorRole: role,
      });

      await updateSalesRepLeadNote({
        inquiry: convertLeadTarget,
        callStatus: 'converted_customer',
        notes: convNotes || `Moved to My Customers (${convertLeadTarget.buyerName}).`,
        nextFollowUpDate: convertLeadTarget.nextFollowUpDate || '',
        convertedCustomerId: newUid,
        actorRole: role,
        actorName: repName,
        actorUid: repUid,
      });

      onNotify(`"${convertLeadTarget.buyerName}" moved to My Customers.`);
      setConvertLeadTarget(null);
      setActiveTab('customers');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not move lead to customers.');
    } finally {
      setConvertingLead(false);
    }
  };

  // Super Admin only: Delete lead
  const [deletingLead, setDeletingLead] = useState(false);
  const handleConfirmDeleteLead = async () => {
    if (!deleteLeadTarget || !isSuperAdmin) return;
    setDeletingLead(true);
    try {
      await permanentlyDeleteInquiry({
        inquiry: deleteLeadTarget,
        actorRole: role,
        actorName: repName,
      });
      onNotify(`Deleted lead "${deleteLeadTarget.buyerName}".`);
      setDeleteLeadTarget(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete lead.');
    } finally {
      setDeletingLead(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 4. Add Customer Modal State (Full Details)
  // ---------------------------------------------------------------------------
  const [custType, setCustType] = useState<'dealer' | 'customer'>('dealer');
  const [custName, setCustName] = useState('');
  const [custCompany, setCustCompany] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custSecondaryPhone, setCustSecondaryPhone] = useState('');
  const [custCountry, setCustCountry] = useState('United Kingdom');
  const [custCity, setCustCity] = useState('');
  const [custPortId, setCustPortId] = useState('southampton-uk');
  const [custConsigneeName, setCustConsigneeName] = useState('');
  const [custConsigneeAddress, setCustConsigneeAddress] = useState('');
  const [custNotifyParty, setCustNotifyParty] = useState('');
  const [custDhlAddress, setCustDhlAddress] = useState('');
  const [custVatNumber, setCustVatNumber] = useState('');
  const [custPaymentTerms, setCustPaymentTerms] = useState('');
  const [custPreferredCars, setCustPreferredCars] = useState('');
  const [custNotes, setCustNotes] = useState('');
  const [custErrors, setCustErrors] = useState<Record<string, string>>({});
  const [savingCustomer, setSavingCustomer] = useState(false);

  const openAddCustomerDrawer = () => {
    setCustType('dealer');
    setCustName('');
    setCustCompany('');
    setCustEmail('');
    setCustPhone('');
    setCustSecondaryPhone('');
    setCustCountry('United Kingdom');
    setCustCity('');
    setCustPortId('southampton-uk');
    setCustConsigneeName('');
    setCustConsigneeAddress('');
    setCustNotifyParty('');
    setCustDhlAddress('');
    setCustVatNumber('');
    setCustPaymentTerms('');
    setCustPreferredCars('');
    setCustNotes('');
    setCustErrors({});
    setCustomerDrawerOpen(true);
  };

  const openCustomerDetailsModal = (
    cust: UserProfile,
    tab: CustomerPageTab = 'cars',
    autoAddCar = false
  ) => {
    setCustomerDetailUid(cust.uid);
    setCustomerDetailTab(tab);
    setCustomerDetailAutoAddCar(autoAddCar);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const activeDetailCustomer = useMemo(
    () => myCustomers.find((c) => c.uid === customerDetailUid) || null,
    [myCustomers, customerDetailUid]
  );

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (custName.trim().length < 2) errs.name = 'Please enter the customer name.';
    if (custPhone.trim().length < 6) errs.phone = 'Please enter a WhatsApp or phone number.';
    if (custEmail.trim() && !isValidEmail(custEmail)) {
      errs.email = 'Please enter a valid email address or leave it blank.';
    }
    setCustErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const digits = custPhone.replace(/[^\d]/g, '') || Date.now().toString();
    const safeEmail = custEmail.trim() || `wa-${digits.slice(-10)}@client.auziotraders.local`;
    const port = getPortById(custPortId);

    setSavingCustomer(true);
    try {
      await createSalesRepCustomer({
        displayName: custName,
        companyName: custCompany.trim() || custName,
        email: safeEmail,
        phone: custPhone,
        secondaryPhone: custSecondaryPhone,
        country: custCountry || port.country || 'United Kingdom',
        city: custCity,
        defaultPortId: port.id,
        preferredCurrency: 'JPY',
        consigneeName: custConsigneeName,
        consigneeAddress: custConsigneeAddress,
        notifyParty: custNotifyParty,
        dhlAddress: custDhlAddress,
        vatNumber: custVatNumber,
        paymentTerms: custPaymentTerms,
        preferredCars: custPreferredCars,
        repNotes: custNotes,
        accountType: custType,
        repUid,
        repName,
        repEmail,
        teamLeadUid: staffProfile?.teamLeadUid,
        actorRole: role,
      });
      onNotify(`Added "${custName.trim()}" to My Customers.`);
      setCustomerDrawerOpen(false);
      setActiveTab('customers');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save customer.');
    } finally {
      setSavingCustomer(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 5. Customer Note Update Drawer State
  // ---------------------------------------------------------------------------
  const [custNoteText, setCustNoteText] = useState('');
  const [savingCustNote, setSavingCustNote] = useState(false);

  const openCustomerNoteDrawer = (cust: UserProfile) => {
    setNoteCustomerTarget(cust);
    setCustNoteText(cust.repNotes || cust.kycNote || '');
  };

  const handleSaveCustomerNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteCustomerTarget) return;
    setSavingCustNote(true);
    try {
      await updateSalesRepCustomerNote({
        customer: noteCustomerTarget,
        repNotes: custNoteText,
        actorRole: role,
        actorName: repName,
      });
      onNotify(`Saved notes for "${noteCustomerTarget.displayName}".`);
      setNoteCustomerTarget(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update customer note.');
    } finally {
      setSavingCustNote(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 6. Customer "Request Quote / Sale" Drawer State
  // ---------------------------------------------------------------------------
  const [qsActionMode, setQsActionMode] = useState<'quote' | 'sale'>('quote');
  const [qsCarSource, setQsCarSource] = useState<'auction_car' | 'custom_car'>('auction_car');
  const [qsVendor, setQsVendor] = useState<'AA Japan' | 'Apex Traders'>('AA Japan');
  const [qsStockVehicleId, setQsStockVehicleId] = useState('');
  const [qsMake, setQsMake] = useState('');
  const [qsModel, setQsModel] = useState('');
  const [qsYear, setQsYear] = useState('2020');
  const [qsPortId, setQsPortId] = useState('southampton-uk');
  const [qsBudgetJpy, setQsBudgetJpy] = useState('');
  const [qsNotes, setQsNotes] = useState('');
  const [qsErrors, setQsErrors] = useState<Record<string, string>>({});
  const [savingQuoteOrSale, setSavingQuoteOrSale] = useState(false);

  const openQuoteSaleDrawer = (cust: UserProfile) => {
    setQuoteDrawerCustomer(cust);
    setQsActionMode('quote');
    setQsCarSource('auction_car');
    setQsVendor('AA Japan');
    setQsStockVehicleId('');
    setQsMake('');
    setQsModel('');
    setQsYear('2020');
    setQsPortId(cust.defaultPortId || 'southampton-uk');
    setQsBudgetJpy('');
    setQsNotes('');
    setQsErrors({});
  };

  const handlePickStockForQuoteDrawer = (vid: string) => {
    setQsStockVehicleId(vid);
    const v = availableVehicles.find((item) => item.id === vid);
    if (v) {
      setQsMake(v.make);
      setQsModel(`${v.model} ${v.trim || ''}`.trim());
      setQsYear(String(v.year));
      const exactJpy = getVehicleFixedPriceJpy(v, jpyRate);
      setQsBudgetJpy(exactJpy > 0 ? String(exactJpy) : '');
    }
  };

  const handleSubmitQuoteOrSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quoteDrawerCustomer) return;
    const errs: Record<string, string> = {};
    if (qsMake.trim().length < 2) errs.make = 'Enter the car make (e.g. Toyota).';
    if (qsModel.trim().length < 1) errs.model = 'Enter the car model (e.g. Prado).';
    if (qsActionMode === 'sale' && !(Number(qsBudgetJpy) > 0)) {
      errs.budget = 'Enter the agreed sale price in JPY (¥).';
    }
    setQsErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const exactBudgetJpy = Math.max(0, Math.round(Number(qsBudgetJpy) || 0));
    const budgetUsdEquiv = Math.round(exactBudgetJpy / jpyRate);
    const port = getPortById(qsPortId);
    setSavingQuoteOrSale(true);
    try {
      if (qsActionMode === 'quote') {
        const res = await createSalesRepQuoteRequest({
          customerId: quoteDrawerCustomer.uid,
          customerName: quoteDrawerCustomer.displayName,
          customerCompany: quoteDrawerCustomer.companyName || quoteDrawerCustomer.displayName,
          carSourceType: qsCarSource,
          vendorSource: qsVendor,
          make: qsMake,
          model: qsModel,
          yearMin: Number(qsYear) || 2020,
          yearMax: Number(qsYear) || 2020,
          maxBudgetUsd: budgetUsdEquiv,
          maxBudgetJpy: exactBudgetJpy,
          budgetCurrency: 'JPY',
          destinationCountry: port.country || quoteDrawerCustomer.country || 'United Kingdom',
          destinationPortId: port.id,
          notes: qsNotes,
          repUid,
          repName,
          teamLeadUid: staffProfile?.teamLeadUid,
          actorRole: role,
        });
        onNotify(
          `Quote request ${res.requestCode} sent (${qsCarSource === 'auction_car' ? 'Auction Car' : 'Custom Car'} · ${qsVendor}).`
        );
      } else {
        const selectedVehicle = availableVehicles.find((v) => v.id === qsStockVehicleId);
        const created = await createConnectedExportOrder({
          existingOrders: orders,
          existingFinance: financeRecords,
          invoicePrefix: settings.invoicePrefix || 'AUZ-INV',
          customerId: quoteDrawerCustomer.uid,
          customerName: quoteDrawerCustomer.displayName,
          customerCompany: quoteDrawerCustomer.companyName || quoteDrawerCustomer.displayName,
          vehicleId: selectedVehicle?.id,
          vehicleStockCode:
            selectedVehicle?.stockCode || `REP-${Date.now().toString().slice(-5)}`,
          vehicleTitle: `${qsYear} ${qsMake.trim()} ${qsModel.trim()}`.trim(),
          listingType: qsCarSource === 'auction_car' ? 'auction_listing' : 'auzio_stock',
          destinationCountry: port.country || quoteDrawerCustomer.country || 'United Kingdom',
          destinationPortId: port.id,
          destinationPortName: port.name,
          shippingMethod: 'roro',
          fobUsd: budgetUsdEquiv,
          freightUsd: 0,
          inspectionUsd: 0,
          insuranceUsd: 0,
          cnfPriceNative: exactBudgetJpy,
          paidNativeAmount: 0,
          currency: 'JPY',
          lockedExchangeRate: jpyRate,
          authorizedMaxBidUsd: budgetUsdEquiv,
          assignedRepUid: repUid,
          assignedRepName: repName,
          teamLeadUid: staffProfile?.teamLeadUid,
          actorRole: role,
          actorName: repName,
          initialMilestone: 'vehicle_purchased',
        });
        onNotify(`Sale saved as ${created.orderNumber} (${qsVendor}).`);
      }
      setQuoteDrawerCustomer(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not submit request.');
    } finally {
      setSavingQuoteOrSale(false);
    }
  };

  const repNavTabs = [
    { id: 'leads' as const, label: 'Daily Leads', count: myLeads.length },
    { id: 'customers' as const, label: 'Customers', count: myCustomers.length },
    { id: 'orders' as const, label: 'Orders', count: myOrders.length },
  ];

  const hasStandaloneHeader = Boolean(onExitConsole || onSignOut);

  return (
    <div className={hasStandaloneHeader ? 'min-h-screen flex flex-col bg-[#F8FAFC]' : 'space-y-6'}>
      {/* =================================================================== */}
      {/* SINGLE CLEAN 56px TOP NAVIGATION BAR (Zero Left Sidebar)            */}
      {/* =================================================================== */}
      {hasStandaloneHeader && (
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
          <div className="max-w-[1360px] mx-auto h-14 px-4 sm:px-6 flex items-center justify-between gap-4">
            {/* Left: Auzio Traders Brand Mark */}
            <button
              type="button"
              onClick={onExitConsole}
              title={`Return to ${settings.companyName || 'Auzio Traders'} website`}
              className="flex items-center gap-2.5 min-w-0 cursor-pointer hover:opacity-80 transition-opacity text-left bg-transparent border-0 p-0 shrink-0"
            >
              <img
                src={settings.logoUrl || OFFICIAL_LOGO_URL}
                alt={settings.companyName || 'Auzio Traders'}
                className="h-7 w-auto max-w-[110px] object-contain shrink-0"
              />
              <span className="text-[14.5px] font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hidden sm:inline">
                {settings.companyName || 'Auzio Traders'}
              </span>
            </button>

            {/* Center: Clean Underline Navigation Tabs */}
            <nav
              role="tablist"
              aria-label="Sales Representative Workspace"
              className="hidden md:flex items-center h-full gap-1"
            >
              {repNavTabs.map((tab) => {
                const isActive = !activeDetailCustomer && activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setCustomerDetailUid(null);
                      setCustomerDetailAutoAddCar(false);
                      setActiveTab(tab.id);
                    }}
                    className={`relative h-full px-3.5 inline-flex items-center gap-2 text-[13.5px] transition-colors cursor-pointer whitespace-nowrap border-b-2 ${
                      isActive
                        ? 'border-slate-900 text-slate-900 font-semibold'
                        : 'border-transparent text-slate-500 hover:text-slate-900 font-medium'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`tabular-nums text-[11px] font-medium px-1.5 py-0.5 rounded-full leading-none ${
                        isActive
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </nav>

            {/* Right: Notification Bell + User Profile + Clean Log out Button */}
            <div className="flex items-center gap-2.5 shrink-0">
              {notificationBell}
              <div className="hidden sm:flex items-center gap-2 pr-1">
                <span className="w-7 h-7 rounded-full bg-slate-900 text-white text-[11px] font-semibold flex items-center justify-center shrink-0">
                  {staffInitials}
                </span>
                <span className="text-[13px] font-medium text-slate-700 truncate max-w-[140px]">
                  {repName}
                </span>
              </div>
              {onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 hover:text-rose-600 hover:border-rose-200 text-[12.5px] font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  <span>Log out</span>
                </button>
              )}
            </div>
          </div>

          {/* Mobile underline tabs */}
          <div className="md:hidden border-t border-slate-100 px-4 flex items-center gap-1 overflow-x-auto">
            {repNavTabs.map((tab) => {
              const isActive = !activeDetailCustomer && activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setCustomerDetailUid(null);
                    setCustomerDetailAutoAddCar(false);
                    setActiveTab(tab.id);
                  }}
                  className={`h-10 px-3 inline-flex items-center gap-1.5 text-[13px] border-b-2 whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'border-slate-900 text-slate-900 font-semibold'
                      : 'border-transparent text-slate-500 font-medium'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="tabular-nums text-[11px] text-slate-400">({tab.count})</span>
                </button>
              );
            })}
          </div>
        </header>
      )}

      {/* Main Content Container */}
      <div className={hasStandaloneHeader ? 'flex-1 w-full' : ''}>
        {activeDetailCustomer ? (
          <div className={hasStandaloneHeader ? 'max-w-[1360px] mx-auto px-4 sm:px-6 py-6' : ''}>
            <SalesRepCustomerDetailPage
              key={`${activeDetailCustomer.uid}-${customerDetailTab}-${customerDetailAutoAddCar}`}
              customer={activeDetailCustomer}
              initialTab={customerDetailTab}
              openAddCarInitially={customerDetailAutoAddCar}
              onBack={() => {
                setCustomerDetailUid(null);
                setCustomerDetailAutoAddCar(false);
              }}
              onRequestQuote={(cust) => openQuoteSaleDrawer(cust)}
              role={role}
              repUid={repUid}
              repName={repName}
              teamLeadUid={staffProfile?.teamLeadUid}
              fxRates={fxRates}
              settings={settings}
              myOrders={myOrders}
              allOrders={orders}
              documents={documents}
              onNotify={onNotify}
            />
          </div>
        ) : (
          <>
            {/* =============================================================== */}
            {/* SLEEK LIGHT ARCHITECTURAL PAGE HEADER                           */}
            {/* =============================================================== */}
            <section
              className={
                hasStandaloneHeader
                  ? 'bg-white border-b border-slate-200'
                  : 'bg-white border border-slate-200 rounded-xl shadow-xs'
              }
            >
              <div
                className={
                  hasStandaloneHeader
                    ? 'max-w-[1360px] mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4'
                    : 'px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4'
                }
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="text-[22px] font-semibold tracking-tight text-slate-900">
                      Welcome, {repName}
                    </h1>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200/80">
                      Sales Executive
                    </span>
                  </div>
                  <p className="text-[13.5px] text-slate-500">
                    Track daily dealer calls, manage customer accounts, and follow orders in JPY (¥).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={openAddCustomerDrawer}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 hover:text-slate-900 text-[13px] font-medium shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <UserPlus className="w-4 h-4 text-slate-500 shrink-0" strokeWidth={1.75} />
                    <span>Add Customer</span>
                  </button>
                  <button
                    type="button"
                    onClick={openNewLeadDrawer}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[13px] font-semibold shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4 shrink-0" strokeWidth={2} />
                    <span>Add Daily Lead</span>
                  </button>
                </div>
              </div>
            </section>

            <div
              className={
                hasStandaloneHeader
                  ? 'max-w-[1360px] mx-auto px-4 sm:px-6 py-6 space-y-6'
                  : 'space-y-6 mt-6'
              }
            >
              {/* Inline underline tabs only when embedded inside another console without standalone header */}
              {!hasStandaloneHeader && (
                <div
                  role="tablist"
                  aria-label="Sales Representative Workspace"
                  className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto"
                >
                  {repNavTabs.map((tab) => {
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setActiveTab(tab.id)}
                        className={`h-10 px-3.5 inline-flex items-center gap-2 text-[13.5px] border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                          isActive
                            ? 'border-slate-900 text-slate-900 font-semibold'
                            : 'border-transparent text-slate-500 hover:text-slate-900 font-medium'
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span className="tabular-nums text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* ============================================================= */}
              {/* COMPACT UNIFIED 4-COLUMN KPI STAT STRIP                       */}
              {/* ============================================================= */}
              <KpiStatStrip
                items={[
                  {
                    label: 'Leads Today',
                    value: leadsAddedTodayCount,
                    subtext: `${activeLeadsCount} total active leads`,
                    onClick: () => setActiveTab('leads'),
                  },
                  {
                    label: 'My Customers',
                    value: myCustomers.length,
                    subtext: `${dealerCustomerCount} dealers · ${retailCustomerCount} retail buyers`,
                    onClick: () => setActiveTab('customers'),
                  },
                  {
                    label: 'Active Deals',
                    value: myActiveDealsCount,
                    subtext: `${myOrders.length} total orders`,
                    onClick: () => setActiveTab('orders'),
                  },
                  {
                    label: 'Open Pipeline (JPY)',
                    value: formatRepMoney(myActiveDealsValueJpy, 'JPY'),
                    subtext: 'Active customer order value',
                    tone: 'default',
                    onClick: () => setActiveTab('orders'),
                  },
                ]}
              />

              {/* ============================================================= */}
              {/* ORDERS TAB                                                    */}
              {/* ============================================================= */}
              {activeTab === 'orders' && (
                <SalesRepOrdersTab
                  role={role}
                  isSuperAdmin={isSuperAdmin}
                  repUid={repUid}
                  repName={repName}
                  repEmail={repEmail}
                  teamLeadUid={staffProfile?.teamLeadUid}
                  fxRates={fxRates}
                  settings={settings}
                  myCustomers={myCustomers}
                  myOrders={myOrders}
                  allOrders={orders}
                  documents={documents}
                  initialOpenOrderId={pendingOpenOrderId}
                  onClearInitialOpenOrderId={() => setPendingOpenOrderId(null)}
                  onNotify={onNotify}
                />
              )}

              {/* ============================================================= */}
              {/* TAB 1: DAILY LEADS                                            */}
              {/* ============================================================= */}
              {activeTab === 'leads' && (
                <section className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h2 className="text-[15.5px] font-semibold tracking-tight text-slate-900">
                          Daily Leads
                        </h2>
                        <p className="text-[13px] text-slate-500">
                          Every dealer or buyer you have called or followed up with.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={openNewLeadDrawer}
                        className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 hover:text-slate-900 text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-4 h-4 text-slate-500" strokeWidth={1.75} />
                        <span>Log Call</span>
                      </button>
                    </div>

                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="relative flex-1 max-w-md">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={leadSearch}
                          onChange={(e) => setLeadSearch(e.target.value)}
                          placeholder="Search dealer name, WhatsApp, country, or car..."
                          className="w-full h-9 pl-9 pr-3 text-[13px] bg-slate-50/80 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-slate-400"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                        {(
                          [
                            { id: 'ALL', label: 'All' },
                            { id: 'called_no_answer', label: 'No Answer' },
                            { id: 'interested', label: 'Interested' },
                            { id: 'send_stock_list', label: 'Send Stock' },
                            { id: 'quote_requested', label: 'Quote Req.' },
                          ] as const
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setLeadStatusFilter(f.id)}
                            className={`h-7 px-2.5 rounded-md text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              leadStatusFilter === f.id
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {filteredLeads.length === 0 ? (
                    <div className="p-8">
                      <EmptyState
                        icon={<PhoneCall className="w-5 h-5" />}
                        title={
                          myLeads.length === 0
                            ? 'No daily leads logged yet'
                            : 'No leads match your filter'
                        }
                        description={
                          myLeads.length === 0
                            ? 'Log your dealer calls to track WhatsApp numbers, desired models, and follow-up dates.'
                            : 'Try clearing your search box or selecting All call statuses.'
                        }
                        actionLabel="Add Daily Lead"
                        onAction={openNewLeadDrawer}
                      />
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {filteredLeads.map((lead) => {
                        const callStatus = getCallStatusFromInquiry(lead);
                        const statusMeta = CALL_STATUS_META[callStatus];
                        const statusTone =
                          callStatus === 'converted_customer'
                            ? 'green'
                            : callStatus === 'quote_requested'
                              ? 'red'
                              : callStatus === 'send_stock_list'
                                ? 'amber'
                                : callStatus === 'interested'
                                  ? 'blue'
                                  : 'neutral';
                        const isConverted =
                          callStatus === 'converted_customer' ||
                          Boolean(lead.convertedCustomerId);
                        const waUrl = buildWhatsAppHref(
                          lead.buyerPhone,
                          `Hello ${lead.buyerName}, this is ${repName} from Auzio Traders Japan regarding ${lead.vehicleTitle || 'Japanese export cars'}.`
                        );

                        return (
                          <div
                            key={lead.id}
                            className="px-5 py-3.5 hover:bg-slate-50/80 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3.5"
                          >
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2.5">
                                <h3 className="text-[14.5px] font-semibold text-slate-900">
                                  {lead.buyerName}
                                </h3>
                                <StatusBadge tone={statusTone} label={statusMeta.label} />
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-slate-500">
                                <span className="font-mono text-[12px] text-slate-700">
                                  {lead.buyerPhone || 'No WhatsApp'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {lead.buyerCountry || 'United Kingdom'}
                                  {lead.destinationPortName ? ` (${lead.destinationPortName})` : ''}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="text-slate-700 font-medium">
                                  {lead.vehicleTitle || 'General Stock'}
                                </span>
                                {lead.nextFollowUpDate && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="inline-flex items-center gap-1 text-slate-700 tabular-nums">
                                      <Calendar className="w-3 h-3 text-slate-400" />
                                      Follow-up {lead.nextFollowUpDate}
                                    </span>
                                  </>
                                )}
                              </div>

                              {(lead.adminNotes || lead.message) && (
                                <p className="text-[12.5px] text-slate-500 line-clamp-1">
                                  {lead.adminNotes || lead.message}
                                </p>
                              )}
                            </div>

                            {/* Clean Subtle Row Actions */}
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {waUrl ? (
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-[12px] font-medium transition-colors whitespace-nowrap shrink-0"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" strokeWidth={1.75} />
                                  <span>WhatsApp</span>
                                </a>
                              ) : (
                                <span className="inline-flex items-center h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-400 text-[12px] whitespace-nowrap">
                                  No Phone
                                </span>
                              )}

                              <button
                                type="button"
                                onClick={() => openLeadNoteDrawer(lead)}
                                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <StickyNote className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.75} />
                                <span>Note</span>
                              </button>

                              {isConverted ? (
                                <StatusBadge tone="green" label="Customer" />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openMoveToCustomerDrawer(lead)}
                                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <ArrowRightLeft className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.75} />
                                  <span>Move to Customer</span>
                                </button>
                              )}

                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteLeadTarget(lead)}
                                  title="Delete lead (Super Admin only)"
                                  aria-label={`Delete lead ${lead.buyerName}`}
                                  className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer shrink-0"
                                >
                                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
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

              {/* ============================================================= */}
              {/* TAB 2: CUSTOMERS (+ QUOTES & DEALS)                           */}
              {/* ============================================================= */}
              {activeTab === 'customers' && (
                <div className="space-y-6">
                  <section className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
                    <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h2 className="text-[15.5px] font-semibold tracking-tight text-slate-900">
                          Customers
                        </h2>
                        <p className="text-[13px] text-slate-500">
                          Click any customer to open their full workspace for vehicles, payments, and shipping.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative w-full sm:w-64">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={customerSearch}
                            onChange={(e) => setCustomerSearch(e.target.value)}
                            placeholder="Search customers..."
                            className="w-full h-9 pl-9 pr-3 text-[13px] bg-slate-50/80 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-slate-400"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={openAddCustomerDrawer}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 text-[13px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <UserPlus className="w-4 h-4 text-slate-500" strokeWidth={1.75} />
                          <span>Add Customer</span>
                        </button>
                      </div>
                    </div>

                    {filteredCustomers.length === 0 ? (
                      <div className="p-8">
                        <EmptyState
                          icon={<Users className="w-5 h-5" />}
                          title={
                            myCustomers.length === 0
                              ? 'No customers yet'
                              : 'No customers match your search'
                          }
                          description={
                            myCustomers.length === 0
                              ? 'Add a buyer directly or convert a warm lead from Daily Leads.'
                              : 'Try searching by name, company, WhatsApp number, or country.'
                          }
                          actionLabel="Add Customer"
                          onAction={openAddCustomerDrawer}
                        />
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {filteredCustomers.map((cust) => {
                          const port = getPortById(cust.defaultPortId || 'southampton-uk');
                          const custCars = myOrders.filter((o) => {
                            if (o.customerId && o.customerId === cust.uid) return true;
                            const cn = (cust.displayName || '').trim().toLowerCase();
                            return (
                              !o.customerId &&
                              cn &&
                              (o.customerName || '').trim().toLowerCase() === cn
                            );
                          });
                          const custBalanceTotal = Math.round(
                            custCars.reduce(
                              (sum, ord) => sum + getOrderJpyPricing(ord, fxRates).balance,
                              0
                            )
                          );
                          const waUrl = buildWhatsAppHref(
                            cust.phone,
                            `Hello ${cust.displayName}, this is ${repName} from Auzio Traders Japan checking in on your next car shipment.`
                          );
                          const cleanEmail =
                            cust.email && !cust.email.endsWith('@client.auziotraders.local')
                              ? cust.email
                              : '';
                          const notePreview = cust.repNotes || cust.kycNote || '';

                          return (
                            <div
                              key={cust.uid}
                              role="button"
                              tabIndex={0}
                              onClick={() => openCustomerDetailsModal(cust, 'cars')}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  openCustomerDetailsModal(cust, 'cars');
                                }
                              }}
                              className="px-5 py-3.5 hover:bg-slate-50/80 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 cursor-pointer group"
                            >
                              <div className="space-y-1 min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <span className="text-[14.5px] font-semibold text-slate-900 group-hover:text-[#DC2626] transition-colors inline-flex items-center gap-1">
                                    <span>{cust.displayName}</span>
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#DC2626] group-hover:translate-x-0.5 transition-all" />
                                  </span>
                                  {cust.companyName && cust.companyName !== cust.displayName && (
                                    <>
                                      <span className="text-slate-300" aria-hidden="true">
                                        ·
                                      </span>
                                      <span className="text-[13px] text-slate-500">
                                        {cust.companyName}
                                      </span>
                                    </>
                                  )}
                                  <span className="text-[11.5px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                                    {cust.role === 'dealer' ? 'Dealer' : 'Retail'}
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-slate-500">
                                  <span className="font-mono text-[12px] text-slate-700">
                                    {cust.phone || 'No WhatsApp'}
                                  </span>
                                  {cleanEmail && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>{cleanEmail}</span>
                                    </>
                                  )}
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {[cust.city, cust.country || port.country]
                                      .filter(Boolean)
                                      .join(', ')}{' '}
                                    ({port.name})
                                  </span>
                                  {custCars.length > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-medium text-slate-800 tabular-nums">
                                        {custCars.length} {custCars.length === 1 ? 'car' : 'cars'}
                                      </span>
                                      {custBalanceTotal > 0 ? (
                                        <span className="font-semibold text-rose-600 tabular-nums">
                                          {formatRepMoney(custBalanceTotal, 'JPY')} due
                                        </span>
                                      ) : (
                                        <span className="font-medium text-emerald-700">Paid</span>
                                      )}
                                    </>
                                  )}
                                </div>

                                {notePreview && (
                                  <p className="text-[12px] text-slate-400 line-clamp-1">
                                    {notePreview}
                                  </p>
                                )}
                              </div>

                              <div
                                className="flex flex-wrap items-center gap-2 shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {waUrl && (
                                  <a
                                    href={waUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-[12px] font-medium transition-colors whitespace-nowrap shrink-0"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" strokeWidth={1.75} />
                                    <span>WhatsApp</span>
                                  </a>
                                )}

                                <button
                                  type="button"
                                  onClick={() => openCustomerDetailsModal(cust, 'details')}
                                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <Pencil className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.75} />
                                  <span>Edit</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    openCustomerDetailsModal(cust, 'cars', custCars.length === 0)
                                  }
                                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <Car className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.75} />
                                  <span>
                                    {custCars.length > 0 ? `Cars (${custCars.length})` : '+ Add Car'}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => openQuoteSaleDrawer(cust)}
                                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <FileText className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.75} />
                                  <span>Quote</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* Active Quotes & Deals Table */}
                  {(mySourcing.length > 0 || myOrders.length > 0) && (
                    <section className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
                      <div className="px-5 py-4 border-b border-slate-200">
                        <h3 className="text-[15px] font-semibold tracking-tight text-slate-900">
                          Quote Requests &amp; Active Deals
                        </h3>
                        <p className="text-[12.5px] text-slate-500">
                          Recent price requests and confirmed car deals in JPY (¥).
                        </p>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="auzio-table">
                          <thead>
                            <tr>
                              <th>Ref</th>
                              <th>Customer</th>
                              <th>Vehicle</th>
                              <th>Type &amp; Supplier</th>
                              <th className="text-right">Value (JPY)</th>
                              <th>Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {myOrders.slice(0, 10).map((ord) => {
                              const jpy = getOrderJpyPricing(ord, fxRates);
                              return (
                                <tr key={ord.id}>
                                  <td className="font-mono text-xs text-slate-600 whitespace-nowrap">
                                    {ord.orderNumber}
                                  </td>
                                  <td className="font-medium text-slate-900">{ord.customerName}</td>
                                  <td className="text-slate-700">{ord.vehicleTitle}</td>
                                  <td className="text-slate-500 text-[12.5px]">Confirmed Order</td>
                                  <td className="text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                    {formatRepMoney(jpy.cnf, 'JPY')}
                                  </td>
                                  <td className="whitespace-nowrap">
                                    <StatusBadge
                                      tone={
                                        ord.milestone === 'completed'
                                          ? 'green'
                                          : ord.milestone === 'payment_pending'
                                            ? 'amber'
                                            : 'blue'
                                      }
                                      label={ord.milestone.replace(/_/g, ' ')}
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                            {mySourcing.slice(0, 15).map((req) => (
                              <tr key={req.id}>
                                <td className="font-mono text-xs text-slate-600 whitespace-nowrap">
                                  {req.requestCode}
                                </td>
                                <td className="font-medium text-slate-900">{req.customerName}</td>
                                <td className="text-slate-700">
                                  {req.yearMin} {req.make} {req.model}
                                </td>
                                <td className="text-slate-500 text-[12.5px] whitespace-nowrap">
                                  {req.carSourceType === 'custom_car' ? 'Custom Car' : 'Auction Car'} ·{' '}
                                  {req.vendorSource || 'AA Japan'}
                                </td>
                                <td className="text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                  {typeof req.maxBudgetJpy === 'number' && req.maxBudgetJpy > 0
                                    ? formatRepMoney(req.maxBudgetJpy, 'JPY')
                                    : fmt(req.maxBudgetUsd || 0)}
                                </td>
                                <td className="whitespace-nowrap">
                                  <StatusBadge
                                    tone={
                                      req.status === 'approved'
                                        ? 'green'
                                        : req.status === 'new'
                                          ? 'amber'
                                          : 'blue'
                                    }
                                    label={
                                      req.status === 'new'
                                        ? 'Waiting for Price'
                                        : req.status === 'options_sent'
                                          ? 'Options Sent'
                                          : req.status === 'quoted'
                                            ? 'Quoted'
                                            : req.status === 'approved'
                                              ? 'Approved'
                                              : 'Closed'
                                    }
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* =================================================================== */}
      {/* MODAL 1: + LOG CALL / DAILY LEAD                                    */}
      {/* =================================================================== */}
      <SlideDrawer
        open={leadDrawerOpen}
        onClose={() => setLeadDrawerOpen(false)}
        widthClass="max-w-2xl"
        title="Log Call / Daily Lead"
        subtitle="Add a new dealer call or inquiry in seconds."
        footer={
          <>
            <button
              type="button"
              onClick={() => setLeadDrawerOpen(false)}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white text-[13px] font-semibold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="rep-daily-lead-form"
              disabled={savingLead}
              className="h-9 px-4 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[13px] font-medium cursor-pointer disabled:opacity-60"
            >
              {savingLead ? 'Saving...' : 'Save Daily Lead'}
            </button>
          </>
        }
      >
        <form id="rep-daily-lead-form" onSubmit={handleSaveDailyLead} className="space-y-4">
          <div>
            <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
              Dealer Name *
            </label>
            <input
              type="text"
              value={leadDealerName}
              onChange={(e) => setLeadDealerName(e.target.value)}
              placeholder="e.g. James Motors / Ahmed Auto"
              className="auzio-input"
            />
            <FieldError message={leadErrors.dealerName} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                WhatsApp Number *
              </label>
              <input
                type="text"
                value={leadWhatsapp}
                onChange={(e) => setLeadWhatsapp(e.target.value)}
                placeholder="+44 7700 900123"
                className="auzio-input"
              />
              <FieldError message={leadErrors.whatsapp} />
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Email (Optional)
              </label>
              <input
                type="email"
                value={leadEmail}
                onChange={(e) => setLeadEmail(e.target.value)}
                placeholder="dealer@example.com"
                className="auzio-input"
              />
              <FieldError message={leadErrors.email} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Country
              </label>
              <input
                type="text"
                value={leadCountry}
                onChange={(e) => setLeadCountry(e.target.value)}
                placeholder="United Kingdom"
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Port
              </label>
              <select
                value={leadPortId}
                onChange={(e) => {
                  setLeadPortId(e.target.value);
                  const found = getPortById(e.target.value);
                  if (found.country) setLeadCountry(found.country);
                }}
                className="auzio-input"
              >
                {GLOBAL_PORTS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}, {p.country}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
              Car Wanted *
            </label>
            <input
              type="text"
              value={leadCarWanted}
              onChange={(e) => setLeadCarWanted(e.target.value)}
              placeholder="e.g. 2019 Toyota Prado Diesel or Honda Fit Hybrid"
              className="auzio-input"
            />
            <FieldError message={leadErrors.carWanted} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Call Status
              </label>
              <select
                value={leadCallStatus}
                onChange={(e) =>
                  setLeadCallStatus(
                    e.target.value as Exclude<CallStatusKey, 'converted_customer'>
                  )
                }
                className="auzio-input"
              >
                {CALL_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Next Follow-up Date
              </label>
              <input
                type="date"
                value={leadNextFollowUp}
                onChange={(e) => setLeadNextFollowUp(e.target.value)}
                className="auzio-input"
              />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
              Call Notes (Optional)
            </label>
            <textarea
              rows={3}
              value={leadNotes}
              onChange={(e) => setLeadNotes(e.target.value)}
              placeholder="Write what they asked for or when to call back..."
              className="w-full p-3 text-[13px] bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0B1B33]"
            />
          </div>

        </form>
      </SlideDrawer>

      {/* =================================================================== */}
      {/* MODAL 2: UPDATE LEAD NOTE                                           */}
      {/* =================================================================== */}
      <SlideDrawer
        open={Boolean(noteLeadTarget)}
        onClose={() => setNoteLeadTarget(null)}
        widthClass="max-w-lg"
        title={noteLeadTarget ? `Update Note — ${noteLeadTarget.buyerName}` : 'Update Note'}
        subtitle="Update call result, follow-up date, and your latest notes."
        footer={
          <>
            <button
              type="button"
              onClick={() => setNoteLeadTarget(null)}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white text-[13px] font-semibold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="rep-lead-note-form"
              disabled={savingLeadNote}
              className="h-10 px-5 rounded-lg bg-[#0B1B33] hover:bg-[#13284A] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingLeadNote ? 'Saving...' : 'Save Note'}
            </button>
          </>
        }
      >
        <form id="rep-lead-note-form" onSubmit={handleSaveLeadNote} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Call Status
              </label>
              <select
                value={editLeadStatus}
                onChange={(e) => setEditLeadStatus(e.target.value as CallStatusKey)}
                className="auzio-input"
              >
                {CALL_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
                <option value="converted_customer">Moved to Customer</option>
              </select>
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Next Follow-up Date
              </label>
              <input
                type="date"
                value={editLeadFollowUp}
                onChange={(e) => setEditLeadFollowUp(e.target.value)}
                className="auzio-input"
              />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
              Call Notes
            </label>
            <textarea
              rows={4}
              value={editLeadNoteText}
              onChange={(e) => setEditLeadNoteText(e.target.value)}
              placeholder="Write your update from the call or WhatsApp chat..."
              className="w-full p-3 text-[13px] bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0B1B33]"
            />
          </div>

          {noteLeadTarget?.followUpHistory && noteLeadTarget.followUpHistory.length > 0 && (
            <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
              <div className="text-[12px] font-semibold text-[#64748B]">Previous Notes</div>
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {noteLeadTarget.followUpHistory.slice(0, 5).map((item, idx) => (
                  <div
                    key={`${item.timestamp}-${idx}`}
                    className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[12.5px]"
                  >
                    <div className="text-[#0F172A]">{item.note}</div>
                    <div className="text-[11.5px] text-[#64748B] mt-1 tabular-nums">
                      {item.actorName} · {formatDate(item.timestamp)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        </form>
      </SlideDrawer>

      {/* =================================================================== */}
      {/* MODAL 3: MOVE LEAD TO CUSTOMER (NO RETYPING)                        */}
      {/* =================================================================== */}
      <SlideDrawer
        open={Boolean(convertLeadTarget)}
        onClose={() => setConvertLeadTarget(null)}
        widthClass="max-w-lg"
        title="Move Lead to Customer"
        subtitle="Their name, WhatsApp, country, and port are already filled in."
        footer={
          <>
            <button
              type="button"
              onClick={() => setConvertLeadTarget(null)}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white text-[13px] font-semibold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="rep-convert-lead-form"
              disabled={convertingLead}
              className="h-10 px-5 rounded-lg bg-[#0B1B33] hover:bg-[#13284A] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
            >
              {convertingLead ? 'Moving...' : 'Save as Customer'}
            </button>
          </>
        }
      >
        {convertLeadTarget && (
          <form id="rep-convert-lead-form" onSubmit={handleConfirmMoveToCustomer} className="space-y-4">
            <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1 text-[13px]">
              <div className="font-bold text-[#0F172A]">{convertLeadTarget.buyerName}</div>
              <div className="text-[#475569] tabular-nums">
                {convertLeadTarget.buyerPhone} · {convertLeadTarget.buyerCountry} (
                {convertLeadTarget.destinationPortName})
              </div>
              {convertLeadTarget.vehicleTitle && (
                <div className="text-[#64748B]">Interested in: {convertLeadTarget.vehicleTitle}</div>
              )}
            </div>

            <div>
              <span className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Customer Type
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'dealer', label: 'Dealer' },
                    { id: 'customer', label: 'Retail Buyer' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setConvType(opt.id)}
                    className={`h-10 rounded-lg text-[13px] font-semibold border cursor-pointer ${
                      convType === opt.id
                        ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                        : 'bg-white text-[#334155] border-[#CBD5E1]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Company / Yard Name
              </label>
              <input
                type="text"
                value={convCompany}
                onChange={(e) => setConvCompany(e.target.value)}
                className="auzio-input"
              />
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Email (Optional)
              </label>
              <input
                type="email"
                value={convEmail}
                onChange={(e) => setConvEmail(e.target.value)}
                placeholder="Leave blank if they only use WhatsApp"
                className="auzio-input"
              />
            </div>

            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Customer Notes
              </label>
              <textarea
                rows={3}
                value={convNotes}
                onChange={(e) => setConvNotes(e.target.value)}
                className="w-full p-3 text-[13px] bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0B1B33]"
              />
            </div>

          </form>
        )}
      </SlideDrawer>

      {/* =================================================================== */}
      {/* MODAL 4: + ADD CUSTOMER                                             */}
      {/* =================================================================== */}
      <SlideDrawer
        open={customerDrawerOpen}
        onClose={() => setCustomerDrawerOpen(false)}
        widthClass="max-w-2xl"
        title="Add Customer"
        subtitle="Save a verified buyer or dealer directly under your account."
        footer={
          <>
            <button
              type="button"
              onClick={() => setCustomerDrawerOpen(false)}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white text-[13px] font-semibold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="rep-add-customer-form"
              disabled={savingCustomer}
              className="h-10 px-5 rounded-lg bg-[#0B1B33] hover:bg-[#13284A] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingCustomer ? 'Saving...' : 'Save Customer'}
            </button>
          </>
        }
      >
        <form id="rep-add-customer-form" onSubmit={handleSaveCustomer} className="space-y-4">
          <div>
            <span className="block text-[13px] font-semibold text-[#0F172A] mb-1">
              Customer Type
            </span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'dealer', label: 'Dealer' },
                  { id: 'customer', label: 'Retail Buyer' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCustType(opt.id)}
                  className={`h-10 rounded-lg text-[13px] font-semibold border cursor-pointer ${
                    custType === opt.id
                      ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                      : 'bg-white text-[#334155] border-[#CBD5E1]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Full Name *
              </label>
              <input
                type="text"
                value={custName}
                onChange={(e) => setCustName(e.target.value)}
                placeholder="e.g. David Clarke"
                className="auzio-input"
              />
              <FieldError message={custErrors.name} />
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Company / Yard Name
              </label>
              <input
                type="text"
                value={custCompany}
                onChange={(e) => setCustCompany(e.target.value)}
                placeholder="e.g. Clarke Imports Ltd"
                className="auzio-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                WhatsApp Number *
              </label>
              <input
                type="text"
                value={custPhone}
                onChange={(e) => setCustPhone(e.target.value)}
                placeholder="+44 7700 900123"
                className="auzio-input"
              />
              <FieldError message={custErrors.phone} />
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Email (Optional)
              </label>
              <input
                type="email"
                value={custEmail}
                onChange={(e) => setCustEmail(e.target.value)}
                placeholder="buyer@example.com"
                className="auzio-input"
              />
              <FieldError message={custErrors.email} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Country
              </label>
              <input
                type="text"
                value={custCountry}
                onChange={(e) => setCustCountry(e.target.value)}
                placeholder="United Kingdom"
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                City / Area
              </label>
              <input
                type="text"
                value={custCity}
                onChange={(e) => setCustCity(e.target.value)}
                placeholder="e.g. London"
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Default Port
              </label>
              <select
                value={custPortId}
                onChange={(e) => {
                  setCustPortId(e.target.value);
                  const p = getPortById(e.target.value);
                  if (p.country) setCustCountry(p.country);
                }}
                className="auzio-input"
              >
                {GLOBAL_PORTS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}, {p.country}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Account Currency
              </label>
              <div className="auzio-input bg-[#F8FAFC] flex items-center justify-between font-semibold text-[#0B1426]">
                <span>JPY (¥) — Japanese Yen</span>
                <span className="rounded bg-[#0B1426] px-1.5 py-0.5 text-[10px] font-bold text-white uppercase">
                  Locked
                </span>
              </div>
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Second / Office Phone
              </label>
              <input
                type="text"
                value={custSecondaryPhone}
                onChange={(e) => setCustSecondaryPhone(e.target.value)}
                placeholder="Optional"
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                VAT / Tax Number
              </label>
              <input
                type="text"
                value={custVatNumber}
                onChange={(e) => setCustVatNumber(e.target.value)}
                placeholder="Optional"
                className="auzio-input"
              />
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-3">
            <div className="text-[12px] font-bold text-[#0B1426]">
              Shipping &amp; Document Details (Optional — can be edited anytime)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={custConsigneeName}
                onChange={(e) => setCustConsigneeName(e.target.value)}
                placeholder="Consignee Name (for B/L)"
                className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
              />
              <input
                type="text"
                value={custNotifyParty}
                onChange={(e) => setCustNotifyParty(e.target.value)}
                placeholder="Notify Party / Clearing Agent"
                className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
              />
              <input
                type="text"
                value={custConsigneeAddress}
                onChange={(e) => setCustConsigneeAddress(e.target.value)}
                placeholder="Consignee Address"
                className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
              />
              <input
                type="text"
                value={custDhlAddress}
                onChange={(e) => setCustDhlAddress(e.target.value)}
                placeholder="DHL Address (for original papers)"
                className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
              />
              <input
                type="text"
                value={custPreferredCars}
                onChange={(e) => setCustPreferredCars(e.target.value)}
                placeholder="Cars they usually buy (e.g. Prius, Fit, Grade 4+)"
                className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
              />
              <input
                type="text"
                value={custPaymentTerms}
                onChange={(e) => setCustPaymentTerms(e.target.value)}
                placeholder="Payment terms (e.g. 50% deposit, 50% before arrival)"
                className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
              Notes (Optional)
            </label>
            <textarea
              rows={2}
              value={custNotes}
              onChange={(e) => setCustNotes(e.target.value)}
              placeholder="Preferred models, budget range, payment notes..."
              className="w-full p-3 text-[13px] bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0B1B33]"
            />
          </div>

        </form>
      </SlideDrawer>

      {/* =================================================================== */}
      {/* MODAL 5: UPDATE CUSTOMER NOTE                                       */}
      {/* =================================================================== */}
      <SlideDrawer
        open={Boolean(noteCustomerTarget)}
        onClose={() => setNoteCustomerTarget(null)}
        widthClass="max-w-lg"
        title={noteCustomerTarget ? `Customer Notes — ${noteCustomerTarget.displayName}` : 'Customer Notes'}
        subtitle="Keep your personal notes about this customer up to date."
        footer={
          <>
            <button
              type="button"
              onClick={() => setNoteCustomerTarget(null)}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white text-[13px] font-semibold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="rep-customer-note-form"
              disabled={savingCustNote}
              className="h-10 px-5 rounded-lg bg-[#0B1B33] hover:bg-[#13284A] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingCustNote ? 'Saving...' : 'Save Notes'}
            </button>
          </>
        }
      >
        <form id="rep-customer-note-form" onSubmit={handleSaveCustomerNote} className="space-y-4">
          <div>
            <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
              Notes
            </label>
            <textarea
              rows={5}
              value={custNoteText}
              onChange={(e) => setCustNoteText(e.target.value)}
              placeholder="Write what cars they usually buy, shipping preferences, or follow-up reminders..."
              className="w-full p-3 text-[13px] bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0B1B33]"
            />
          </div>
        </form>
      </SlideDrawer>

      {/* =================================================================== */}
      {/* MODAL 6: REQUEST QUOTE / SALE FOR CUSTOMER                          */}
      {/* =================================================================== */}
      <SlideDrawer
        open={Boolean(quoteDrawerCustomer)}
        onClose={() => setQuoteDrawerCustomer(null)}
        widthClass="max-w-2xl"
        title={
          quoteDrawerCustomer
            ? `Request Quote / Sale — ${quoteDrawerCustomer.displayName}`
            : 'Request Quote / Sale'
        }
        subtitle="Pick Auction Car or Custom Car and choose AA Japan or Apex Traders."
        footer={
          <>
            <button
              type="button"
              onClick={() => setQuoteDrawerCustomer(null)}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white text-[13px] font-semibold text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="rep-quote-sale-form"
              disabled={savingQuoteOrSale}
              className="h-9 px-4 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[13px] font-medium cursor-pointer disabled:opacity-60"
            >
              {savingQuoteOrSale
                ? 'Saving...'
                : qsActionMode === 'sale'
                  ? 'Save Confirmed Sale'
                  : 'Send Quote Request'}
            </button>
          </>
        }
      >
        <form id="rep-quote-sale-form" onSubmit={handleSubmitQuoteOrSale} className="space-y-4">
          {/* Request Quote vs Save Confirmed Sale */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-[#F1F5F9] rounded-lg">
            <button
              type="button"
              onClick={() => setQsActionMode('quote')}
              className={`h-9 rounded-md text-[13px] font-semibold cursor-pointer transition-colors ${
                qsActionMode === 'quote'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              Ask for Quote
            </button>
            <button
              type="button"
              onClick={() => setQsActionMode('sale')}
              className={`h-9 rounded-md text-[13px] font-semibold cursor-pointer transition-colors ${
                qsActionMode === 'sale'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              Record Confirmed Sale
            </button>
          </div>

          {/* Car Type: Auction Car or Custom Car */}
          <div>
            <span className="block text-[13px] font-semibold text-[#0F172A] mb-1">
              Car Type
            </span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'auction_car', label: 'Auction Car' },
                  { id: 'custom_car', label: 'Custom Car' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setQsCarSource(opt.id)}
                  className={`h-10 rounded-lg text-[13px] font-semibold border cursor-pointer transition-colors ${
                    qsCarSource === opt.id
                      ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                      : 'bg-white text-[#334155] border-[#CBD5E1] hover:border-[#0B1B33]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Supplier: AA Japan or Apex Traders */}
          <div>
            <span className="block text-[13px] font-semibold text-[#0F172A] mb-1">
              Supplier
            </span>
            <div className="grid grid-cols-2 gap-2">
              {(['AA Japan', 'Apex Traders'] as const).map((vendor) => (
                <button
                  key={vendor}
                  type="button"
                  onClick={() => setQsVendor(vendor)}
                  className={`h-10 rounded-lg text-[13px] font-semibold border cursor-pointer transition-colors ${
                    qsVendor === vendor
                      ? 'bg-[#C8102E] text-white border-[#C8102E]'
                      : 'bg-white text-[#334155] border-[#CBD5E1] hover:border-[#C8102E]'
                  }`}
                >
                  {vendor}
                </button>
              ))}
            </div>
          </div>

          {/* Optional Stock Car Picker */}
          {availableVehicles.length > 0 && (
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Pick a Stock Car (Optional)
              </label>
              <select
                value={qsStockVehicleId}
                onChange={(e) => handlePickStockForQuoteDrawer(e.target.value)}
                className="auzio-input"
              >
                <option value="">Type custom car details below...</option>
                {availableVehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.year} {v.make} {v.model} ({v.stockCode}) — ¥{getVehicleFixedPriceJpy(v, jpyRate).toLocaleString()}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Car Make *
              </label>
              <input
                type="text"
                value={qsMake}
                onChange={(e) => setQsMake(e.target.value)}
                placeholder="e.g. Toyota"
                className="auzio-input"
              />
              <FieldError message={qsErrors.make} />
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Car Model *
              </label>
              <input
                type="text"
                value={qsModel}
                onChange={(e) => setQsModel(e.target.value)}
                placeholder="e.g. Land Cruiser Prado"
                className="auzio-input"
              />
              <FieldError message={qsErrors.model} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                Year
              </label>
              <input
                type="number"
                step="1"
                inputMode="numeric"
                min={1990}
                max={2027}
                value={qsYear}
                onChange={(e) => setQsYear(e.target.value)}
                className="auzio-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                {qsActionMode === 'sale' ? 'Agreed Car Price (JPY ¥) *' : 'Customer Budget (JPY ¥)'}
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
                  value={qsBudgetJpy}
                  onChange={(e) => setQsBudgetJpy(e.target.value)}
                  placeholder="e.g. 2500000"
                  className="w-full h-10 px-3 text-[13.5px] bg-white tabular-nums font-semibold text-[#0F172A] focus:outline-none"
                />
              </div>
              {Number(qsBudgetJpy) > 0 && (
                <p className="mt-1 text-[11px] font-medium text-[#64748B] tabular-nums">
                  ¥{Math.round(Number(qsBudgetJpy)).toLocaleString()}
                </p>
              )}
              <FieldError message={qsErrors.budget} />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
              Destination Port
            </label>
            <select
              value={qsPortId}
              onChange={(e) => setQsPortId(e.target.value)}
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
            <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
              Notes
            </label>
            <textarea
              rows={3}
              value={qsNotes}
              onChange={(e) => setQsNotes(e.target.value)}
              placeholder="Color, auction grade, shipping preference..."
              className="w-full p-3 text-[13px] bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0B1B33]"
            />
          </div>

        </form>
      </SlideDrawer>

      {/* Super Admin Only: Delete Lead Confirmation */}
      <ConfirmModal
        open={Boolean(deleteLeadTarget) && isSuperAdmin}
        onCancel={() => setDeleteLeadTarget(null)}
        onConfirm={handleConfirmDeleteLead}
        loading={deletingLead}
        title="Delete this lead permanently?"
        description={
          deleteLeadTarget
            ? `This will permanently delete "${deleteLeadTarget.buyerName}" from leads. Only Super Admins can delete records.`
            : ''
        }
        confirmLabel="Delete Lead"
        danger
      />
    </div>
  );
}
