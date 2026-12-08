import {
  ArrowRightLeft,
  Calendar,
  Car,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  FileText,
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
import { useMemo, useState } from 'react';
import { isSuperAdminRole } from '../../data/permissions';
import { GLOBAL_PORTS, getPortById } from '../../data/ports';
import {
  REP_CURRENCY_SYMBOLS,
  REP_ORDER_CURRENCIES,
  convertRepMoney,
  createConnectedExportOrder,
  createSalesRepCustomer,
  createSalesRepDailyLead,
  createSalesRepQuoteRequest,
  formatRepMoney,
  getOrderNativePricing,
  normalizeRepCurrency,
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
  RepOrderCurrency,
  SalesTarget,
  SourcingRequest,
  UserProfile,
  UserRole,
  Vehicle,
} from '../../types/portal';
import { formatDate, formatUsdInCurrency, isValidEmail } from '../../utils/formatters';
import { ConfirmModal, EmptyState, FieldError, SlideDrawer } from '../ui/DesignSystem';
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

  const myActiveDealsValueUsd = useMemo(() => {
    const orderTotal = myOrders.reduce((sum, o) => sum + (Number(o.totalCifUsd) || 0), 0);
    const quoteTotal = myQuotations
      .filter((q) => q.status === 'draft' || q.status === 'sent')
      .reduce((sum, q) => sum + (Number(q.totalCifUsd) || 0), 0);
    const sourcingTotal = mySourcing
      .filter((s) => s.status === 'new' || s.status === 'options_sent')
      .reduce((sum, s) => sum + (Number(s.maxBudgetUsd) || 0), 0);
    return orderTotal + quoteTotal + sourcingTotal;
  }, [myOrders, myQuotations, mySourcing]);

  const fmt = (usd: number) => formatUsdInCurrency(usd, currency, fxRates);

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
  const [custPrefCurrency, setCustPrefCurrency] = useState<RepOrderCurrency>('GBP');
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
    setCustPrefCurrency('GBP');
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
        preferredCurrency: custPrefCurrency,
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
  const [qsBudgetUsd, setQsBudgetUsd] = useState('');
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
    setQsBudgetUsd('');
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
      setQsBudgetUsd(String(v.fobPriceUsd || ''));
    }
  };

  const handleSubmitQuoteOrSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quoteDrawerCustomer) return;
    const errs: Record<string, string> = {};
    if (qsMake.trim().length < 2) errs.make = 'Enter the car make (e.g. Toyota).';
    if (qsModel.trim().length < 1) errs.model = 'Enter the car model (e.g. Prado).';
    if (qsActionMode === 'sale' && !(Number(qsBudgetUsd) > 0)) {
      errs.budget = 'Enter the agreed sale price in USD.';
    }
    setQsErrors(errs);
    if (Object.keys(errs).length > 0) return;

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
          maxBudgetUsd: Number(qsBudgetUsd) || 12000,
          budgetCurrency: currency,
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
          fobUsd: Number(qsBudgetUsd) || 0,
          freightUsd: 1450,
          inspectionUsd: 285,
          insuranceUsd: 180,
          currency,
          lockedExchangeRate: fxRates[currency] || 1,
          authorizedMaxBidUsd: Number(qsBudgetUsd) || 0,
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

  return (
    <div className="space-y-6">
      {activeDetailCustomer ? (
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
      ) : (
        <>
      {/* =================================================================== */}
      {/* TOP WELCOME BANNER WITH ONLY 2 LARGE ACTION BUTTONS                 */}
      {/* =================================================================== */}
      <section className="rounded-xl bg-[#0B1B33] text-white p-6 sm:p-7 border border-[#0B1B33]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5 max-w-2xl">
            <h1 className="text-[24px] sm:text-[28px] font-bold tracking-tight text-white">
              Welcome, {repName}
            </h1>
            <p className="text-[14px] sm:text-[15px] text-[#CBD5E1] leading-relaxed">
              Log your daily dealer calls, look after your customers, and ask for car quotes in one simple place.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={openNewLeadDrawer}
              className="inline-flex items-center gap-2 h-11 px-5 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[14px] font-semibold shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
              <span>Add Daily Lead</span>
            </button>
            <button
              type="button"
              onClick={openAddCustomerDrawer}
              className="inline-flex items-center gap-2 h-11 px-5 rounded-lg bg-white hover:bg-[#F1F5F9] text-[#0B1B33] text-[14px] font-semibold shadow-sm transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserPlus className="w-4 h-4 shrink-0" strokeWidth={2} />
              <span>Add Customer</span>
            </button>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* 3 SIMPLE KPI CARDS                                                  */}
      {/* =================================================================== */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => setActiveTab('leads')}
          className={`bg-white rounded-xl p-5 border text-left transition-colors cursor-pointer ${
            activeTab === 'leads'
              ? 'border-[#0B1B33] shadow-xs'
              : 'border-[#E2E8F0] hover:border-[#94A3B8]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#475569]">My Leads Today</span>
            <PhoneCall className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
          </div>
          <div className="text-[30px] font-bold text-[#0F172A] mt-2 leading-none tabular-nums">
            {leadsAddedTodayCount}
          </div>
          <p className="text-[13px] text-[#64748B] mt-2 tabular-nums">
            {activeLeadsCount} total active leads
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('customers')}
          className={`bg-white rounded-xl p-5 border text-left transition-colors cursor-pointer ${
            activeTab === 'customers'
              ? 'border-[#0B1B33] shadow-xs'
              : 'border-[#E2E8F0] hover:border-[#94A3B8]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#475569]">My Customers</span>
            <Users className="w-4 h-4 text-[#0B1B33]" strokeWidth={1.75} />
          </div>
          <div className="text-[30px] font-bold text-[#0F172A] mt-2 leading-none tabular-nums">
            {myCustomers.length}
          </div>
          <p className="text-[13px] text-[#64748B] mt-2 tabular-nums">
            {dealerCustomerCount} dealers · {retailCustomerCount} retail buyers
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('orders')}
          className={`bg-white rounded-xl p-5 border text-left transition-colors cursor-pointer ${
            activeTab === 'orders'
              ? 'border-[#0B1B33] shadow-xs'
              : 'border-[#E2E8F0] hover:border-[#94A3B8]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#475569]">My Active Deals</span>
            <ClipboardList className="w-4 h-4 text-[#15803D]" strokeWidth={1.75} />
          </div>
          <div className="text-[30px] font-bold text-[#0F172A] mt-2 leading-none tabular-nums">
            {myActiveDealsCount}
          </div>
          <p className="text-[13px] text-[#64748B] mt-2 tabular-nums">
            Value: <strong className="text-[#0F172A] font-semibold">{fmt(myActiveDealsValueUsd)}</strong>
          </p>
        </button>
      </section>

      {/* =================================================================== */}
      {/* 3 LARGE, EASY-TO-READ WORKSPACE TABS                                */}
      {/* =================================================================== */}
      <div
        role="tablist"
        aria-label="Sales Representative Workspace"
        className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1.5 bg-[#E2E8F0]/70 rounded-xl border border-[#CBD5E1]"
      >
        {(
          [
            { id: 'leads', label: 'My Daily Leads', count: myLeads.length, icon: PhoneCall },
            { id: 'customers', label: 'My Customers', count: myCustomers.length, icon: Users },
            { id: 'orders', label: 'Orders', count: myOrders.length, icon: ClipboardList },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`h-12 px-4 rounded-lg inline-flex items-center justify-center gap-2.5 text-[14px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-[#0B1B33] text-white shadow-sm'
                  : 'bg-transparent text-[#334155] hover:bg-white/80 hover:text-[#0F172A]'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#F87171]' : 'text-[#64748B]'}`}
                strokeWidth={2}
              />
              <span className="truncate">{tab.label}</span>
              <span
                className={`tabular-nums text-[12px] font-bold px-2 py-0.5 rounded-md ${
                  isActive ? 'bg-white/15 text-white' : 'bg-white text-[#334155]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* ORDERS TAB: SINGLE-PAGE ORDER, PAYMENT, SHIPPING & PAPERS TRACKER   */}
      {/* =================================================================== */}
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

      {/* =================================================================== */}
      {/* TAB 1: MY DAILY LEADS                                               */}
      {/* =================================================================== */}
      {activeTab === 'leads' && (
        <section className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
          {/* Toolbar */}
          <div className="p-4 sm:p-5 border-b border-[#E2E8F0] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-[17px] font-bold text-[#0F172A]">My Daily Leads</h2>
                <p className="text-[13px] text-[#64748B]">
                  Every dealer or buyer you have called or followed up with.
                </p>
              </div>
              <button
                type="button"
                onClick={openNewLeadDrawer}
                className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" strokeWidth={2} />
                <span>Log Call / Lead</span>
              </button>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={leadSearch}
                  onChange={(e) => setLeadSearch(e.target.value)}
                  placeholder="Search dealer name, WhatsApp, country, or car..."
                  className="w-full h-10 pl-9 pr-3 text-[13px] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:outline-none focus:border-[#0B1B33]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'called_no_answer', label: 'No Answer' },
                    { id: 'interested', label: 'Interested' },
                    { id: 'send_stock_list', label: 'Send Stock List' },
                    { id: 'quote_requested', label: 'Quote Requested' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setLeadStatusFilter(f.id)}
                    className={`h-8 px-3 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      leadStatusFilter === f.id
                        ? 'bg-[#0B1B33] text-white'
                        : 'bg-[#F1F5F9] text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Leads Table / Cards */}
          {filteredLeads.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={<PhoneCall className="w-6 h-6" />}
                title={myLeads.length === 0 ? 'No daily leads logged yet' : 'No leads match your filter'}
                description={
                  myLeads.length === 0
                    ? 'Click "Log Call / Lead" after calling a dealer so you never lose a WhatsApp number or follow-up date.'
                    : 'Try clearing your search box or selecting All call statuses.'
                }
                actionLabel="Log Call / Lead"
                onAction={openNewLeadDrawer}
              />
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {filteredLeads.map((lead) => {
                const callStatus = getCallStatusFromInquiry(lead);
                const statusMeta = CALL_STATUS_META[callStatus];
                const isConverted = callStatus === 'converted_customer' || Boolean(lead.convertedCustomerId);
                const waUrl = buildWhatsAppHref(
                  lead.buyerPhone,
                  `Hello ${lead.buyerName}, this is ${repName} from Auzio Traders Japan regarding ${lead.vehicleTitle || 'Japanese export cars'}.`
                );

                return (
                  <div
                    key={lead.id}
                    className="p-4 sm:p-5 hover:bg-[#F8FAFC] transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <h3 className="text-[15px] font-bold text-[#0F172A]">{lead.buyerName}</h3>
                        <span
                          className={`inline-flex items-center gap-1.5 text-[12.5px] font-semibold ${statusMeta.textClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                          {statusMeta.label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-[#475569]">
                        <span className="font-medium text-[#0F172A] tabular-nums">
                          {lead.buyerPhone || 'No WhatsApp added'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {lead.buyerCountry || 'United Kingdom'}
                          {lead.destinationPortName ? ` (${lead.destinationPortName})` : ''}
                        </span>
                        {lead.nextFollowUpDate && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-[#0F172A] font-medium tabular-nums">
                              <Calendar className="w-3.5 h-3.5 text-[#C8102E]" />
                              Follow-up: {lead.nextFollowUpDate}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="text-[13.5px] text-[#0F172A]">
                        <span className="text-[#64748B]">Car wanted:</span>{' '}
                        <span className="font-semibold">{lead.vehicleTitle || 'General Stock'}</span>
                      </div>

                      {(lead.adminNotes || lead.message) && (
                        <p className="text-[12.5px] text-[#64748B] line-clamp-2">
                          Note: {lead.adminNotes || lead.message}
                        </p>
                      )}
                    </div>

                    {/* 1-Click Row Actions */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {waUrl ? (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-[12.5px] font-semibold transition-colors whitespace-nowrap shrink-0"
                        >
                          <MessageCircle className="w-3.5 h-3.5" strokeWidth={2} />
                          <span>WhatsApp</span>
                        </a>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#F1F5F9] text-[#94A3B8] text-[12.5px] font-medium whitespace-nowrap">
                          No Phone
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => openLeadNoteDrawer(lead)}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] hover:border-[#0B1B33] text-[#0F172A] text-[12.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <StickyNote className="w-3.5 h-3.5 text-[#475569]" strokeWidth={2} />
                        <span>Update Note</span>
                      </button>

                      {isConverted ? (
                        <span className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] text-[12.5px] font-semibold whitespace-nowrap shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2} />
                          <span>Customer Added</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openMoveToCustomerDrawer(lead)}
                          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#0B1B33] hover:bg-[#13284A] text-white text-[12.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5 text-[#F87171]" strokeWidth={2} />
                          <span>Move to Customer</span>
                        </button>
                      )}

                      {isSuperAdmin && (
                        <button
                          type="button"
                          onClick={() => setDeleteLeadTarget(lead)}
                          title="Delete lead (Super Admin only)"
                          aria-label={`Delete lead ${lead.buyerName}`}
                          className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#DC2626] transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} />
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

      {/* =================================================================== */}
      {/* TAB 2: MY CUSTOMERS (+ ACTIVE QUOTES & DEALS)                       */}
      {/* =================================================================== */}
      {activeTab === 'customers' && (
        <div className="space-y-6">
          <section className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-[17px] font-bold text-[#0F172A]">My Customers</h2>
                <p className="text-[13px] text-[#64748B]">
                  All buyers and dealers you manage. Click WhatsApp, update your notes, or request a quote.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Search customers..."
                    className="w-full h-10 pl-9 pr-3 text-[13px] bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:outline-none focus:border-[#0B1B33]"
                  />
                </div>
                <button
                  type="button"
                  onClick={openAddCustomerDrawer}
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#0B1B33] hover:bg-[#13284A] text-white text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <UserPlus className="w-4 h-4" strokeWidth={2} />
                  <span>Add Customer</span>
                </button>
              </div>
            </div>

            {filteredCustomers.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  icon={<Users className="w-6 h-6" />}
                  title={myCustomers.length === 0 ? 'No customers yet' : 'No customers match your search'}
                  description={
                    myCustomers.length === 0
                      ? 'Add a buyer directly or move a warm lead from My Daily Leads into My Customers.'
                      : 'Try searching by name, company, WhatsApp number, or country.'
                  }
                  actionLabel="Add Customer"
                  onAction={openAddCustomerDrawer}
                />
              </div>
            ) : (
              <div className="divide-y divide-[#E2E8F0]">
                {filteredCustomers.map((cust) => {
                  const port = getPortById(cust.defaultPortId || 'southampton-uk');
                  const custCars = myOrders.filter((o) => {
                    if (o.customerId && o.customerId === cust.uid) return true;
                    const cn = (cust.displayName || '').trim().toLowerCase();
                    return !o.customerId && cn && (o.customerName || '').trim().toLowerCase() === cn;
                  });
                  const prefCurr = normalizeRepCurrency(cust.preferredCurrency || 'GBP');
                  const custBalanceTotal = Math.round(
                    custCars.reduce((sum, ord) => {
                      const p = getOrderNativePricing(ord, fxRates);
                      return sum + convertRepMoney(p.balance, p.currency, prefCurr, fxRates);
                    }, 0)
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
                      className="p-4 sm:p-5 hover:bg-[#F8FAFC] transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4 cursor-pointer group"
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <span className="text-[15px] font-bold text-[#0F172A] group-hover:text-[#C8102E] transition-colors inline-flex items-center gap-1">
                            <span>{cust.displayName}</span>
                            <ChevronRight className="w-4 h-4 text-[#94A3B8] group-hover:text-[#C8102E] group-hover:translate-x-0.5 transition-all" />
                          </span>
                          {cust.companyName && cust.companyName !== cust.displayName && (
                            <>
                              <span className="text-[#CBD5E1]" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-[13.5px] font-medium text-[#475569]">
                                {cust.companyName}
                              </span>
                            </>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              cust.role === 'dealer'
                                ? 'bg-[#0B1426]/10 text-[#0B1426]'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {cust.role === 'dealer' ? 'Dealer' : 'Retail Buyer'}
                          </span>
                          {cust.preferredCurrency && (
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-[11px] font-semibold text-[#475569]">
                              {cust.preferredCurrency}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-[#475569]">
                          <span className="font-medium text-[#0F172A] tabular-nums">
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
                            {[cust.city, cust.country || port.country].filter(Boolean).join(', ')} ({port.name})
                          </span>
                          {custCars.length > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-[#0B1426] tabular-nums">
                                {custCars.length} {custCars.length === 1 ? 'car' : 'cars'} bought
                              </span>
                              {custBalanceTotal > 0 ? (
                                <span className="font-semibold text-[#C8102E] tabular-nums">
                                  ({formatRepMoney(custBalanceTotal, prefCurr)} due)
                                </span>
                              ) : (
                                <span className="font-semibold text-[#15803D]">(Paid)</span>
                              )}
                            </>
                          )}
                        </div>

                        {(cust.preferredCars || cust.paymentTerms || cust.dhlAddress) && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#64748B]">
                            {cust.preferredCars && (
                              <span>
                                <strong className="text-[#475569]">Usually buys:</strong>{' '}
                                {cust.preferredCars}
                              </span>
                            )}
                            {cust.paymentTerms && (
                              <span>
                                <strong className="text-[#475569]">Terms:</strong>{' '}
                                {cust.paymentTerms}
                              </span>
                            )}
                            {cust.dhlAddress && (
                              <span className="text-[#15803D] font-medium">DHL address saved</span>
                            )}
                          </div>
                        )}

                        {notePreview && (
                          <p className="text-[12.5px] text-[#64748B] line-clamp-2">
                            Note: {notePreview}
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
                            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#15803D] hover:bg-[#166534] text-white text-[12.5px] font-semibold transition-colors whitespace-nowrap shrink-0"
                          >
                            <MessageCircle className="w-3.5 h-3.5" strokeWidth={2} />
                            <span>WhatsApp</span>
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => openCustomerDetailsModal(cust, 'details')}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] hover:border-[#0B1B33] text-[#0F172A] text-[12.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Pencil className="w-3.5 h-3.5 text-[#475569]" strokeWidth={2} />
                          <span>Edit Details</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            openCustomerDetailsModal(cust, 'cars', custCars.length === 0)
                          }
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#0B1B33] hover:bg-[#13284A] text-white text-[12.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Car className="w-3.5 h-3.5" strokeWidth={2} />
                          <span>
                            {custCars.length > 0 ? `Cars Bought (${custCars.length})` : '+ Add Car'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openQuoteSaleDrawer(cust)}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[12.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <FileText className="w-3.5 h-3.5" strokeWidth={2} />
                          <span>Quote</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Compact Active Quotes & Sales Summary for this Rep */}
          {(mySourcing.length > 0 || myOrders.length > 0) && (
            <section className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E2E8F0]">
                <h3 className="text-[16px] font-bold text-[#0F172A]">My Quote Requests &amp; Active Deals</h3>
                <p className="text-[12.5px] text-[#64748B]">
                  Recent price requests and confirmed car deals you have submitted.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[12px] font-semibold text-[#475569]">
                      <th className="px-4 py-3">Ref</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Car</th>
                      <th className="px-4 py-3">Type &amp; Supplier</th>
                      <th className="px-4 py-3 text-right">Budget / Value</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {myOrders.slice(0, 10).map((ord) => (
                      <tr key={ord.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 font-semibold text-[#0F172A] tabular-nums whitespace-nowrap">
                          {ord.orderNumber}
                        </td>
                        <td className="px-4 py-3 text-[#0F172A] font-medium">{ord.customerName}</td>
                        <td className="px-4 py-3 text-[#334155]">{ord.vehicleTitle}</td>
                        <td className="px-4 py-3 text-[#64748B]">Confirmed Sale</td>
                        <td className="px-4 py-3 text-right font-semibold text-[#0F172A] tabular-nums whitespace-nowrap">
                          {fmt(ord.totalCifUsd || 0)}
                        </td>
                        <td className="px-4 py-3 text-[#15803D] font-semibold whitespace-nowrap">
                          {ord.milestone.replace(/_/g, ' ')}
                        </td>
                      </tr>
                    ))}
                    {mySourcing.slice(0, 15).map((req) => (
                      <tr key={req.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 font-semibold text-[#0F172A] tabular-nums whitespace-nowrap">
                          {req.requestCode}
                        </td>
                        <td className="px-4 py-3 text-[#0F172A] font-medium">{req.customerName}</td>
                        <td className="px-4 py-3 text-[#334155]">
                          {req.yearMin} {req.make} {req.model}
                        </td>
                        <td className="px-4 py-3 text-[#475569] whitespace-nowrap">
                          {req.carSourceType === 'custom_car' ? 'Custom Car' : 'Auction Car'} ·{' '}
                          {req.vendorSource || 'AA Japan'}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-[#0F172A] tabular-nums whitespace-nowrap">
                          {fmt(req.maxBudgetUsd || 0)}
                        </td>
                        <td className="px-4 py-3 text-[#1D4ED8] font-semibold whitespace-nowrap">
                          {req.status === 'new'
                            ? 'Waiting for Price'
                            : req.status === 'options_sent'
                              ? 'Options Sent'
                              : req.status === 'quoted'
                                ? 'Quoted'
                                : req.status === 'approved'
                                  ? 'Approved'
                                  : 'Closed'}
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
        </>
      )}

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
              className="h-10 px-5 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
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
                Preferred Currency
              </label>
              <select
                value={custPrefCurrency}
                onChange={(e) => setCustPrefCurrency(e.target.value as RepOrderCurrency)}
                className="auzio-input"
              >
                {REP_ORDER_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c} ({REP_CURRENCY_SYMBOLS[c].trim()})
                  </option>
                ))}
              </select>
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
              className="h-10 px-5 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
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
                    {v.year} {v.make} {v.model} ({v.stockCode}) — {fmt(v.fobPriceUsd)}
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
                min={1990}
                max={2027}
                value={qsYear}
                onChange={(e) => setQsYear(e.target.value)}
                className="auzio-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[13px] font-semibold text-[#0F172A] mb-1">
                {qsActionMode === 'sale' ? 'Agreed Car Price (USD) *' : 'Customer Budget (USD)'}
              </label>
              <input
                type="number"
                min={0}
                step={500}
                value={qsBudgetUsd}
                onChange={(e) => setQsBudgetUsd(e.target.value)}
                placeholder="e.g. 16500"
                className="auzio-input tabular-nums"
              />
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
