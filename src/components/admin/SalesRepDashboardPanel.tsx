import {
  Archive,
  Briefcase,
  Car,
  CheckCircle2,
  ClipboardList,
  Edit3,
  ExternalLink,
  FileText,
  History,
  Plus,
  Search,
  ShoppingBag,
  Target,
  Trash2,
  TrendingUp,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { isSuperAdminRole } from '../../data/permissions';
import { GLOBAL_PORTS, getPortById } from '../../data/ports';
import { uploadFileAsset } from '../../lib/firebase';
import {
  archiveSalesPreviousWork,
  createConnectedExportOrder,
  createSalesRepCustomer,
  permanentlyDeleteSalesPreviousWork,
  saveSalesPreviousWork,
} from '../../services/enterpriseService';
import type {
  CompanySettings,
  CurrencyCode,
  ExportOrder,
  FinanceRecord,
  Inquiry,
  ListingType,
  Quotation,
  SalesPreviousWork,
  SalesTarget,
  ShippingMethod,
  SourcingRequest,
  TradeOrderMilestone,
  UserProfile,
  UserRole,
  Vehicle,
} from '../../types/portal';
import {
  calculateUkLandedEstimate,
  formatDate,
  formatUsdInCurrency,
  isValidEmail,
  isValidIntlPhone,
} from '../../utils/formatters';
import {
  ConfirmModal,
  EmptyState,
  FieldError,
  SlideDrawer,
  StatusBadge,
} from '../ui/DesignSystem';

type RepWorkspaceTab = 'overview' | 'customers' | 'sales' | 'previous_work';

interface SalesRepDashboardPanelProps {
  role: UserRole;
  staffProfile: UserProfile | null;
  currency: CurrencyCode;
  fxRates: Record<string, number>;
  settings: CompanySettings;
  users: UserProfile[];
  vehicles: Vehicle[];
  orders: ExportOrder[];
  quotations: Quotation[];
  inquiries: Inquiry[];
  sourcingRequests: SourcingRequest[];
  salesTargets: SalesTarget[];
  financeRecords: FinanceRecord[];
  previousWork: SalesPreviousWork[];
  onNavigateSection: (section: string) => void;
  onNotify: (msg: string) => void;
}

const WORK_TYPE_LABELS: Record<SalesPreviousWork['workType'], string> = {
  vehicle_sale: 'Vehicle Sale',
  dealer_account: 'Dealer Account',
  auction_sourcing: 'Auction Sourcing',
  repeat_client: 'Repeat Client',
  other: 'Other Deal',
};

const MILESTONE_LABELS: Record<TradeOrderMilestone, string> = {
  request_received: 'Request Received',
  options_prepared: 'Options Prepared',
  quotation_sent: 'Quotation Sent',
  customer_approved: 'Customer Approved',
  bid_placed: 'Bid Placed',
  vehicle_purchased: 'Vehicle Purchased',
  payment_pending: 'Payment Pending',
  payment_received: 'Payment Received',
  vehicle_in_yard: 'In Japan Yard',
  export_docs_ready: 'Export Docs Ready',
  shipment_booked: 'Shipment Booked',
  shipped: 'Shipped',
  arrived_port: 'Arrived UK Port',
  completed: 'Completed',
};

export function SalesRepDashboardPanel({
  role,
  staffProfile,
  currency,
  fxRates,
  settings,
  users,
  vehicles,
  orders,
  quotations,
  inquiries,
  sourcingRequests,
  salesTargets,
  financeRecords,
  previousWork,
  onNavigateSection,
  onNotify,
}: SalesRepDashboardPanelProps) {
  const repUid = staffProfile?.uid || '';
  const repName = staffProfile?.displayName || 'Sales Representative';
  const repEmail = (staffProfile?.email || '').toLowerCase();

  const [activeTab, setActiveTab] = useState<RepWorkspaceTab>('overview');
  const [searchTerm, setSearchTerm] = useState('');

  // Slide Drawers
  const [customerDrawerOpen, setCustomerDrawerOpen] = useState(false);
  const [saleDrawerOpen, setSaleDrawerOpen] = useState(false);
  const [prevWorkDrawerOpen, setPrevWorkDrawerOpen] = useState(false);
  const [editingPrevWork, setEditingPrevWork] = useState<SalesPreviousWork | null>(null);
  const isSuperAdmin = isSuperAdminRole(role, staffProfile);
  const [archiveTarget, setArchiveTarget] = useState<SalesPreviousWork | null>(null);
  const [deleteWorkTarget, setDeleteWorkTarget] = useState<SalesPreviousWork | null>(null);
  const [archiving, setArchiving] = useState(false);

  // ---------------------------------------------------------------------------
  // Strictly Scoped Data — ONLY this Sales Representative's Perspective
  // ---------------------------------------------------------------------------
  const myCustomers = useMemo(
    () =>
      users.filter(
        (u) =>
          !u.archived &&
          (u.role === 'customer' || u.role === 'dealer') &&
          (u.assignedRepUid === repUid ||
            (repEmail && (u.assignedRepEmail || '').toLowerCase() === repEmail))
      ),
    [users, repUid, repEmail]
  );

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

  const myInquiries = useMemo(
    () =>
      inquiries.filter(
        (i) =>
          !i.archived &&
          (i.assignedRepUid === repUid ||
            (repEmail && (i.assignedRepEmail || '').toLowerCase() === repEmail))
      ),
    [inquiries, repUid, repEmail]
  );

  const mySourcing = useMemo(
    () =>
      sourcingRequests.filter(
        (r) =>
          r.assignedStaffId === repUid ||
          (r.assignedStaffName || '').toLowerCase() === repName.toLowerCase()
      ),
    [sourcingRequests, repUid, repName]
  );

  const myPreviousWork = useMemo(
    () => previousWork.filter((p) => !p.archived && p.repUid === repUid),
    [previousWork, repUid]
  );

  const myTarget = useMemo(
    () =>
      salesTargets.find(
        (t) => (t.staffEmail || '').toLowerCase() === repEmail
      ) || null,
    [salesTargets, repEmail]
  );

  const availableVehicles = useMemo(
    () => vehicles.filter((v) => !v.archived && v.status === 'available'),
    [vehicles]
  );

  // Personal KPI Totals
  const totalSalesVolumeUsd = useMemo(
    () => myOrders.reduce((sum, o) => sum + (Number(o.totalCifUsd) || 0), 0),
    [myOrders]
  );

  const totalPrevWorkVolumeUsd = useMemo(
    () => myPreviousWork.reduce((sum, p) => sum + (Number(p.dealValueUsd) || 0), 0),
    [myPreviousWork]
  );

  const activeQuotesCount = useMemo(
    () => myQuotations.filter((q) => q.status === 'draft' || q.status === 'sent').length,
    [myQuotations]
  );

  const openLeadsCount = useMemo(
    () => myInquiries.filter((i) => i.status === 'received' || i.status === 'proforma_issued').length,
    [myInquiries]
  );

  const fmt = (usd: number) => formatUsdInCurrency(usd, currency, fxRates);

  // Filtered lists for tabs
  const qLower = searchTerm.trim().toLowerCase();

  const filteredCustomers = useMemo(() => {
    if (!qLower) return myCustomers;
    return myCustomers.filter(
      (c) =>
        (c.displayName || '').toLowerCase().includes(qLower) ||
        (c.companyName || '').toLowerCase().includes(qLower) ||
        (c.email || '').toLowerCase().includes(qLower) ||
        (c.phone || '').toLowerCase().includes(qLower) ||
        (c.country || '').toLowerCase().includes(qLower)
    );
  }, [myCustomers, qLower]);

  const filteredOrders = useMemo(() => {
    if (!qLower) return myOrders;
    return myOrders.filter(
      (o) =>
        (o.orderNumber || '').toLowerCase().includes(qLower) ||
        (o.trackingCode || '').toLowerCase().includes(qLower) ||
        (o.customerName || '').toLowerCase().includes(qLower) ||
        (o.customerCompany || '').toLowerCase().includes(qLower) ||
        (o.vehicleTitle || '').toLowerCase().includes(qLower)
    );
  }, [myOrders, qLower]);

  const filteredPrevWork = useMemo(() => {
    if (!qLower) return myPreviousWork;
    return myPreviousWork.filter(
      (p) =>
        (p.title || '').toLowerCase().includes(qLower) ||
        (p.customerName || '').toLowerCase().includes(qLower) ||
        (p.customerCompany || '').toLowerCase().includes(qLower) ||
        (p.vehicleSummary || '').toLowerCase().includes(qLower) ||
        (p.destinationPort || '').toLowerCase().includes(qLower)
    );
  }, [myPreviousWork, qLower]);

  // ---------------------------------------------------------------------------
  // 1. Add Customer Form State
  // ---------------------------------------------------------------------------
  const [custType, setCustType] = useState<'dealer' | 'customer'>('dealer');
  const [custName, setCustName] = useState('');
  const [custCompany, setCustCompany] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custCountry, setCustCountry] = useState('United Kingdom');
  const [custPortId, setCustPortId] = useState('southampton-uk');
  const [custAddress, setCustAddress] = useState('');
  const [custErrors, setCustErrors] = useState<Record<string, string>>({});
  const [savingCustomer, setSavingCustomer] = useState(false);

  const resetCustomerForm = () => {
    setCustType('dealer');
    setCustName('');
    setCustCompany('');
    setCustEmail('');
    setCustPhone('');
    setCustCountry('United Kingdom');
    setCustPortId('southampton-uk');
    setCustAddress('');
    setCustErrors({});
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (custName.trim().length < 2) errs.name = 'Customer name is required.';
    if (!isValidEmail(custEmail)) errs.email = 'Enter a valid email address.';
    if (!isValidIntlPhone(custPhone)) {
      errs.phone = 'Use international format with country code (e.g. +44 7700 900123).';
    }
    setCustErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSavingCustomer(true);
    try {
      await createSalesRepCustomer({
        displayName: custName,
        companyName: custCompany || custName,
        email: custEmail,
        phone: custPhone,
        country: custCountry,
        defaultPortId: custPortId,
        consigneeAddress: custAddress,
        accountType: custType,
        repUid,
        repName,
        repEmail,
        teamLeadUid: staffProfile?.teamLeadUid,
        actorRole: role,
      });
      onNotify(`Customer "${custName.trim()}" added to your account.`);
      resetCustomerForm();
      setCustomerDrawerOpen(false);
      setActiveTab('customers');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add customer.');
    } finally {
      setSavingCustomer(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 2. Record Sale / Export Order Form State
  // ---------------------------------------------------------------------------
  const [saleCustomerId, setSaleCustomerId] = useState('');
  const [saleCustomerName, setSaleCustomerName] = useState('');
  const [saleCustomerCompany, setSaleCustomerCompany] = useState('');
  const [saleVehicleId, setSaleVehicleId] = useState('');
  const [saleVehicleTitle, setSaleVehicleTitle] = useState('');
  const [saleStockCode, setSaleStockCode] = useState('');
  const [saleListingType, setSaleListingType] = useState<ListingType>('auzio_stock');
  const [salePortId, setSalePortId] = useState('southampton-uk');
  const [saleShippingMethod, setSaleShippingMethod] = useState<ShippingMethod>('roro');
  const [saleFobUsd, setSaleFobUsd] = useState('');
  const [saleFreightUsd, setSaleFreightUsd] = useState('1450');
  const [saleInspectionUsd, setSaleInspectionUsd] = useState('285');
  const [saleInsuranceUsd, setSaleInsuranceUsd] = useState('180');
  const [saleMilestone, setSaleMilestone] = useState<TradeOrderMilestone>('vehicle_purchased');
  const [saleErrors, setSaleErrors] = useState<Record<string, string>>({});
  const [savingSale, setSavingSale] = useState(false);

  const openSaleDrawerForCustomer = (cust?: UserProfile) => {
    setSaleErrors({});
    if (cust) {
      setSaleCustomerId(cust.uid);
      setSaleCustomerName(cust.displayName);
      setSaleCustomerCompany(cust.companyName || cust.displayName);
      setSalePortId(cust.defaultPortId || 'southampton-uk');
    } else {
      setSaleCustomerId('');
      setSaleCustomerName('');
      setSaleCustomerCompany('');
      setSalePortId('southampton-uk');
    }
    setSaleVehicleId('');
    setSaleVehicleTitle('');
    setSaleStockCode('');
    setSaleListingType('auzio_stock');
    setSaleShippingMethod('roro');
    setSaleFobUsd('');
    setSaleFreightUsd('1450');
    setSaleInspectionUsd('285');
    setSaleInsuranceUsd('180');
    setSaleMilestone('vehicle_purchased');
    setSaleDrawerOpen(true);
  };

  const handleSelectCustomerForSale = (uid: string) => {
    setSaleCustomerId(uid);
    const found = myCustomers.find((c) => c.uid === uid);
    if (found) {
      setSaleCustomerName(found.displayName);
      setSaleCustomerCompany(found.companyName || found.displayName);
      if (found.defaultPortId) setSalePortId(found.defaultPortId);
    }
  };

  const handleSelectVehicleForSale = (vid: string) => {
    setSaleVehicleId(vid);
    const found = availableVehicles.find((v) => v.id === vid);
    if (found) {
      setSaleVehicleTitle(`${found.year} ${found.make} ${found.model} ${found.trim || ''}`.trim());
      setSaleStockCode(found.stockCode);
      setSaleListingType(found.listingType || 'auzio_stock');
      setSaleFobUsd(String(found.fobPriceUsd || ''));
    }
  };

  const saleTotalCifUsd = useMemo(() => {
    const fob = Number(saleFobUsd) || 0;
    const freight = Number(saleFreightUsd) || 0;
    const insp = Number(saleInspectionUsd) || 0;
    const ins = Number(saleInsuranceUsd) || 0;
    return Math.max(0, Math.round(fob + freight + insp + ins));
  }, [saleFobUsd, saleFreightUsd, saleInspectionUsd, saleInsuranceUsd]);

  const saleUkEstimate = useMemo(
    () =>
      calculateUkLandedEstimate({
        carPriceUsd: Number(saleFobUsd) || 0,
        shippingUsd: Number(saleFreightUsd) || 0,
      }),
    [saleFobUsd, saleFreightUsd]
  );

  const handleSaveSale = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (saleCustomerName.trim().length < 2) errs.customerName = 'Select or enter a customer name.';
    if (saleVehicleTitle.trim().length < 3) errs.vehicleTitle = 'Enter vehicle year, make, and model.';
    if (!(Number(saleFobUsd) > 0)) errs.fobUsd = 'Enter a valid vehicle price greater than 0.';
    setSaleErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const port = getPortById(salePortId);
    setSavingSale(true);
    try {
      const created = await createConnectedExportOrder({
        existingOrders: orders,
        existingFinance: financeRecords,
        invoicePrefix: settings.invoicePrefix || 'AUZ-INV',
        customerId: saleCustomerId || `direct-${Date.now()}`,
        customerName: saleCustomerName.trim(),
        customerCompany: saleCustomerCompany.trim() || saleCustomerName.trim(),
        vehicleId: saleVehicleId || undefined,
        vehicleStockCode: saleStockCode.trim() || `REP-${Date.now().toString().slice(-5)}`,
        vehicleTitle: saleVehicleTitle.trim(),
        listingType: saleListingType,
        destinationCountry: port.country || 'United Kingdom',
        destinationPortId: port.id,
        destinationPortName: port.name,
        shippingMethod: saleShippingMethod,
        fobUsd: Number(saleFobUsd) || 0,
        freightUsd: Number(saleFreightUsd) || 0,
        inspectionUsd: Number(saleInspectionUsd) || 0,
        insuranceUsd: Number(saleInsuranceUsd) || 0,
        currency,
        lockedExchangeRate: fxRates[currency] || 1,
        authorizedMaxBidUsd: Number(saleFobUsd) || 0,
        assignedRepUid: repUid,
        assignedRepName: repName,
        teamLeadUid: staffProfile?.teamLeadUid,
        actorRole: role,
        actorName: repName,
        initialMilestone: saleMilestone,
      });
      onNotify(
        `Sale recorded as ${created.orderNumber} (Tracking ${created.trackingCode}) and synced with Orders & Proforma.`
      );
      setSaleDrawerOpen(false);
      setActiveTab('sales');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to record sale.');
    } finally {
      setSavingSale(false);
    }
  };

  // ---------------------------------------------------------------------------
  // 3. Add / Edit Previous Work Form State
  // ---------------------------------------------------------------------------
  const [pwType, setPwType] = useState<SalesPreviousWork['workType']>('vehicle_sale');
  const [pwTitle, setPwTitle] = useState('');
  const [pwCustomerName, setPwCustomerName] = useState('');
  const [pwCustomerCompany, setPwCustomerCompany] = useState('');
  const [pwVehicleSummary, setPwVehicleSummary] = useState('');
  const [pwChassis, setPwChassis] = useState('');
  const [pwDestinationPort, setPwDestinationPort] = useState('Southampton Port, UK');
  const [pwDealValueUsd, setPwDealValueUsd] = useState('');
  const [pwCompletedDate, setPwCompletedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [pwNotes, setPwNotes] = useState('');
  const [pwProofUrl, setPwProofUrl] = useState('');
  const [pwProofName, setPwProofName] = useState('');
  const [uploadingProof, setUploadingProof] = useState(false);
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [savingPrevWork, setSavingPrevWork] = useState(false);

  const openPrevWorkDrawer = (record?: SalesPreviousWork) => {
    setPwErrors({});
    if (record) {
      setEditingPrevWork(record);
      setPwType(record.workType);
      setPwTitle(record.title);
      setPwCustomerName(record.customerName);
      setPwCustomerCompany(record.customerCompany || '');
      setPwVehicleSummary(record.vehicleSummary || '');
      setPwChassis(record.chassisCode || '');
      setPwDestinationPort(record.destinationPort || 'Southampton Port, UK');
      setPwDealValueUsd(String(record.dealValueUsd || ''));
      setPwCompletedDate(record.completedDate || new Date().toISOString().slice(0, 10));
      setPwNotes(record.notes || '');
      setPwProofUrl(record.proofUrl || '');
      setPwProofName(record.proofFileName || '');
    } else {
      setEditingPrevWork(null);
      setPwType('vehicle_sale');
      setPwTitle('');
      setPwCustomerName('');
      setPwCustomerCompany('');
      setPwVehicleSummary('');
      setPwChassis('');
      setPwDestinationPort('Southampton Port, UK');
      setPwDealValueUsd('');
      setPwCompletedDate(new Date().toISOString().slice(0, 10));
      setPwNotes('');
      setPwProofUrl('');
      setPwProofName('');
    }
    setPrevWorkDrawerOpen(true);
  };

  const handleUploadProof = async (file: File | null) => {
    if (!file) return;
    setUploadingProof(true);
    try {
      const uploaded = await uploadFileAsset(`sales-previous-work/${repUid || 'rep'}`, file);
      setPwProofUrl(uploaded.url);
      setPwProofName(uploaded.fileName);
      onNotify('Attachment uploaded.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploadingProof(false);
    }
  };

  const handleSavePrevWork = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (pwTitle.trim().length < 2) errs.title = 'Enter a short title for this completed work.';
    if (pwCustomerName.trim().length < 2) errs.customerName = 'Enter the customer or dealer name.';
    if (!pwCompletedDate.trim()) errs.completedDate = 'Select the completion date.';
    if (pwDealValueUsd !== '' && Number(pwDealValueUsd) < 0) {
      errs.dealValueUsd = 'Value cannot be negative.';
    }
    setPwErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSavingPrevWork(true);
    try {
      await saveSalesPreviousWork({
        existingId: editingPrevWork?.id,
        input: {
          repUid,
          repName,
          repEmail,
          teamLeadUid: staffProfile?.teamLeadUid,
          workType: pwType,
          title: pwTitle,
          customerName: pwCustomerName,
          customerCompany: pwCustomerCompany,
          vehicleSummary: pwVehicleSummary,
          chassisCode: pwChassis,
          destinationPort: pwDestinationPort,
          dealValueUsd: Number(pwDealValueUsd) || 0,
          currency,
          completedDate: pwCompletedDate,
          proofUrl: pwProofUrl || undefined,
          proofFileName: pwProofName || undefined,
          notes: pwNotes,
        },
        actorRole: role,
        actorName: repName,
      });
      onNotify(
        editingPrevWork
          ? `Updated previous work entry "${pwTitle.trim()}".`
          : `Added "${pwTitle.trim()}" to your previous work portfolio.`
      );
      setPrevWorkDrawerOpen(false);
      setActiveTab('previous_work');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save previous work.');
    } finally {
      setSavingPrevWork(false);
    }
  };

  const handleConfirmArchivePrevWork = async () => {
    if (!archiveTarget) return;
    setArchiving(true);
    try {
      await archiveSalesPreviousWork({
        record: archiveTarget,
        actorRole: role,
        actorName: repName,
      });
      onNotify(`Archived "${archiveTarget.title}".`);
      setArchiveTarget(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not archive record.');
    } finally {
      setArchiving(false);
    }
  };

  // Target Progress Calculation
  const targetRevenuePct = myTarget?.targetRevenueUsd
    ? Math.min(100, Math.round((totalSalesVolumeUsd / myTarget.targetRevenueUsd) * 100))
    : 0;
  const targetUnitsPct = myTarget?.targetUnits
    ? Math.min(100, Math.round((myOrders.length / myTarget.targetUnits) * 100))
    : 0;

  return (
    <div className="space-y-6">
      {/* =================================================================== */}
      {/* SALES REPRESENTATIVE HEADER & DIRECT ADD ACTIONS                    */}
      {/* =================================================================== */}
      <div className="rounded-xl bg-[#0B1B33] text-white p-6 border border-[#0B1B33]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wider text-[#F87171]">
              Sales Representative Dashboard
            </p>
            <h1 className="text-[24px] font-bold tracking-tight mt-1">
              Welcome, {repName}
            </h1>
            <p className="text-[14px] text-slate-300 mt-1">
              Manage your own customers, active sales, quotations, and completed work history in one workspace.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                resetCustomerForm();
                setCustomerDrawerOpen(true);
              }}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[14px] font-semibold transition-colors cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              Add Customer
            </button>
            <button
              type="button"
              onClick={() => openSaleDrawerForCustomer()}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-white hover:bg-slate-100 text-[#0B1B33] text-[14px] font-semibold transition-colors cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" />
              Add Sale
            </button>
            <button
              type="button"
              onClick={() => openPrevWorkDrawer()}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white text-[14px] font-semibold transition-colors cursor-pointer"
            >
              <History className="w-4 h-4" />
              Add Previous Work
            </button>
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* PERSONAL SALES KPI CARDS (STRICTLY REP-ONLY DATA)                   */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setActiveTab('customers')}
          className="auzio-card p-5 text-left hover:border-[#0B1B33] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[#6B7280] uppercase tracking-wider">
              My Customers
            </span>
            <Users className="w-4 h-4 text-[#0B1B33]" />
          </div>
          <div className="text-[24px] font-bold text-[#111827] mt-2 tabular-nums">
            {myCustomers.length}
          </div>
          <p className="text-[12px] text-[#6B7280] mt-1">
            {myCustomers.filter((c) => c.role === 'dealer').length} dealers ·{' '}
            {myCustomers.filter((c) => c.role === 'customer').length} retail buyers
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('sales')}
          className="auzio-card p-5 text-left hover:border-[#0B1B33] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[#6B7280] uppercase tracking-wider">
              My Sales &amp; Orders
            </span>
            <TrendingUp className="w-4 h-4 text-[#C8102E]" />
          </div>
          <div className="text-[24px] font-bold text-[#111827] mt-2 tabular-nums">
            {myOrders.length}
          </div>
          <p className="text-[12px] text-[#6B7280] mt-1 tabular-nums">
            Total value: <strong className="text-[#111827]">{fmt(totalSalesVolumeUsd)}</strong>
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection('sales')}
          className="auzio-card p-5 text-left hover:border-[#0B1B33] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[#6B7280] uppercase tracking-wider">
              My Quotes &amp; Leads
            </span>
            <ClipboardList className="w-4 h-4 text-[#2563EB]" />
          </div>
          <div className="text-[24px] font-bold text-[#111827] mt-2 tabular-nums">
            {myQuotations.length}
          </div>
          <p className="text-[12px] text-[#6B7280] mt-1 tabular-nums">
            {activeQuotesCount} open quotes · {openLeadsCount} leads · {mySourcing.length} sourcing
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('previous_work')}
          className="auzio-card p-5 text-left hover:border-[#0B1B33] transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[#6B7280] uppercase tracking-wider">
              My Previous Work
            </span>
            <Briefcase className="w-4 h-4 text-[#16A34A]" />
          </div>
          <div className="text-[24px] font-bold text-[#111827] mt-2 tabular-nums">
            {myPreviousWork.length}
          </div>
          <p className="text-[12px] text-[#6B7280] mt-1 tabular-nums">
            Portfolio total: <strong className="text-[#111827]">{fmt(totalPrevWorkVolumeUsd)}</strong>
          </p>
        </button>
      </div>

      {/* =================================================================== */}
      {/* PERSONAL MONTHLY TARGET PROGRESS (ONLY IF ASSIGNED)                 */}
      {/* =================================================================== */}
      {myTarget && (
        <div className="auzio-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-[#C8102E]" />
              <h2 className="text-[16px] font-semibold text-[#111827]">
                My Sales Target ({myTarget.period})
              </h2>
            </div>
            <StatusBadge
              tone={targetRevenuePct >= 100 ? 'green' : targetRevenuePct >= 50 ? 'blue' : 'amber'}
              label={`${targetRevenuePct}% achieved`}
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <div className="flex justify-between text-[12px] mb-1.5 tabular-nums">
                <span className="text-[#6B7280]">Revenue Progress</span>
                <span className="font-semibold text-[#111827]">
                  {fmt(totalSalesVolumeUsd)} / {fmt(myTarget.targetRevenueUsd)}
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[#E5E7EB] overflow-hidden">
                <div
                  className="h-full bg-[#C8102E] rounded-full transition-all"
                  style={{ width: `${targetRevenuePct}%` }}
                />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-[12px] mb-1.5 tabular-nums">
                <span className="text-[#6B7280]">Units Sold</span>
                <span className="font-semibold text-[#111827]">
                  {myOrders.length} / {myTarget.targetUnits} vehicles
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[#E5E7EB] overflow-hidden">
                <div
                  className="h-full bg-[#0B1B33] rounded-full transition-all"
                  style={{ width: `${targetUnitsPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* WORKSPACE NAVIGATION TABS + SEARCH                                  */}
      {/* =================================================================== */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'overview', label: 'Overview', count: null },
              { id: 'customers', label: 'My Customers', count: myCustomers.length },
              { id: 'sales', label: 'My Sales', count: myOrders.length },
              { id: 'previous_work', label: 'My Previous Work', count: myPreviousWork.length },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setActiveTab(t.id);
                setSearchTerm('');
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-[14px] font-medium transition-colors cursor-pointer ${
                activeTab === t.id
                  ? 'bg-[#0B1B33] text-white'
                  : 'bg-white border border-[#E5E7EB] text-[#111827] hover:bg-[#F7F8FA]'
              }`}
            >
              <span>{t.label}</span>
              {t.count !== null && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[12px] tabular-nums ${
                    activeTab === t.id
                      ? 'bg-white/20 text-white'
                      : 'bg-[#F7F8FA] text-[#6B7280]'
                  }`}
                >
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {activeTab !== 'overview' && (
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={`Search ${activeTab.replace('_', ' ')}...`}
              className="auzio-input pl-9"
            />
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: OVERVIEW                                                     */}
      {/* =================================================================== */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Recent My Sales */}
          <div className="auzio-card overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E5E7EB]">
              <div>
                <h2 className="text-[16px] font-semibold text-[#111827]">My Recent Sales</h2>
                <p className="text-[12px] text-[#6B7280]">Export orders assigned to you</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openSaleDrawerForCustomer()}
                  className="auzio-btn-primary h-8 px-3 text-[12px]"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Sale
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('sales')}
                  className="text-[12px] font-medium text-[#0B1B33] hover:underline cursor-pointer"
                >
                  View All
                </button>
              </div>
            </div>
            {myOrders.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-[14px] text-[#6B7280]">No sales recorded under your account yet.</p>
                <button
                  type="button"
                  onClick={() => openSaleDrawerForCustomer()}
                  className="auzio-btn-secondary h-9 text-[12px]"
                >
                  Record Your First Sale
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E5E7EB]">
                {myOrders.slice(0, 5).map((order) => (
                  <div key={order.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[12px] font-semibold text-[#C8102E] tabular-nums">
                          {order.orderNumber}
                        </span>
                        <span className="text-[14px] font-medium text-[#111827] truncate">
                          {order.vehicleTitle}
                        </span>
                      </div>
                      <div className="text-[12px] text-[#6B7280] mt-0.5 truncate">
                        {order.customerCompany || order.customerName} · {order.destinationPortName}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[14px] font-semibold text-[#111827] tabular-nums">
                        {fmt(order.totalCifUsd)}
                      </div>
                      <StatusBadge
                        tone={order.milestone === 'completed' ? 'green' : 'blue'}
                        label={MILESTONE_LABELS[order.milestone] || order.milestone}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent My Customers */}
          <div className="auzio-card overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E5E7EB]">
              <div>
                <h2 className="text-[16px] font-semibold text-[#111827]">My Customers</h2>
                <p className="text-[12px] text-[#6B7280]">Buyers &amp; UK dealers you manage</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    resetCustomerForm();
                    setCustomerDrawerOpen(true);
                  }}
                  className="auzio-btn-primary h-8 px-3 text-[12px]"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Customer
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('customers')}
                  className="text-[12px] font-medium text-[#0B1B33] hover:underline cursor-pointer"
                >
                  View All
                </button>
              </div>
            </div>
            {myCustomers.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-[14px] text-[#6B7280]">No customers assigned to you yet.</p>
                <button
                  type="button"
                  onClick={() => {
                    resetCustomerForm();
                    setCustomerDrawerOpen(true);
                  }}
                  className="auzio-btn-secondary h-9 text-[12px]"
                >
                  Add Your First Customer
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E5E7EB]">
                {myCustomers.slice(0, 5).map((c) => (
                  <div key={c.uid} className="px-5 py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-medium text-[#111827] truncate">
                          {c.displayName}
                        </span>
                        <StatusBadge
                          tone={c.role === 'dealer' ? 'blue' : 'neutral'}
                          label={c.role === 'dealer' ? 'Dealer' : 'Customer'}
                        />
                      </div>
                      <div className="text-[12px] text-[#6B7280] mt-0.5 truncate">
                        {c.companyName || c.country} · {c.phone || c.email}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openSaleDrawerForCustomer(c)}
                      className="auzio-btn-secondary h-8 px-2.5 text-[12px] shrink-0"
                    >
                      + Sale
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* My Previous Work Portfolio */}
          <div className="auzio-card overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E5E7EB]">
              <div>
                <h2 className="text-[16px] font-semibold text-[#111827]">My Previous Work</h2>
                <p className="text-[12px] text-[#6B7280]">Past sales &amp; completed deal track record</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openPrevWorkDrawer()}
                  className="auzio-btn-primary h-8 px-3 text-[12px]"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Previous Work
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('previous_work')}
                  className="text-[12px] font-medium text-[#0B1B33] hover:underline cursor-pointer"
                >
                  View All
                </button>
              </div>
            </div>
            {myPreviousWork.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-[14px] text-[#6B7280]">
                  Log your previous vehicle sales, past dealer accounts, or completed exports here.
                </p>
                <button
                  type="button"
                  onClick={() => openPrevWorkDrawer()}
                  className="auzio-btn-secondary h-9 text-[12px]"
                >
                  Log Previous Work
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E5E7EB]">
                {myPreviousWork.slice(0, 5).map((item) => (
                  <div key={item.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium text-[#111827] truncate">
                        {item.title}
                      </div>
                      <div className="text-[12px] text-[#6B7280] mt-0.5 truncate">
                        {item.customerCompany || item.customerName} · {item.destinationPort} ·{' '}
                        {formatDate(item.completedDate)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[14px] font-semibold text-[#111827] tabular-nums">
                        {fmt(item.dealValueUsd)}
                      </div>
                      <StatusBadge tone="green" label={WORK_TYPE_LABELS[item.workType]} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Quick Shortcuts for Sales Rep Daily Workflow */}
          <div className="auzio-card p-5 space-y-4">
            <div>
              <h2 className="text-[16px] font-semibold text-[#111827]">My Daily Shortcuts</h2>
              <p className="text-[12px] text-[#6B7280]">
                Jump directly to your quotations, leads, or available stock
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onNavigateSection('sales')}
                className="p-4 rounded-lg border border-[#E5E7EB] hover:border-[#0B1B33] text-left transition-colors cursor-pointer"
              >
                <FileText className="w-4 h-4 text-[#C8102E] mb-2" />
                <div className="text-[14px] font-semibold text-[#111827]">Create Quotation</div>
                <div className="text-[12px] text-[#6B7280] mt-0.5">
                  {myQuotations.length} quote(s) created by you
                </div>
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection('crm')}
                className="p-4 rounded-lg border border-[#E5E7EB] hover:border-[#0B1B33] text-left transition-colors cursor-pointer"
              >
                <Users className="w-4 h-4 text-[#0B1B33] mb-2" />
                <div className="text-[14px] font-semibold text-[#111827]">My CRM &amp; Leads</div>
                <div className="text-[12px] text-[#6B7280] mt-0.5">
                  {myInquiries.length} inquiry(s) assigned to you
                </div>
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection('inventory')}
                className="p-4 rounded-lg border border-[#E5E7EB] hover:border-[#0B1B33] text-left transition-colors cursor-pointer"
              >
                <Car className="w-4 h-4 text-[#2563EB] mb-2" />
                <div className="text-[14px] font-semibold text-[#111827]">Browse Stock</div>
                <div className="text-[12px] text-[#6B7280] mt-0.5">
                  {availableVehicles.length} vehicle(s) available to quote
                </div>
              </button>
              <button
                type="button"
                onClick={() => onNavigateSection('orders')}
                className="p-4 rounded-lg border border-[#E5E7EB] hover:border-[#0B1B33] text-left transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4 text-[#16A34A] mb-2" />
                <div className="text-[14px] font-semibold text-[#111827]">Track My Orders</div>
                <div className="text-[12px] text-[#6B7280] mt-0.5">
                  Follow 14-stage export progress
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: MY CUSTOMERS                                                 */}
      {/* =================================================================== */}
      {activeTab === 'customers' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[18px] font-semibold text-[#111827]">My Customers &amp; Dealers</h2>
              <p className="text-[12px] text-[#6B7280]">
                Customers added here are linked to your account and available immediately for quotes and sales.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                resetCustomerForm();
                setCustomerDrawerOpen(true);
              }}
              className="auzio-btn-primary"
            >
              <UserPlus className="w-4 h-4" /> Add Customer
            </button>
          </div>

          {filteredCustomers.length === 0 ? (
            <EmptyState
              icon={<Users className="w-6 h-6" />}
              title="No customers yet"
              description="Add your UK dealers and private buyers so you can quote vehicles and record sales against their profiles."
              actionLabel="Add Customer"
              onAction={() => {
                resetCustomerForm();
                setCustomerDrawerOpen(true);
              }}
            />
          ) : (
            <div className="auzio-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[14px]">
                  <thead className="bg-[#F7F8FA] border-b border-[#E5E7EB] text-[12px] text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Customer / Company</th>
                      <th className="px-4 py-3 font-semibold">Type</th>
                      <th className="px-4 py-3 font-semibold">Contact</th>
                      <th className="px-4 py-3 font-semibold">Destination</th>
                      <th className="px-4 py-3 font-semibold text-right">My Orders</th>
                      <th className="px-4 py-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {filteredCustomers.map((c) => {
                      const orderCount = myOrders.filter((o) => o.customerId === c.uid).length;
                      return (
                        <tr key={c.uid} className="hover:bg-[#F7F8FA]">
                          <td className="px-4 py-3.5">
                            <div className="font-semibold text-[#111827]">{c.displayName}</div>
                            <div className="text-[12px] text-[#6B7280]">{c.companyName || '—'}</div>
                          </td>
                          <td className="px-4 py-3.5">
                            <StatusBadge
                              tone={c.role === 'dealer' ? 'blue' : 'neutral'}
                              label={c.role === 'dealer' ? 'Trade Dealer' : 'Customer'}
                            />
                          </td>
                          <td className="px-4 py-3.5 text-[12px] text-[#6B7280]">
                            <div className="text-[#111827]">{c.email}</div>
                            <div className="tabular-nums">{c.phone || '—'}</div>
                          </td>
                          <td className="px-4 py-3.5 text-[12px] text-[#6B7280]">
                            <div className="text-[#111827]">{c.country || 'United Kingdom'}</div>
                            <div>{getPortById(c.defaultPortId || 'southampton-uk').name}</div>
                          </td>
                          <td className="px-4 py-3.5 text-right font-semibold text-[#111827] tabular-nums">
                            {orderCount}
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <button
                              type="button"
                              onClick={() => openSaleDrawerForCustomer(c)}
                              className="auzio-btn-secondary h-8 px-3 text-[12px]"
                            >
                              <Plus className="w-3.5 h-3.5" /> Record Sale
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: MY SALES                                                     */}
      {/* =================================================================== */}
      {activeTab === 'sales' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[18px] font-semibold text-[#111827]">My Sales &amp; Export Orders</h2>
              <p className="text-[12px] text-[#6B7280]">
                Every sale added here automatically creates an export order, tracking code, and proforma invoice.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openSaleDrawerForCustomer()}
              className="auzio-btn-primary"
            >
              <ShoppingBag className="w-4 h-4" /> Add Sale
            </button>
          </div>

          {filteredOrders.length === 0 ? (
            <EmptyState
              icon={<ShoppingBag className="w-6 h-6" />}
              title="No sales recorded yet"
              description="Record a confirmed vehicle sale to generate a tracking code, link it to your customer, and update your monthly target."
              actionLabel="Add Sale"
              onAction={() => openSaleDrawerForCustomer()}
            />
          ) : (
            <div className="auzio-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[14px]">
                  <thead className="bg-[#F7F8FA] border-b border-[#E5E7EB] text-[12px] text-[#6B7280]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Order &amp; Tracking</th>
                      <th className="px-4 py-3 font-semibold">Customer</th>
                      <th className="px-4 py-3 font-semibold">Vehicle</th>
                      <th className="px-4 py-3 font-semibold">Destination</th>
                      <th className="px-4 py-3 font-semibold text-right">CIF Value</th>
                      <th className="px-4 py-3 font-semibold">Stage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {filteredOrders.map((o) => (
                      <tr key={o.id} className="hover:bg-[#F7F8FA]">
                        <td className="px-4 py-3.5 tabular-nums">
                          <div className="font-semibold text-[#C8102E]">{o.orderNumber}</div>
                          <div className="text-[12px] text-[#6B7280]">{o.trackingCode}</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-medium text-[#111827]">{o.customerName}</div>
                          <div className="text-[12px] text-[#6B7280]">{o.customerCompany}</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-medium text-[#111827]">{o.vehicleTitle}</div>
                          <div className="text-[12px] text-[#6B7280] tabular-nums">{o.vehicleStockCode}</div>
                        </td>
                        <td className="px-4 py-3.5 text-[12px] text-[#6B7280]">
                          <div className="text-[#111827]">{o.destinationPortName}</div>
                          <div className="uppercase">{o.shippingMethod.replace('_', ' ')}</div>
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold text-[#111827] tabular-nums">
                          {fmt(o.totalCifUsd)}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge
                            tone={
                              o.milestone === 'completed'
                                ? 'green'
                                : o.milestone === 'payment_pending'
                                  ? 'amber'
                                  : 'blue'
                            }
                            label={MILESTONE_LABELS[o.milestone] || o.milestone}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: MY PREVIOUS WORK                                             */}
      {/* =================================================================== */}
      {activeTab === 'previous_work' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[18px] font-semibold text-[#111827]">My Previous Work &amp; Track Record</h2>
              <p className="text-[12px] text-[#6B7280]">
                Log prior vehicle exports, historical customer sales, and past deals you have closed.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openPrevWorkDrawer()}
              className="auzio-btn-primary"
            >
              <History className="w-4 h-4" /> Add Previous Work
            </button>
          </div>

          {filteredPrevWork.length === 0 ? (
            <EmptyState
              icon={<History className="w-6 h-6" />}
              title="No previous work logged yet"
              description="Add your past sales, closed dealer accounts, or completed shipments to build your verified sales track record."
              actionLabel="Add Previous Work"
              onAction={() => openPrevWorkDrawer()}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredPrevWork.map((item) => (
                <div key={item.id} className="auzio-card p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <StatusBadge tone="green" label={WORK_TYPE_LABELS[item.workType]} />
                        <span className="text-[12px] text-[#6B7280] tabular-nums">
                          Completed {formatDate(item.completedDate)}
                        </span>
                      </div>
                      <h3 className="text-[16px] font-semibold text-[#111827] mt-1.5">
                        {item.title}
                      </h3>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[16px] font-bold text-[#111827] tabular-nums">
                        {fmt(item.dealValueUsd)}
                      </div>
                      <div className="text-[12px] text-[#6B7280]">{item.currency}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[12px] bg-[#F7F8FA] rounded-lg p-3 border border-[#E5E7EB]">
                    <div>
                      <span className="text-[#6B7280] block">Customer / Dealer</span>
                      <span className="font-medium text-[#111827]">
                        {item.customerName}
                        {item.customerCompany ? ` (${item.customerCompany})` : ''}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#6B7280] block">Destination Port</span>
                      <span className="font-medium text-[#111827]">{item.destinationPort || '—'}</span>
                    </div>
                    {item.vehicleSummary && (
                      <div className="col-span-2">
                        <span className="text-[#6B7280] block">Vehicle / Chassis</span>
                        <span className="font-medium text-[#111827] tabular-nums">
                          {item.vehicleSummary}
                          {item.chassisCode ? ` · ${item.chassisCode}` : ''}
                        </span>
                      </div>
                    )}
                  </div>

                  {item.notes && (
                    <p className="text-[14px] text-[#6B7280] leading-relaxed">{item.notes}</p>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-[#E5E7EB]">
                    <div>
                      {item.proofUrl ? (
                        <a
                          href={item.proofUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#2563EB] hover:underline"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          {item.proofFileName || 'View Proof'}
                        </a>
                      ) : (
                        <span className="text-[12px] text-[#6B7280]">No attachment</span>
                      )}
                    </div>
                    {isSuperAdmin && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openPrevWorkDrawer(item)}
                          className="auzio-btn-secondary h-8 px-2.5 text-[12px]"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteWorkTarget(item)}
                          className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[12px] font-medium text-[#DC2626] hover:bg-[#FEE2E2] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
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

      {/* =================================================================== */}
      {/* DRAWER 1: ADD MY CUSTOMER                                           */}
      {/* =================================================================== */}
      <SlideDrawer
        open={customerDrawerOpen}
        onClose={() => setCustomerDrawerOpen(false)}
        title="Add My Customer"
        subtitle="Creates a customer or UK trade dealer profile assigned directly to you."
      >
        <form onSubmit={(e) => void handleSaveCustomer(e)} className="space-y-4">
          <div>
            <label className="block text-[12px] font-semibold text-[#111827] mb-1">
              Account Type
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['dealer', 'customer'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setCustType(t)}
                  className={`h-10 rounded-lg border text-[14px] font-medium cursor-pointer ${
                    custType === t
                      ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                      : 'bg-white text-[#111827] border-[#E5E7EB]'
                  }`}
                >
                  {t === 'dealer' ? 'Trade Dealer' : 'Private Customer'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#111827] mb-1">
              Full Name *
            </label>
            <input
              type="text"
              value={custName}
              onChange={(e) => setCustName(e.target.value)}
              placeholder="e.g. James Bennett"
              className="auzio-input"
            />
            <FieldError error={custErrors.name} />
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#111827] mb-1">
              Company / Dealership Name
            </label>
            <input
              type="text"
              value={custCompany}
              onChange={(e) => setCustCompany(e.target.value)}
              placeholder="e.g. Bennett Motors Ltd"
              className="auzio-input"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Email Address *
              </label>
              <input
                type="email"
                value={custEmail}
                onChange={(e) => setCustEmail(e.target.value)}
                placeholder="buyer@dealership.co.uk"
                className="auzio-input"
              />
              <FieldError error={custErrors.email} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Phone / WhatsApp *
              </label>
              <input
                type="tel"
                value={custPhone}
                onChange={(e) => setCustPhone(e.target.value)}
                placeholder="+44 7700 900123"
                className="auzio-input"
              />
              <FieldError error={custErrors.phone} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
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
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Preferred Destination Port
              </label>
              <select
                value={custPortId}
                onChange={(e) => setCustPortId(e.target.value)}
                className="auzio-input"
              >
                {GLOBAL_PORTS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.country})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#111827] mb-1">
              Consignee / Delivery Address (Optional)
            </label>
            <textarea
              rows={2}
              value={custAddress}
              onChange={(e) => setCustAddress(e.target.value)}
              placeholder="Registered dealership address for Bill of Lading"
              className="auzio-input h-auto py-2"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E5E7EB]">
            <button
              type="button"
              onClick={() => setCustomerDrawerOpen(false)}
              className="auzio-btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={savingCustomer} className="auzio-btn-primary">
              {savingCustomer ? 'Saving...' : 'Save Customer'}
            </button>
          </div>
        </form>
      </SlideDrawer>

      {/* =================================================================== */}
      {/* DRAWER 2: RECORD MY SALE / EXPORT ORDER                             */}
      {/* =================================================================== */}
      <SlideDrawer
        open={saleDrawerOpen}
        onClose={() => setSaleDrawerOpen(false)}
        title="Record My Sale"
        subtitle="Creates a connected export order assigned to you with automatic tracking & proforma."
      >
        <form onSubmit={(e) => void handleSaveSale(e)} className="space-y-4">
          {myCustomers.length > 0 && (
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Select Existing Customer
              </label>
              <select
                value={saleCustomerId}
                onChange={(e) => handleSelectCustomerForSale(e.target.value)}
                className="auzio-input"
              >
                <option value="">-- Enter customer manually below --</option>
                {myCustomers.map((c) => (
                  <option key={c.uid} value={c.uid}>
                    {c.displayName} {c.companyName ? `(${c.companyName})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Customer Name *
              </label>
              <input
                type="text"
                value={saleCustomerName}
                onChange={(e) => setSaleCustomerName(e.target.value)}
                placeholder="Buyer full name"
                className="auzio-input"
              />
              <FieldError error={saleErrors.customerName} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Company / Dealership
              </label>
              <input
                type="text"
                value={saleCustomerCompany}
                onChange={(e) => setSaleCustomerCompany(e.target.value)}
                placeholder="Dealership name"
                className="auzio-input"
              />
            </div>
          </div>

          {availableVehicles.length > 0 && (
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Pick from Available Yard Stock (Optional)
              </label>
              <select
                value={saleVehicleId}
                onChange={(e) => handleSelectVehicleForSale(e.target.value)}
                className="auzio-input"
              >
                <option value="">-- Or enter auction / custom vehicle below --</option>
                {availableVehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.stockCode} · {v.year} {v.make} {v.model} ({fmt(v.fobPriceUsd)})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Vehicle Title *
              </label>
              <input
                type="text"
                value={saleVehicleTitle}
                onChange={(e) => setSaleVehicleTitle(e.target.value)}
                placeholder="e.g. 2021 Toyota Alphard 2.5 Hybrid"
                className="auzio-input"
              />
              <FieldError error={saleErrors.vehicleTitle} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Stock / Lot #
              </label>
              <input
                type="text"
                value={saleStockCode}
                onChange={(e) => setSaleStockCode(e.target.value)}
                placeholder="AUZ-1042"
                className="auzio-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Destination Port
              </label>
              <select
                value={salePortId}
                onChange={(e) => setSalePortId(e.target.value)}
                className="auzio-input"
              >
                {GLOBAL_PORTS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.country})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Shipping Method
              </label>
              <select
                value={saleShippingMethod}
                onChange={(e) => setSaleShippingMethod(e.target.value as ShippingMethod)}
                className="auzio-input"
              >
                <option value="roro">Ro-Ro Vessel</option>
                <option value="container_20ft">20ft Container</option>
                <option value="container_40ft">40ft Container</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Vehicle FOB (USD) *
              </label>
              <input
                type="number"
                min="0"
                value={saleFobUsd}
                onChange={(e) => setSaleFobUsd(e.target.value)}
                placeholder="18500"
                className="auzio-input tabular-nums"
              />
              <FieldError error={saleErrors.fobUsd} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Sea Freight (USD)
              </label>
              <input
                type="number"
                min="0"
                value={saleFreightUsd}
                onChange={(e) => setSaleFreightUsd(e.target.value)}
                className="auzio-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Inspection &amp; Docs (USD)
              </label>
              <input
                type="number"
                min="0"
                value={saleInspectionUsd}
                onChange={(e) => setSaleInspectionUsd(e.target.value)}
                className="auzio-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Marine Insurance (USD)
              </label>
              <input
                type="number"
                min="0"
                value={saleInsuranceUsd}
                onChange={(e) => setSaleInsuranceUsd(e.target.value)}
                className="auzio-input tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#111827] mb-1">
              Current Order Stage
            </label>
            <select
              value={saleMilestone}
              onChange={(e) => setSaleMilestone(e.target.value as TradeOrderMilestone)}
              className="auzio-input"
            >
              <option value="customer_approved">Customer Approved</option>
              <option value="vehicle_purchased">Vehicle Purchased</option>
              <option value="payment_pending">Payment Pending</option>
              <option value="payment_received">Payment Received</option>
              <option value="vehicle_in_yard">In Japan Yard</option>
              <option value="shipped">Shipped</option>
              <option value="completed">Completed</option>
            </select>
          </div>

          <div className="rounded-lg bg-[#F7F8FA] border border-[#E5E7EB] p-4 space-y-1.5 text-[12px] tabular-nums">
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Total CIF Price ({currency})</span>
              <span className="text-[16px] font-bold text-[#111827]">{fmt(saleTotalCifUsd)}</span>
            </div>
            <div className="flex justify-between text-[#6B7280]">
              <span>UK Landed Estimate (incl. 10% Duty + 20% VAT)</span>
              <span className="font-semibold text-[#0B1B33]">
                {fmt(saleUkEstimate.totalLandedUsd)}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E5E7EB]">
            <button
              type="button"
              onClick={() => setSaleDrawerOpen(false)}
              className="auzio-btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={savingSale} className="auzio-btn-primary">
              {savingSale ? 'Recording Sale...' : 'Save Sale'}
            </button>
          </div>
        </form>
      </SlideDrawer>

      {/* =================================================================== */}
      {/* DRAWER 3: ADD / EDIT PREVIOUS WORK                                  */}
      {/* =================================================================== */}
      <SlideDrawer
        open={prevWorkDrawerOpen}
        onClose={() => setPrevWorkDrawerOpen(false)}
        title={editingPrevWork ? 'Edit Previous Work' : 'Add Previous Work'}
        subtitle="Record past closed sales, previous dealer accounts, or completed exports."
      >
        <form onSubmit={(e) => void handleSavePrevWork(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Work Type
              </label>
              <select
                value={pwType}
                onChange={(e) => setPwType(e.target.value as SalesPreviousWork['workType'])}
                className="auzio-input"
              >
                {Object.entries(WORK_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Completion Date *
              </label>
              <input
                type="date"
                value={pwCompletedDate}
                onChange={(e) => setPwCompletedDate(e.target.value)}
                className="auzio-input tabular-nums"
              />
              <FieldError error={pwErrors.completedDate} />
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#111827] mb-1">
              Deal / Work Title *
            </label>
            <input
              type="text"
              value={pwTitle}
              onChange={(e) => setPwTitle(e.target.value)}
              placeholder="e.g. 2019 Honda Vezel Hybrid Export to Southampton"
              className="auzio-input"
            />
            <FieldError error={pwErrors.title} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Customer / Buyer Name *
              </label>
              <input
                type="text"
                value={pwCustomerName}
                onChange={(e) => setPwCustomerName(e.target.value)}
                placeholder="Buyer name"
                className="auzio-input"
              />
              <FieldError error={pwErrors.customerName} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Company / Dealership
              </label>
              <input
                type="text"
                value={pwCustomerCompany}
                onChange={(e) => setPwCustomerCompany(e.target.value)}
                placeholder="Dealership name"
                className="auzio-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Vehicle Details
              </label>
              <input
                type="text"
                value={pwVehicleSummary}
                onChange={(e) => setPwVehicleSummary(e.target.value)}
                placeholder="e.g. 2019 Honda Vezel Hybrid Z"
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Chassis / Lot Code (Optional)
              </label>
              <input
                type="text"
                value={pwChassis}
                onChange={(e) => setPwChassis(e.target.value)}
                placeholder="e.g. RU3-1348291"
                className="auzio-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Destination Port / Country
              </label>
              <input
                type="text"
                value={pwDestinationPort}
                onChange={(e) => setPwDestinationPort(e.target.value)}
                placeholder="Southampton Port, UK"
                className="auzio-input"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#111827] mb-1">
                Deal Value (USD)
              </label>
              <input
                type="number"
                min="0"
                value={pwDealValueUsd}
                onChange={(e) => setPwDealValueUsd(e.target.value)}
                placeholder="14500"
                className="auzio-input tabular-nums"
              />
              <FieldError error={pwErrors.dealValueUsd} />
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#111827] mb-1">
              Proof / Invoice / Delivery Photo (Optional)
            </label>
            <div className="flex items-center gap-3">
              <label className="auzio-btn-secondary cursor-pointer">
                <Upload className="w-4 h-4" />
                {uploadingProof ? 'Uploading...' : 'Upload File'}
                <input
                  type="file"
                  accept="image/*,.pdf"
                  className="hidden"
                  onChange={(e) => void handleUploadProof(e.target.files?.[0] || null)}
                />
              </label>
              {pwProofName && (
                <span className="text-[12px] text-[#16A34A] font-medium truncate">
                  {pwProofName}
                </span>
              )}
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#111827] mb-1">
              Summary / Notes
            </label>
            <textarea
              rows={3}
              value={pwNotes}
              onChange={(e) => setPwNotes(e.target.value)}
              placeholder="Key outcome, shipping details, or client feedback..."
              className="auzio-input h-auto py-2"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E5E7EB]">
            <button
              type="button"
              onClick={() => setPrevWorkDrawerOpen(false)}
              className="auzio-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingPrevWork || uploadingProof}
              className="auzio-btn-primary"
            >
              {savingPrevWork
                ? 'Saving...'
                : editingPrevWork
                  ? 'Update Entry'
                  : 'Save Previous Work'}
            </button>
          </div>
        </form>
      </SlideDrawer>

      {/* Archive Confirmation (Rule 5: Archive, never hard-delete) */}
      <ConfirmModal
        open={Boolean(archiveTarget)}
        title="Archive Previous Work Entry"
        description={`Archive "${archiveTarget?.title || ''}"? It will be hidden from your active portfolio while preserving audit history.`}
        confirmLabel="Archive Entry"
        danger
        busy={archiving}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={() => void handleConfirmArchivePrevWork()}
      />

      <ConfirmModal
        open={Boolean(deleteWorkTarget)}
        title="Delete Previous Work Permanently?"
        description={
          deleteWorkTarget
            ? `Permanently delete "${deleteWorkTarget.title}" (${deleteWorkTarget.customerName}) from Cloud Firestore? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Permanently"
        danger
        onCancel={() => setDeleteWorkTarget(null)}
        onConfirm={async () => {
          if (!deleteWorkTarget) return;
          try {
            await permanentlyDeleteSalesPreviousWork({
              record: deleteWorkTarget,
              actorRole: role,
              actorName: staffProfile?.displayName || 'Super Admin',
            });
            onNotify(`Deleted "${deleteWorkTarget.title}".`);
            setDeleteWorkTarget(null);
          } catch (err) {
            onNotify(err instanceof Error ? err.message : 'Failed to delete entry.');
          }
        }}
      />
    </div>
  );
}
