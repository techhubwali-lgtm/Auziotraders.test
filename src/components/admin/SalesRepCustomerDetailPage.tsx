import {
  AlertTriangle,
  Anchor,
  ArrowLeft,
  Building2,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  MapPin,
  MessageCircle,
  Pencil,
  Plus,
  Ship,
  Upload,
  User,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { GLOBAL_PORTS, getPortById } from '../../data/ports';
import {
  REP_CURRENCY_SYMBOLS,
  REP_ORDER_CURRENCIES,
  REP_STATUS_ORDER,
  addSalesRepOrderPayment,
  checkGlobalChassisExists,
  convertRepMoney,
  createSalesRepOrder,
  deriveRepStatusFromOrder,
  formatRepMoney,
  getOrderNativePricing,
  normalizeChassisKey,
  normalizeRepCurrency,
  updateSalesRepCustomerProfile,
  updateSalesRepOrder,
  uploadSalesRepOrderPaper,
} from '../../services/enterpriseService';
import type {
  CompanySettings,
  ExportDocument,
  ExportOrder,
  RepOrderCurrency,
  RepOrderStatus,
  RepPaymentMethod,
  UserProfile,
  UserRole,
} from '../../types/portal';
import { isValidEmail } from '../../utils/formatters';
import { downloadRepOrderInvoicePdf } from '../../utils/repOrderInvoicePdf';
import { CenteredModal, EmptyState, FieldError } from '../ui/DesignSystem';
import { EditFinancialValueModal } from './EditFinancialValueModal';

export type CustomerPageTab = 'cars' | 'payments' | 'logistics' | 'details';

export interface SalesRepCustomerDetailPageProps {
  customer: UserProfile;
  initialTab?: CustomerPageTab;
  openAddCarInitially?: boolean;
  backLabel?: string;
  onBack: () => void;
  onRequestQuote?: (customer: UserProfile) => void;
  role: UserRole;
  repUid: string;
  repName: string;
  teamLeadUid?: string;
  fxRates: Record<string, number>;
  settings: CompanySettings;
  myOrders: ExportOrder[];
  allOrders: ExportOrder[];
  documents: ExportDocument[];
  onNotify: (msg: string) => void;
}

const STATUS_META: Record<
  RepOrderStatus,
  { label: string; pillClass: string; dotClass: string }
> = {
  booked: {
    label: 'Booked',
    pillClass: 'bg-blue-50 text-blue-700 border-blue-200',
    dotClass: 'bg-blue-600',
  },
  purchased: {
    label: 'Purchased',
    pillClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  shipped: {
    label: 'Shipped',
    pillClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    dotClass: 'bg-indigo-600',
  },
  arrived: {
    label: 'Arrived',
    pillClass: 'bg-purple-50 text-purple-700 border-purple-200',
    dotClass: 'bg-purple-600',
  },
  delivered: {
    label: 'Delivered',
    pillClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dotClass: 'bg-emerald-600',
  },
};

const LOADING_PORTS = ['Yokohama', 'Nagoya', 'Kobe', 'Osaka', 'Hakata', 'Kawasaki', 'Tokyo'];
const SUPPLIER_OPTIONS = ['AA Japan', 'Apex Traders'];
const PAYMENT_METHODS: RepPaymentMethod[] = ['Bank transfer', 'Cash', 'Other'];

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return '';
  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) return dateStr;
  return new Date(parsed).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function buildWhatsAppUrl(phone: string | undefined, message: string): string {
  const digits = (phone || '').replace(/[^\d]/g, '');
  if (digits) {
    return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
  }
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

interface LogisticsDraft {
  loadingPort: string;
  destinationPortName: string;
  vesselName: string;
  blNumber: string;
  etdDate: string;
  etaDate: string;
  repNotes: string;
}

interface CarEditDraft {
  make: string;
  model: string;
  year: string;
  colour: string;
  mileageKm: string;
  chassisCode: string;
  supplierName: string;
  auctionAndLot: string;
}

export function SalesRepCustomerDetailPage({
  customer,
  initialTab = 'cars',
  openAddCarInitially = false,
  backLabel = 'Back to My Customers',
  onBack,
  onRequestQuote,
  role,
  repUid,
  repName,
  teamLeadUid,
  fxRates,
  settings,
  myOrders,
  allOrders,
  documents,
  onNotify,
}: SalesRepCustomerDetailPageProps) {
  const [activeTab, setActiveTab] = useState<CustomerPageTab>(initialTab);

  // Centered modal states
  const [addCarOpen, setAddCarOpen] = useState(openAddCarInitially);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentOrderId, setPaymentOrderId] = useState<string>('');
  const [editCarOrder, setEditCarOrder] = useState<ExportOrder | null>(null);
  const [carEditDraft, setCarEditDraft] = useState<CarEditDraft>({
    make: '',
    model: '',
    year: '',
    colour: '',
    mileageKm: '',
    chassisCode: '',
    supplierName: 'AA Japan',
    auctionAndLot: '',
  });
  const [savingCarEdit, setSavingCarEdit] = useState(false);
  const [financialModal, setFinancialModal] = useState<{
    open: boolean;
    mode: 'order' | 'customer';
    order: ExportOrder | null;
    focusField: 'cnf' | 'paid';
  }>({
    open: false,
    mode: 'customer',
    order: null,
    focusField: 'cnf',
  });

  // Inline logistics editing per orderId
  const [logisticsDrafts, setLogisticsDrafts] = useState<Record<string, LogisticsDraft>>({});
  const [savingLogisticsId, setSavingLogisticsId] = useState<string | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [focusedLogisticsOrderId, setFocusedLogisticsOrderId] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Customer Profile Edit Form State (Tab 4: Customer Details & Notes)
  // ---------------------------------------------------------------------------
  const [accountType, setAccountType] = useState<'dealer' | 'customer'>(
    customer.role === 'dealer' ? 'dealer' : 'customer'
  );
  const [displayName, setDisplayName] = useState(customer.displayName || '');
  const [companyName, setCompanyName] = useState(customer.companyName || '');
  const [phone, setPhone] = useState(customer.phone || '');
  const [secondaryPhone, setSecondaryPhone] = useState(customer.secondaryPhone || '');
  const [email, setEmail] = useState(
    customer.email && !customer.email.endsWith('@client.auziotraders.local') ? customer.email : ''
  );
  const [country, setCountry] = useState(customer.country || 'United Kingdom');
  const [city, setCity] = useState(customer.city || '');
  const [defaultPortId, setDefaultPortId] = useState(customer.defaultPortId || 'southampton-uk');
  const [preferredCurrency, setPreferredCurrency] = useState<RepOrderCurrency>(
    normalizeRepCurrency(customer.preferredCurrency || 'GBP')
  );
  const [consigneeName, setConsigneeName] = useState(customer.consigneeName || '');
  const [consigneeAddress, setConsigneeAddress] = useState(customer.consigneeAddress || '');
  const [notifyParty, setNotifyParty] = useState(customer.notifyParty || '');
  const [dhlAddress, setDhlAddress] = useState(customer.dhlAddress || '');
  const [vatNumber, setVatNumber] = useState(customer.vatNumber || '');
  const [companyRegNumber, setCompanyRegNumber] = useState(customer.companyRegNumber || '');
  const [paymentTerms, setPaymentTerms] = useState(customer.paymentTerms || '');
  const [preferredCars, setPreferredCars] = useState(customer.preferredCars || '');
  const [repNotes, setRepNotes] = useState(customer.repNotes || customer.kycNote || '');
  const [detailErrors, setDetailErrors] = useState<Record<string, string>>({});
  const [savingDetails, setSavingDetails] = useState(false);

  // Sync form when switching to a different customer or when customer record updates
  useEffect(() => {
    setAccountType(customer.role === 'dealer' ? 'dealer' : 'customer');
    setDisplayName(customer.displayName || '');
    setCompanyName(customer.companyName || '');
    setPhone(customer.phone || '');
    setSecondaryPhone(customer.secondaryPhone || '');
    setEmail(
      customer.email && !customer.email.endsWith('@client.auziotraders.local')
        ? customer.email
        : ''
    );
    setCountry(customer.country || 'United Kingdom');
    setCity(customer.city || '');
    setDefaultPortId(customer.defaultPortId || 'southampton-uk');
    setPreferredCurrency(normalizeRepCurrency(customer.preferredCurrency || 'GBP'));
    setConsigneeName(customer.consigneeName || '');
    setConsigneeAddress(customer.consigneeAddress || '');
    setNotifyParty(customer.notifyParty || '');
    setDhlAddress(customer.dhlAddress || '');
    setVatNumber(customer.vatNumber || '');
    setCompanyRegNumber(customer.companyRegNumber || '');
    setPaymentTerms(customer.paymentTerms || '');
    setPreferredCars(customer.preferredCars || '');
    setRepNotes(customer.repNotes || customer.kycNote || '');
    setDetailErrors({});
  }, [customer]);

  // ---------------------------------------------------------------------------
  // Add Car Bought Form State (Centered Modal)
  // ---------------------------------------------------------------------------
  const [carMake, setCarMake] = useState('');
  const [carModel, setCarModel] = useState('');
  const [carYear, setCarYear] = useState(String(new Date().getFullYear() - 4));
  const [carChassis, setCarChassis] = useState('');
  const [carChassisDupMsg, setCarChassisDupMsg] = useState('');
  const [carColour, setCarColour] = useState('');
  const [carMileage, setCarMileage] = useState('');
  const [carSupplier, setCarSupplier] = useState('AA Japan');
  const [carAuctionLot, setCarAuctionLot] = useState('');
  const [carCurrency, setCarCurrency] = useState<RepOrderCurrency>(
    normalizeRepCurrency(customer.preferredCurrency || 'GBP')
  );
  const [carCnfPrice, setCarCnfPrice] = useState('');
  const [carPaidNow, setCarPaidNow] = useState('');
  const [carDueDate, setCarDueDate] = useState('');
  const [carLoadingPort, setCarLoadingPort] = useState('Yokohama');
  const [carDestPortId, setCarDestPortId] = useState(customer.defaultPortId || 'southampton-uk');
  const [carCustomPort, setCarCustomPort] = useState('');
  const [carStatus, setCarStatus] = useState<RepOrderStatus>('booked');
  const [carVessel, setCarVessel] = useState('');
  const [carBlNumber, setCarBlNumber] = useState('');
  const [carEtdDate, setCarEtdDate] = useState('');
  const [carEtaDate, setCarEtaDate] = useState('');
  const [carNotes, setCarNotes] = useState('');
  const [carErrors, setCarErrors] = useState<Record<string, string>>({});
  const [savingCar, setSavingCar] = useState(false);

  // ---------------------------------------------------------------------------
  // Record Payment Form State (Centered Modal)
  // ---------------------------------------------------------------------------
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<RepPaymentMethod>('Bank transfer');
  const [payRef, setPayRef] = useState('');
  const [payProofFile, setPayProofFile] = useState<File | null>(null);
  const [payError, setPayError] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);

  const resetAddCarForm = () => {
    setCarMake('');
    setCarModel('');
    setCarYear(String(new Date().getFullYear() - 4));
    setCarChassis('');
    setCarChassisDupMsg('');
    setCarColour('');
    setCarMileage('');
    setCarSupplier('AA Japan');
    setCarAuctionLot('');
    setCarCurrency(normalizeRepCurrency(customer.preferredCurrency || 'GBP'));
    setCarCnfPrice('');
    setCarPaidNow('');
    setCarDueDate('');
    setCarLoadingPort('Yokohama');
    setCarDestPortId(customer.defaultPortId || 'southampton-uk');
    setCarCustomPort('');
    setCarStatus('booked');
    setCarVessel('');
    setCarBlNumber('');
    setCarEtdDate('');
    setCarEtaDate('');
    setCarNotes('');
    setCarErrors({});
  };

  const openAddCarModal = () => {
    resetAddCarForm();
    setAddCarOpen(true);
  };

  // ---------------------------------------------------------------------------
  // Documents Indexed per Order
  // ---------------------------------------------------------------------------
  const docsByOrder = useMemo(() => {
    const map = new Map<
      string,
      {
        invoice?: ExportDocument;
        exportCert?: ExportDocument;
        billOfLading?: ExportDocument;
      }
    >();
    for (const d of documents) {
      if (d.archived) continue;
      const keys = [d.orderId, d.orderNumber].filter(Boolean);
      for (const k of keys) {
        const entry = map.get(k) || {};
        if (d.docType === 'commercial_invoice' || d.docType === 'proforma_invoice') {
          if (!entry.invoice) entry.invoice = d;
        } else if (d.docType === 'export_certificate') {
          if (!entry.exportCert) entry.exportCert = d;
        } else if (d.docType === 'bill_of_lading') {
          if (!entry.billOfLading) entry.billOfLading = d;
        }
        map.set(k, entry);
      }
    }
    return map;
  }, [documents]);

  // ---------------------------------------------------------------------------
  // All Orders / Cars Belonging to This Customer
  // ---------------------------------------------------------------------------
  const customerOrders = useMemo(() => {
    const nameLower = (customer.displayName || '').trim().toLowerCase();
    const companyLower = (customer.companyName || '').trim().toLowerCase();
    return myOrders
      .filter((o) => {
        if (o.archived) return false;
        if (o.customerId && o.customerId === customer.uid) return true;
        if (!o.customerId && nameLower) {
          const on = (o.customerName || '').trim().toLowerCase();
          return on === nameLower || (companyLower && on === companyLower);
        }
        return false;
      })
      .map((order) => {
        const status = deriveRepStatusFromOrder(order);
        const pricing = getOrderNativePricing(order, fxRates);
        const byId = docsByOrder.get(order.id);
        const byNo = docsByOrder.get(order.orderNumber);
        const papers = {
          invoice: byId?.invoice || byNo?.invoice,
          exportCert: byId?.exportCert || byNo?.exportCert,
          billOfLading: byId?.billOfLading || byNo?.billOfLading,
        };
        return { order, status, pricing, papers };
      })
      .sort((a, b) => {
        const aTime = Date.parse(a.order.dealDate || '') || 0;
        const bTime = Date.parse(b.order.dealDate || '') || 0;
        if (bTime !== aTime) return bTime - aTime;
        return (b.order.orderNumber || '').localeCompare(a.order.orderNumber || '');
      });
  }, [customer, myOrders, fxRates, docsByOrder]);

  // Pre-seed logistics drafts whenever customerOrders changes
  useEffect(() => {
    setLogisticsDrafts((prev) => {
      const next = { ...prev };
      for (const { order } of customerOrders) {
        if (!next[order.id]) {
          next[order.id] = {
            loadingPort: order.loadingPort || 'Yokohama',
            destinationPortName: order.destinationPortName || '',
            vesselName: order.vesselName || '',
            blNumber: order.blNumber || '',
            etdDate: order.etdDate || '',
            etaDate: order.etaDate || '',
            repNotes: order.repNotes || '',
          };
        }
      }
      return next;
    });
  }, [customerOrders]);

  // Customer-level financial summary in preferred currency (supports exact decimals & custom override)
  const summary = useMemo(() => {
    const hasCustomOverride =
      customer.customTotalValueNative != null || customer.customTotalPaidNative != null;
    const curr = hasCustomOverride
      ? normalizeRepCurrency(customer.customFinancialCurrency || preferredCurrency)
      : preferredCurrency;
    let totalCnf = 0;
    let totalPaid = 0;
    let activeCount = 0;
    let shippedCount = 0;
    let deliveredCount = 0;

    for (const item of customerOrders) {
      totalCnf += convertRepMoney(item.pricing.cnf, item.pricing.currency, curr, fxRates);
      totalPaid += convertRepMoney(item.pricing.paid, item.pricing.currency, curr, fxRates);
      if (item.status !== 'delivered') activeCount += 1;
      if (item.status === 'shipped') shippedCount += 1;
      if (item.status === 'delivered') deliveredCount += 1;
    }

    const round2 = (n: number) => Math.round(n * 100) / 100;
    const finalCnf =
      customer.customTotalValueNative != null
        ? Math.max(0, round2(Number(customer.customTotalValueNative) || 0))
        : round2(totalCnf);
    const finalPaid =
      customer.customTotalPaidNative != null
        ? Math.max(0, round2(Number(customer.customTotalPaidNative) || 0))
        : round2(totalPaid);
    const finalBalance = Math.max(0, round2(finalCnf - finalPaid));

    return {
      currency: curr,
      totalCnf: finalCnf,
      totalPaid: finalPaid,
      totalBalance: finalBalance,
      isCustomOverride: hasCustomOverride,
      activeCount,
      shippedCount,
      deliveredCount,
    };
  }, [customer, customerOrders, preferredCurrency, fxRates]);

  // Unified chronological payment ledger across all cars
  const allPaymentsLedger = useMemo(() => {
    const rows: Array<{
      id: string;
      orderId: string;
      orderNumber: string;
      vehicleTitle: string;
      chassisCode: string;
      date: string;
      amount: number;
      currency: RepOrderCurrency;
      method: string;
      reference: string;
      proofUrl?: string;
    }> = [];

    for (const { order, pricing } of customerOrders) {
      const list = order.repPayments || [];
      for (const p of list) {
        rows.push({
          id: p.id,
          orderId: order.id,
          orderNumber: order.orderNumber,
          vehicleTitle: order.vehicleTitle,
          chassisCode: order.chassisCode || order.vehicleStockCode || '',
          date: p.date || '',
          amount: p.amount,
          currency: pricing.currency,
          method: p.method || 'Bank transfer',
          reference: p.reference || '',
          proofUrl: p.proofUrl,
        });
      }
    }

    return rows.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  }, [customerOrders]);

  const openPaymentModalForOrder = (orderId?: string) => {
    const targetId =
      orderId ||
      customerOrders.find((c) => c.pricing.balance > 0)?.order.id ||
      customerOrders[0]?.order.id ||
      '';
    setPaymentOrderId(targetId);
    const matched = customerOrders.find((c) => c.order.id === targetId);
    setPayAmount(matched && matched.pricing.balance > 0 ? String(matched.pricing.balance) : '');
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayMethod('Bank transfer');
    setPayRef('');
    setPayProofFile(null);
    setPayError('');
    setPaymentModalOpen(true);
  };

  const selectedPaymentOrderItem = useMemo(
    () => customerOrders.find((c) => c.order.id === paymentOrderId) || null,
    [customerOrders, paymentOrderId]
  );

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------
  const handleStatusChange = async (order: ExportOrder, newStatus: RepOrderStatus) => {
    setUpdatingStatusId(order.id);
    try {
      await updateSalesRepOrder({
        order,
        allOrders,
        updates: { repStatus: newStatus },
        actorRole: role,
        actorUid: repUid,
        actorName: repName,
      });
      onNotify(`${order.vehicleTitle} marked as ${STATUS_META[newStatus].label}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update status.');
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleChassisBlur = async () => {
    const clean = carChassis.trim();
    if (!clean) {
      setCarChassisDupMsg('');
      return;
    }
    const res = await checkGlobalChassisExists(clean, allOrders);
    if (res.exists) {
      setCarChassisDupMsg(
        `Duplicate blocked: Chassis "${clean.toUpperCase()}" already exists on ${res.existingOrderNumber || 'another order'}.`
      );
    } else {
      setCarChassisDupMsg('');
    }
  };

  const handleSaveCarBought = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (carMake.trim().length < 2) errs.make = 'Enter the car make (e.g. Toyota).';
    if (carModel.trim().length < 1) errs.model = 'Enter the car model (e.g. Prius).';
    if (!normalizeChassisKey(carChassis)) errs.chassis = 'Enter the Chassis Number.';
    if (!(Number(carCnfPrice) > 0)) errs.cnf = 'Enter the C&F price.';
    setCarErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSavingCar(true);
    try {
      const dupCheck = await checkGlobalChassisExists(carChassis, allOrders);
      if (dupCheck.exists) {
        const msg = `Duplicate blocked: Chassis "${carChassis.trim().toUpperCase()}" already exists on ${dupCheck.existingOrderNumber || 'another order'}.`;
        setCarChassisDupMsg(msg);
        setCarErrors({ chassis: msg });
        setSavingCar(false);
        return;
      }

      const selectedPort = carDestPortId === 'CUSTOM' ? null : getPortById(carDestPortId);
      const destPortName =
        carDestPortId === 'CUSTOM'
          ? carCustomPort.trim() || 'Custom Port'
          : selectedPort?.name || 'Southampton';
      const destCountry = selectedPort?.country || customer.country || 'United Kingdom';

      const created = await createSalesRepOrder({
        existingOrders: allOrders,
        customerId: customer.uid,
        customerName: customer.displayName,
        customerCompany: customer.companyName || customer.displayName,
        buyerType: customer.role === 'dealer' ? 'dealer' : 'customer',
        orderCurrency: carCurrency,
        make: carMake,
        model: carModel,
        year: Number(carYear) || new Date().getFullYear(),
        colour: carColour,
        mileageKm: Number(carMileage) || 0,
        chassisCode: carChassis,
        supplierName: carSupplier,
        auctionAndLot: carAuctionLot,
        cnfPriceNative: Number(carCnfPrice) || 0,
        initialPaidNative: Number(carPaidNow) || 0,
        paymentDueDate: carDueDate,
        loadingPort: carLoadingPort,
        destinationPortId: selectedPort?.id || 'custom-port',
        destinationPortName: destPortName,
        destinationCountry: destCountry,
        repStatus: carStatus,
        vesselName: carVessel,
        blNumber: carBlNumber,
        etdDate: carEtdDate,
        etaDate: carEtaDate,
        repNotes: carNotes,
        fxRates,
        repUid,
        repName,
        teamLeadUid,
        actorRole: role,
      });

      onNotify(
        `Added ${carYear} ${carMake.trim()} ${carModel.trim()} (${created.orderNumber}) to ${customer.displayName}.`
      );
      setAddCarOpen(false);
      resetAddCarForm();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save car.');
    } finally {
      setSavingCar(false);
    }
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPaymentOrderItem) {
      setPayError('Please choose which car this payment is for.');
      return;
    }
    const amt = Number(payAmount);
    if (!(amt > 0)) {
      setPayError('Please enter a payment amount greater than 0.');
      return;
    }
    setPayError('');
    setSavingPayment(true);
    try {
      await addSalesRepOrderPayment({
        order: selectedPaymentOrderItem.order,
        date: payDate,
        amount: amt,
        method: payMethod,
        reference: payRef,
        proofFile: payProofFile,
        fxRates,
        actorRole: role,
        actorUid: repUid,
        actorName: repName,
      });
      onNotify(
        `Recorded ${formatRepMoney(amt, selectedPaymentOrderItem.pricing.currency)} payment on ${selectedPaymentOrderItem.order.vehicleTitle}.`
      );
      setPaymentModalOpen(false);
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Could not record payment.');
    } finally {
      setSavingPayment(false);
    }
  };

  const startEditCar = (order: ExportOrder) => {
    const titleParts = (order.vehicleTitle || '').split(' ');
    const inferredYear =
      order.vehicleYear || (Number(titleParts[0]) > 1980 ? Number(titleParts[0]) : 2020);
    const inferredMake = order.vehicleMake || titleParts[1] || '';
    const inferredModel = order.vehicleModel || titleParts.slice(2).join(' ') || '';
    setCarEditDraft({
      make: inferredMake,
      model: inferredModel,
      year: String(inferredYear),
      colour: order.vehicleColour || '',
      mileageKm: order.vehicleMileageKm ? String(order.vehicleMileageKm) : '',
      chassisCode: order.chassisCode || order.vehicleStockCode || '',
      supplierName: order.supplierName || 'AA Japan',
      auctionAndLot: order.auctionAndLot || '',
    });
    setEditCarOrder(order);
  };

  const handleSaveCarEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editCarOrder) return;
    setSavingCarEdit(true);
    try {
      await updateSalesRepOrder({
        order: editCarOrder,
        allOrders,
        updates: {
          vehicleMake: carEditDraft.make,
          vehicleModel: carEditDraft.model,
          vehicleYear: Number(carEditDraft.year) || new Date().getFullYear(),
          vehicleColour: carEditDraft.colour,
          vehicleMileageKm: Number(carEditDraft.mileageKm) || 0,
          chassisCode: carEditDraft.chassisCode,
          supplierName: carEditDraft.supplierName,
          auctionAndLot: carEditDraft.auctionAndLot,
        },
        actorRole: role,
        actorUid: repUid,
        actorName: repName,
      });
      onNotify(`Saved car details for ${editCarOrder.orderNumber}.`);
      setEditCarOrder(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update car details.');
    } finally {
      setSavingCarEdit(false);
    }
  };

  const handleSaveLogistics = async (order: ExportOrder) => {
    const draft = logisticsDrafts[order.id];
    if (!draft) return;
    setSavingLogisticsId(order.id);
    try {
      await updateSalesRepOrder({
        order,
        allOrders,
        updates: {
          loadingPort: draft.loadingPort,
          destinationPortName: draft.destinationPortName,
          vesselName: draft.vesselName,
          blNumber: draft.blNumber,
          etdDate: draft.etdDate,
          etaDate: draft.etaDate,
          repNotes: draft.repNotes,
        },
        actorRole: role,
        actorUid: repUid,
        actorName: repName,
      });
      onNotify(`Saved shipping & logistics for ${order.vehicleTitle}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save logistics.');
    } finally {
      setSavingLogisticsId(null);
    }
  };

  const handleUploadPaper = async (
    order: ExportOrder,
    docType: 'commercial_invoice' | 'export_certificate' | 'bill_of_lading',
    file?: File | null
  ) => {
    if (!file) return;
    const key = `${order.id}-${docType}`;
    setUploadingKey(key);
    try {
      await uploadSalesRepOrderPaper({
        order,
        docType,
        file,
        actorRole: role,
        actorUid: repUid,
        actorName: repName,
      });
      const label =
        docType === 'commercial_invoice'
          ? 'Invoice'
          : docType === 'export_certificate'
            ? 'Export Certificate'
            : 'Bill of Lading';
      onNotify(`${label} uploaded for ${order.vehicleTitle}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not upload file.');
    } finally {
      setUploadingKey(null);
    }
  };

  const handleSaveCustomerDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (displayName.trim().length < 2) errs.displayName = 'Please enter the customer name.';
    if (phone.trim().length < 6) errs.phone = 'Please enter a WhatsApp or phone number.';
    if (email.trim() && !isValidEmail(email)) {
      errs.email = 'Please enter a valid email address or leave blank.';
    }
    setDetailErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSavingDetails(true);
    try {
      await updateSalesRepCustomerProfile({
        customer,
        updates: {
          displayName,
          companyName,
          accountType,
          phone,
          secondaryPhone,
          email,
          country,
          city,
          defaultPortId,
          preferredCurrency,
          paymentTerms,
          preferredCars,
          consigneeName,
          consigneeAddress,
          notifyParty,
          dhlAddress,
          vatNumber,
          companyRegNumber,
          repNotes,
        },
        actorRole: role,
        actorName: repName,
      });
      onNotify(`Saved details for "${displayName.trim()}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update customer details.');
    } finally {
      setSavingDetails(false);
    }
  };

  const port = getPortById(customer.defaultPortId || 'southampton-uk');
  const cleanEmail =
    customer.email && !customer.email.endsWith('@client.auziotraders.local') ? customer.email : '';
  const generalWaUrl = buildWhatsAppUrl(
    customer.phone,
    `Hello ${customer.displayName}, this is ${repName} from Auzio Traders Japan with an update on your orders.`
  );

  return (
    <div className="space-y-6">
      {/* =================================================================== */}
      {/* TOP BACK BAR + CUSTOMER HERO HEADER                                 */}
      {/* =================================================================== */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] hover:border-[#0B1B33] text-[#0F172A] text-[13px] font-semibold transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" strokeWidth={2} />
          <span>{backLabel}</span>
        </button>

        <span className="text-[12.5px] text-[#64748B] hidden sm:inline">
          Customer Workspace · Changes sync live with Orders &amp; Documents
        </span>
      </div>

      <section className="rounded-xl bg-[#0B1426] text-white p-6 border border-[#0B1426]">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[24px] sm:text-[26px] font-bold tracking-tight text-white">
                {customer.displayName}
              </h1>
              <span className="px-2.5 py-0.5 rounded bg-white/15 text-white text-[11.5px] font-semibold">
                {customer.role === 'dealer' ? 'Dealer' : 'Retail Buyer'}
              </span>
              <span className="px-2.5 py-0.5 rounded bg-[#C8102E] text-white text-[11.5px] font-semibold">
                {preferredCurrency}
              </span>
            </div>

            {customer.companyName && customer.companyName !== customer.displayName && (
              <div className="text-[14px] font-medium text-[#CBD5E1]">{customer.companyName}</div>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-[#CBD5E1] pt-1">
              <span className="font-medium text-white tabular-nums">
                {customer.phone || 'No WhatsApp added'}
              </span>
              {customer.secondaryPhone && (
                <span className="tabular-nums">Alt: {customer.secondaryPhone}</span>
              )}
              {cleanEmail && <span>{cleanEmail}</span>}
              <span>
                {[customer.city, customer.country || port.country].filter(Boolean).join(', ')} ·{' '}
                {port.name}
              </span>
            </div>

            {(customer.preferredCars || customer.paymentTerms) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-[#94A3B8] pt-1">
                {customer.preferredCars && (
                  <span>
                    <strong className="text-[#E2E8F0]">Usually buys:</strong>{' '}
                    {customer.preferredCars}
                  </span>
                )}
                {customer.paymentTerms && (
                  <span>
                    <strong className="text-[#E2E8F0]">Payment terms:</strong>{' '}
                    {customer.paymentTerms}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Primary Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={openAddCarModal}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" strokeWidth={2.25} />
              <span>Add Car Bought</span>
            </button>

            <button
              type="button"
              onClick={() => openPaymentModalForOrder()}
              disabled={customerOrders.length === 0}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-white hover:bg-[#F1F5F9] text-[#0B1426] text-[13px] font-semibold shadow-sm transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <CreditCard className="w-4 h-4" strokeWidth={2} />
              <span>Add Payment</span>
            </button>

            <a
              href={generalWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-[13px] font-semibold transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4" strokeWidth={2} />
              <span>WhatsApp</span>
            </a>

            {onRequestQuote && (
              <button
                type="button"
                onClick={() => onRequestQuote(customer)}
                className="inline-flex items-center gap-2 h-10 px-3.5 rounded-lg bg-white/10 hover:bg-white/20 text-white border border-white/20 text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileText className="w-4 h-4" strokeWidth={2} />
                <span>Quote</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* 4 LIVE CUSTOMER KPI CARDS                                           */}
      {/* =================================================================== */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl p-4 sm:p-5 border border-[#E2E8F0]">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-[#475569]">Cars Bought</span>
            <Car className="w-4 h-4 text-[#0B1426]" />
          </div>
          <div className="text-[28px] font-bold text-[#0F172A] mt-2 leading-none tabular-nums">
            {customerOrders.length}
          </div>
          <p className="text-[12px] text-[#64748B] mt-2">
            {summary.activeCount} open · {summary.deliveredCount} delivered
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            setFinancialModal({
              open: true,
              mode: 'customer',
              order: customerOrders.length === 1 ? customerOrders[0].order : null,
              focusField: 'cnf',
            })
          }
          title="Click to edit Total Value & currency"
          className="group bg-white rounded-xl p-4 sm:p-5 border border-[#E2E8F0] hover:border-[#0B1426] hover:bg-[#F8FAFC] hover:shadow-sm transition-all text-left cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-semibold text-[#475569] group-hover:text-[#0B1426]">
              Total Value
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B] group-hover:text-[#0B1426] px-1.5 py-0.5 rounded bg-[#F1F5F9] group-hover:bg-[#E2E8F0] transition-colors">
              <Pencil className="w-3 h-3" />
              <span>Edit</span>
            </span>
          </div>
          <div className="text-[26px] font-bold text-[#0F172A] mt-2 leading-none tabular-nums">
            {formatRepMoney(summary.totalCnf, summary.currency)}
          </div>
          <p className="text-[12px] text-[#64748B] mt-2 flex items-center justify-between gap-1">
            <span>
              {summary.isCustomOverride
                ? `Custom total in ${summary.currency}`
                : `All cars in ${summary.currency}`}
            </span>
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setFinancialModal({
              open: true,
              mode: 'customer',
              order: customerOrders.length === 1 ? customerOrders[0].order : null,
              focusField: 'paid',
            })
          }
          title="Click to edit Total Paid figure"
          className="group bg-white rounded-xl p-4 sm:p-5 border border-[#E2E8F0] hover:border-[#16A34A] hover:bg-[#F0FDF4]/50 hover:shadow-sm transition-all text-left cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-semibold text-[#475569] group-hover:text-[#15803D]">
              Total Paid
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B] group-hover:text-[#15803D] px-1.5 py-0.5 rounded bg-[#F1F5F9] group-hover:bg-[#DCFCE7] transition-colors">
              <Pencil className="w-3 h-3" />
              <span>Edit</span>
            </span>
          </div>
          <div className="text-[26px] font-bold text-[#16A34A] mt-2 leading-none tabular-nums">
            {formatRepMoney(summary.totalPaid, summary.currency)}
          </div>
          <p className="text-[12px] text-[#64748B] mt-2">
            {allPaymentsLedger.length}{' '}
            {allPaymentsLedger.length === 1 ? 'payment logged' : 'payments logged'}
          </p>
        </button>

        <div className="bg-white rounded-xl p-4 sm:p-5 border border-[#E2E8F0]">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-[#475569]">Balance Due</span>
            <CreditCard
              className={`w-4 h-4 ${summary.totalBalance > 0 ? 'text-[#C8102E]' : 'text-[#16A34A]'}`}
            />
          </div>
          <div
            className={`text-[26px] font-bold mt-2 leading-none tabular-nums ${
              summary.totalBalance > 0 ? 'text-[#C8102E]' : 'text-[#16A34A]'
            }`}
          >
            {summary.totalBalance > 0
              ? formatRepMoney(summary.totalBalance, summary.currency)
              : 'All Paid'}
          </div>
          <p className="text-[12px] text-[#64748B] mt-2">
            {summary.shippedCount > 0
              ? `${summary.shippedCount} ${summary.shippedCount === 1 ? 'car' : 'cars'} on the water`
              : 'No cars currently at sea'}
          </p>
        </div>
      </section>

      {/* =================================================================== */}
      {/* 4 WORKSPACE TABS: CARS, PAYMENTS, LOGISTICS & PAPERS, DETAILS       */}
      {/* =================================================================== */}
      <div
        role="tablist"
        aria-label="Customer Workspace Tabs"
        className="grid grid-cols-2 lg:grid-cols-4 gap-2 p-1.5 bg-[#E2E8F0]/70 rounded-xl border border-[#CBD5E1]"
      >
        {(
          [
            { id: 'cars', label: 'Cars & Orders', count: customerOrders.length, icon: Car },
            { id: 'payments', label: 'Payments', count: allPaymentsLedger.length, icon: CreditCard },
            {
              id: 'logistics',
              label: 'Logistics & Papers',
              count: customerOrders.length,
              icon: Ship,
            },
            { id: 'details', label: 'Customer Info & Notes', count: null, icon: User },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(t.id)}
              className={`h-11 px-3 rounded-lg inline-flex items-center justify-center gap-2 text-[13.5px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-[#0B1426] text-white shadow-sm'
                  : 'bg-transparent text-[#334155] hover:bg-white/80 hover:text-[#0F172A]'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#F87171]' : 'text-[#64748B]'}`}
                strokeWidth={2}
              />
              <span className="truncate">{t.label}</span>
              {t.count !== null && (
                <span
                  className={`tabular-nums text-[11.5px] font-bold px-1.5 py-0.5 rounded ${
                    isActive ? 'bg-white/15 text-white' : 'bg-white text-[#334155]'
                  }`}
                >
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* TAB 1: CARS & ORDERS                                                */}
      {/* =================================================================== */}
      {activeTab === 'cars' && (
        <section className="space-y-4">
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-[17px] font-bold text-[#0F172A]">
                Cars Bought by {customer.displayName}
              </h2>
              <p className="text-[13px] text-[#64748B]">
                Add new cars, update each car&apos;s stage in one click, log payments, or jump straight to shipping and papers.
              </p>
            </div>
            <button
              type="button"
              onClick={openAddCarModal}
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" strokeWidth={2.25} />
              <span>Add Car Bought</span>
            </button>
          </div>

          {customerOrders.length === 0 ? (
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-8">
              <EmptyState
                title={`No cars recorded for ${customer.displayName} yet`}
                description="Add the first car this customer bought to start tracking payments, shipping, vessel ETA, and export papers."
                actionLabel="+ Add Car Bought"
                onAction={openAddCarModal}
              />
            </div>
          ) : (
            <div className="space-y-4">
              {customerOrders.map(({ order, status, pricing, papers }) => {
                const stMeta = STATUS_META[status];
                const stageIdx = REP_STATUS_ORDER.indexOf(status);
                const pct =
                  pricing.cnf > 0
                    ? Math.min(100, Math.round((pricing.paid / pricing.cnf) * 100))
                    : 100;
                const fullyPaid = pricing.balance <= 0;
                const carWaUrl = buildWhatsAppUrl(
                  customer.phone,
                  `Hello ${customer.displayName}, update on your ${order.vehicleTitle} (Chassis ${order.chassisCode || order.vehicleStockCode || 'N/A'}): Status is ${stMeta.label}.${order.vesselName ? ` Vessel: ${order.vesselName}.` : ''}${order.etaDate ? ` ETA: ${formatShortDate(order.etaDate)}.` : ''}${pricing.balance > 0 ? ` Remaining balance: ${formatRepMoney(pricing.balance, pricing.currency)}.` : ' Paid in full.'}`
                );

                return (
                  <div
                    key={order.id}
                    className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden shadow-xs"
                  >
                    {/* Top Car Header Row */}
                    <div className="p-4 sm:p-5 border-b border-[#E2E8F0] flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[12px] font-bold text-[#64748B] tabular-nums">
                            {order.orderNumber}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${stMeta.pillClass}`}
                          >
                            {stMeta.label}
                          </span>
                          {order.supplierName && (
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-[#475569] text-[11px] font-semibold">
                              {order.supplierName}
                            </span>
                          )}
                          {order.auctionAndLot && (
                            <span className="text-[12px] text-[#64748B]">
                              {order.auctionAndLot}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[18px] font-bold text-[#0F172A]">
                            {order.vehicleTitle}
                          </h3>
                          <button
                            type="button"
                            onClick={() => startEditCar(order)}
                            className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#475569] hover:text-[#0B1426] px-2 py-0.5 rounded hover:bg-[#F1F5F9] cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit Car</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[#475569]">
                          <span className="font-mono font-semibold text-[#0F172A]">
                            Chassis: {order.chassisCode || order.vehicleStockCode || '—'}
                          </span>
                          {order.vehicleColour && <span>Colour: {order.vehicleColour}</span>}
                          {Boolean(order.vehicleMileageKm) && (
                            <span className="tabular-nums">
                              {Number(order.vehicleMileageKm).toLocaleString()} km
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <Anchor className="w-3.5 h-3.5 text-[#64748B]" />
                            {order.loadingPort || 'Yokohama'} →{' '}
                            {order.destinationPortName || port.name}
                          </span>
                        </div>
                      </div>

                      {/* Quick Action Buttons */}
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openPaymentModalForOrder(order.id)}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[12.5px] font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>+ Add Payment</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedLogisticsOrderId(order.id);
                            setActiveTab('logistics');
                          }}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#0B1426] hover:bg-[#1E293B] text-white text-[12.5px] font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <Ship className="w-3.5 h-3.5" />
                          <span>Logistics &amp; Papers</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadRepOrderInvoicePdf({
                              order,
                              settings,
                              fxRates,
                            })
                          }
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0F172A] text-[12.5px] font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Invoice PDF</span>
                        </button>
                        <a
                          href={carWaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-[12.5px] font-semibold whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </a>
                      </div>
                    </div>

                    {/* Body: 1-Click 5-Stage Progress + Payment Bar + Shipping/Papers Snapshot */}
                    <div className="p-4 sm:p-5 space-y-4">
                      {/* 5-Stage Interactive Progress Bar */}
                      <div>
                        <div className="text-[11.5px] font-semibold uppercase tracking-wide text-[#64748B] mb-2">
                          Order Stage (click to update)
                        </div>
                        <div className="grid grid-cols-5 gap-1.5">
                          {REP_STATUS_ORDER.map((st, idx) => {
                            const done = idx <= stageIdx;
                            const current = idx === stageIdx;
                            return (
                              <button
                                key={st}
                                type="button"
                                disabled={updatingStatusId === order.id}
                                onClick={() => handleStatusChange(order, st)}
                                className={`h-9 px-2 rounded-lg text-[12px] font-semibold border transition-all cursor-pointer flex items-center justify-center gap-1 disabled:opacity-60 ${
                                  current
                                    ? 'bg-[#0B1426] text-white border-[#0B1426] shadow-xs'
                                    : done
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:border-emerald-400'
                                      : 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0] hover:border-[#0B1426] hover:text-[#0F172A]'
                                }`}
                              >
                                {done && !current && <Check className="w-3.5 h-3.5 shrink-0" />}
                                <span className="truncate">{STATUS_META[st].label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Two-Column Summary: Payment + Shipping/Papers */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {/* Payment Snapshot */}
                        <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-2">
                          <div className="flex items-center justify-between text-[12.5px]">
                            <span className="font-semibold text-[#334155]">Payment Progress</span>
                            <span
                              className={`font-bold tabular-nums ${
                                fullyPaid ? 'text-[#16A34A]' : 'text-[#C8102E]'
                              }`}
                            >
                              {pct}%
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                fullyPaid ? 'bg-[#16A34A]' : 'bg-[#C8102E]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] pt-0.5 tabular-nums">
                            <button
                              type="button"
                              onClick={() =>
                                setFinancialModal({
                                  open: true,
                                  mode: 'order',
                                  order,
                                  focusField: 'cnf',
                                })
                              }
                              title="Click to edit C&F price"
                              className="group inline-flex items-center gap-1 px-1.5 py-0.5 -mx-1.5 rounded hover:bg-white hover:ring-1 hover:ring-[#CBD5E1] text-[#475569] transition-all cursor-pointer"
                            >
                              <span>C&amp;F:</span>
                              <strong className="text-[#0F172A]">
                                {formatRepMoney(pricing.cnf, pricing.currency)}
                              </strong>
                              <Pencil className="w-3 h-3 text-[#94A3B8] group-hover:text-[#0B1426] transition-colors" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setFinancialModal({
                                  open: true,
                                  mode: 'order',
                                  order,
                                  focusField: 'paid',
                                })
                              }
                              title="Click to edit Paid amount"
                              className="group inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-white hover:ring-1 hover:ring-[#BBF7D0] text-[#16A34A] font-semibold transition-all cursor-pointer"
                            >
                              <span>Paid: {formatRepMoney(pricing.paid, pricing.currency)}</span>
                              <Pencil className="w-3 h-3 text-[#16A34A]/60 group-hover:text-[#15803D] transition-colors" />
                            </button>
                            <span
                              className={`font-bold ${
                                fullyPaid ? 'text-[#16A34A]' : 'text-[#C8102E]'
                              }`}
                            >
                              {fullyPaid
                                ? 'Paid in full'
                                : `Due: ${formatRepMoney(pricing.balance, pricing.currency)}`}
                            </span>
                          </div>
                        </div>

                        {/* Shipping & Papers Snapshot */}
                        <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 flex flex-col justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[#475569]">
                            <span>
                              <strong className="text-[#0F172A]">Vessel:</strong>{' '}
                              {order.vesselName || 'Not booked yet'}
                            </span>
                            {order.blNumber && (
                              <span className="font-mono text-[12px]">B/L: {order.blNumber}</span>
                            )}
                            {order.etaDate && (
                              <span className="inline-flex items-center gap-1">
                                <Calendar className="w-3.5 h-3.5 text-[#64748B]" />
                                ETA {formatShortDate(order.etaDate)}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11.5px] font-semibold">
                            <span
                              className={`px-2 py-0.5 rounded border ${
                                papers.invoice
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-white text-[#64748B] border-[#CBD5E1]'
                              }`}
                            >
                              {papers.invoice ? '✓ Invoice' : '○ Invoice'}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded border ${
                                papers.exportCert
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-white text-[#64748B] border-[#CBD5E1]'
                              }`}
                            >
                              {papers.exportCert ? '✓ Export Cert' : '○ Export Cert'}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded border ${
                                papers.billOfLading
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-white text-[#64748B] border-[#CBD5E1]'
                              }`}
                            >
                              {papers.billOfLading ? '✓ Bill of Lading' : '○ Bill of Lading'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* TAB 2: PAYMENTS LEDGER & RECORD PAYMENT                             */}
      {/* =================================================================== */}
      {activeTab === 'payments' && (
        <section className="space-y-5">
          {/* Header & Action */}
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-[17px] font-bold text-[#0F172A]">
                Payments for {customer.displayName}
              </h2>
              <p className="text-[13px] text-[#64748B]">
                Track every deposit and balance payment across all cars bought by this customer.
                {customer.paymentTerms ? ` Terms: ${customer.paymentTerms}.` : ''}
              </p>
            </div>
            <button
              type="button"
              disabled={customerOrders.length === 0}
              onClick={() => openPaymentModalForOrder()}
              className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" strokeWidth={2.25} />
              <span>Record Payment</span>
            </button>
          </div>

          {/* Per-Car Balance Breakdown */}
          <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E8F0] bg-[#F8FAFC]">
              <h3 className="text-[14px] font-bold text-[#0F172A]">Balance by Car</h3>
            </div>
            {customerOrders.length === 0 ? (
              <div className="p-6 text-[13.5px] text-[#64748B]">
                Add a car first to start recording payments for {customer.displayName}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] text-[12px] font-semibold text-[#475569] bg-white">
                      <th className="px-4 py-3">Order &amp; Car</th>
                      <th className="px-4 py-3">Chassis</th>
                      <th className="px-4 py-3 text-right">C&amp;F Price</th>
                      <th className="px-4 py-3 text-right">Paid</th>
                      <th className="px-4 py-3 text-right">Balance Due</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {customerOrders.map(({ order, pricing }) => (
                      <tr key={order.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3">
                          <div className="font-bold text-[#0F172A]">{order.vehicleTitle}</div>
                          <div className="text-[11.5px] text-[#64748B] tabular-nums">
                            {order.orderNumber}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-[12.5px] text-[#334155]">
                          {order.chassisCode || order.vehicleStockCode || '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-[#0F172A] tabular-nums">
                          <button
                            type="button"
                            onClick={() =>
                              setFinancialModal({
                                open: true,
                                mode: 'order',
                                order,
                                focusField: 'cnf',
                              })
                            }
                            title="Click to edit C&F Price"
                            className="group inline-flex items-center justify-end gap-1 px-2 py-1 -mr-2 rounded hover:bg-[#F1F5F9] transition-colors cursor-pointer"
                          >
                            <span>{formatRepMoney(pricing.cnf, pricing.currency)}</span>
                            <Pencil className="w-3 h-3 text-[#94A3B8] group-hover:text-[#0B1426]" />
                          </button>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-[#16A34A] tabular-nums">
                          <button
                            type="button"
                            onClick={() =>
                              setFinancialModal({
                                open: true,
                                mode: 'order',
                                order,
                                focusField: 'paid',
                              })
                            }
                            title="Click to edit Paid amount"
                            className="group inline-flex items-center justify-end gap-1 px-2 py-1 -mr-2 rounded hover:bg-[#F0FDF4] transition-colors cursor-pointer"
                          >
                            <span>{formatRepMoney(pricing.paid, pricing.currency)}</span>
                            <Pencil className="w-3 h-3 text-[#16A34A]/60 group-hover:text-[#15803D]" />
                          </button>
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-bold tabular-nums ${
                            pricing.balance > 0 ? 'text-[#C8102E]' : 'text-[#16A34A]'
                          }`}
                        >
                          {pricing.balance > 0
                            ? formatRepMoney(pricing.balance, pricing.currency)
                            : 'Paid'}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openPaymentModalForOrder(order.id)}
                              className="h-8 px-3 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[12px] font-semibold cursor-pointer"
                            >
                              + Payment
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                downloadRepOrderInvoicePdf({ order, settings, fxRates })
                              }
                              className="h-8 px-2.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0F172A] text-[12px] font-semibold cursor-pointer"
                            >
                              Invoice
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Full Chronological Payment History */}
          <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
              <h3 className="text-[14px] font-bold text-[#0F172A]">Payment History</h3>
              <span className="text-[12px] font-semibold text-[#64748B] tabular-nums">
                {allPaymentsLedger.length} entries
              </span>
            </div>

            {allPaymentsLedger.length === 0 ? (
              <div className="p-6 text-[13.5px] text-[#64748B]">
                No payments recorded yet. Click <strong>Record Payment</strong> above to add a bank transfer or cash deposit.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[13px]">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] text-[12px] font-semibold text-[#475569]">
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Car</th>
                      <th className="px-4 py-3">Method</th>
                      <th className="px-4 py-3">Reference / Note</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3 text-right">Receipt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {allPaymentsLedger.map((p) => (
                      <tr key={`${p.orderId}-${p.id}`} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 text-[#334155] whitespace-nowrap tabular-nums">
                          {formatShortDate(p.date) || '—'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#0F172A]">{p.vehicleTitle}</div>
                          <div className="text-[11.5px] text-[#64748B] font-mono">
                            {p.orderNumber} {p.chassisCode ? `· ${p.chassisCode}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#334155]">{p.method}</td>
                        <td className="px-4 py-3 text-[#475569]">{p.reference || '—'}</td>
                        <td className="px-4 py-3 text-right font-bold text-[#16A34A] tabular-nums whitespace-nowrap">
                          +{formatRepMoney(p.amount, p.currency)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {p.proofUrl ? (
                            <a
                              href={p.proofUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#0B1426] hover:text-[#C8102E]"
                            >
                              <span>View</span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          ) : (
                            <span className="text-[12px] text-[#94A3B8]">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* TAB 3: LOGISTICS, SHIPPING & PAPERS                                 */}
      {/* =================================================================== */}
      {activeTab === 'logistics' && (
        <section className="space-y-5">
          {/* Customer Saved Consignee & DHL Reference Strip */}
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#C8102E]" />
                <h2 className="text-[15px] font-bold text-[#0F172A]">
                  Saved Consignee &amp; Document Delivery Details
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('details')}
                className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#0B1426] hover:text-[#C8102E] cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit Shipping Info</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12.5px]">
              <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-3">
                <div className="text-[11px] font-semibold uppercase text-[#64748B]">
                  Consignee (for B/L)
                </div>
                <div className="font-semibold text-[#0F172A] mt-0.5">
                  {customer.consigneeName || 'Not set yet'}
                </div>
                {customer.consigneeAddress && (
                  <div className="text-[#475569] mt-0.5 whitespace-pre-line">
                    {customer.consigneeAddress}
                  </div>
                )}
              </div>

              <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-3">
                <div className="text-[11px] font-semibold uppercase text-[#64748B]">
                  Notify Party &amp; Port
                </div>
                <div className="font-semibold text-[#0F172A] mt-0.5">
                  {port.name}, {customer.country || port.country}
                </div>
                <div className="text-[#475569] mt-0.5">
                  Notify: {customer.notifyParty || 'Same as consignee'}
                </div>
              </div>

              <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-3">
                <div className="text-[11px] font-semibold uppercase text-[#64748B]">
                  DHL / Courier Address
                </div>
                <div className="text-[#0F172A] mt-0.5 whitespace-pre-line">
                  {customer.dhlAddress || 'No DHL address saved yet'}
                </div>
              </div>
            </div>
          </div>

          {customerOrders.length === 0 ? (
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-8">
              <EmptyState
                title="No shipments to track yet"
                description="Add a car bought by this customer to enter vessel details, ETD/ETA dates, B/L number, and upload export papers."
                actionLabel="+ Add Car Bought"
                onAction={openAddCarModal}
              />
            </div>
          ) : (
            <div className="space-y-4">
              {customerOrders.map(({ order, status, papers }) => {
                const draft = logisticsDrafts[order.id] || {
                  loadingPort: order.loadingPort || 'Yokohama',
                  destinationPortName: order.destinationPortName || '',
                  vesselName: order.vesselName || '',
                  blNumber: order.blNumber || '',
                  etdDate: order.etdDate || '',
                  etaDate: order.etaDate || '',
                  repNotes: order.repNotes || '',
                };
                const isFocused = focusedLogisticsOrderId === order.id;

                const updateDraft = (patch: Partial<LogisticsDraft>) => {
                  setLogisticsDrafts((prev) => ({
                    ...prev,
                    [order.id]: { ...draft, ...patch },
                  }));
                };

                return (
                  <div
                    key={order.id}
                    className={`bg-white rounded-xl border overflow-hidden ${
                      isFocused
                        ? 'border-[#0B1426] ring-2 ring-[#0B1426]/10'
                        : 'border-[#E2E8F0]'
                    }`}
                  >
                    {/* Header */}
                    <div className="px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-[12px] font-bold text-[#64748B] tabular-nums">
                            {order.orderNumber}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${STATUS_META[status].pillClass}`}
                          >
                            {STATUS_META[status].label}
                          </span>
                        </div>
                        <h3 className="text-[16px] font-bold text-[#0F172A] mt-0.5">
                          {order.vehicleTitle}{' '}
                          <span className="font-mono text-[12.5px] font-normal text-[#64748B]">
                            ({order.chassisCode || order.vehicleStockCode || 'No chassis'})
                          </span>
                        </h3>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => downloadRepOrderInvoicePdf({ order, settings, fxRates })}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0F172A] text-[12.5px] font-semibold cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Invoice PDF</span>
                        </button>
                        <button
                          type="button"
                          disabled={savingLogisticsId === order.id}
                          onClick={() => handleSaveLogistics(order)}
                          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#0B1426] hover:bg-[#1E293B] text-white text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          <span>
                            {savingLogisticsId === order.id ? 'Saving...' : 'Save Logistics'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Editable Logistics Fields + Papers Upload */}
                    <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
                      {/* Shipping & Vessel Form (7 cols) */}
                      <div className="lg:col-span-7 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                              Loading Port (Japan)
                            </label>
                            <select
                              value={draft.loadingPort}
                              onChange={(e) => updateDraft({ loadingPort: e.target.value })}
                              className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
                            >
                              {LOADING_PORTS.map((lp) => (
                                <option key={lp} value={lp}>
                                  {lp}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                              Destination Port
                            </label>
                            <input
                              type="text"
                              value={draft.destinationPortName}
                              onChange={(e) => updateDraft({ destinationPortName: e.target.value })}
                              placeholder="e.g. Southampton"
                              className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
                            />
                          </div>

                          <div>
                            <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                              Vessel / Ship Name
                            </label>
                            <input
                              type="text"
                              value={draft.vesselName}
                              onChange={(e) => updateDraft({ vesselName: e.target.value })}
                              placeholder="e.g. Morning Lily"
                              className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
                            />
                          </div>

                          <div>
                            <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                              Bill of Lading (B/L) No
                            </label>
                            <input
                              type="text"
                              value={draft.blNumber}
                              onChange={(e) => updateDraft({ blNumber: e.target.value })}
                              placeholder="e.g. HLCU-TYO-2026-881"
                              className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] font-mono text-[13px]"
                            />
                          </div>

                          <div>
                            <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                              ETD (Departure Date)
                            </label>
                            <input
                              type="date"
                              value={draft.etdDate}
                              onChange={(e) => updateDraft({ etdDate: e.target.value })}
                              className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[13px]"
                            />
                          </div>

                          <div>
                            <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                              ETA (Arrival Date)
                            </label>
                            <input
                              type="date"
                              value={draft.etaDate}
                              onChange={(e) => updateDraft({ etaDate: e.target.value })}
                              className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[13px]"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                            Shipping / Clearing Notes
                          </label>
                          <input
                            type="text"
                            value={draft.repNotes}
                            onChange={(e) => updateDraft({ repNotes: e.target.value })}
                            placeholder="DHL tracking number, surrender B/L note, clearing agent..."
                            className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
                          />
                        </div>
                      </div>

                      {/* Export Papers Upload Panel (5 cols) */}
                      <div className="lg:col-span-5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
                        <div className="text-[13px] font-bold text-[#0B1426]">
                          Export Papers &amp; Documents
                        </div>

                        {(
                          [
                            {
                              docType: 'commercial_invoice',
                              label: 'Commercial Invoice',
                              doc: papers.invoice,
                            },
                            {
                              docType: 'export_certificate',
                              label: 'Export Certificate',
                              doc: papers.exportCert,
                            },
                            {
                              docType: 'bill_of_lading',
                              label: 'Bill of Lading (B/L)',
                              doc: papers.billOfLading,
                            },
                          ] as const
                        ).map((slot) => {
                          const isUploading = uploadingKey === `${order.id}-${slot.docType}`;
                          return (
                            <div
                              key={slot.docType}
                              className="rounded-lg bg-white border border-[#E2E8F0] p-3 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="text-[13px] font-semibold text-[#0F172A]">
                                  {slot.label}
                                </div>
                                {slot.doc ? (
                                  <a
                                    href={slot.doc.fileUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#16A34A] hover:underline mt-0.5"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span className="truncate max-w-[150px]">
                                      {slot.doc.fileName || 'Uploaded'}
                                    </span>
                                    <ExternalLink className="w-3 h-3 shrink-0" />
                                  </a>
                                ) : (
                                  <div className="text-[12px] text-[#64748B]">Not uploaded yet</div>
                                )}
                              </div>

                              <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] hover:border-[#0B1426] text-[#0F172A] text-[12px] font-semibold cursor-pointer whitespace-nowrap shrink-0">
                                <Upload className="w-3.5 h-3.5" />
                                <span>
                                  {isUploading ? 'Uploading...' : slot.doc ? 'Replace' : 'Upload'}
                                </span>
                                <input
                                  type="file"
                                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                                  disabled={isUploading}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) handleUploadPaper(order, slot.docType, f);
                                    e.target.value = '';
                                  }}
                                  className="hidden"
                                />
                              </label>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* TAB 4: FULL EDITABLE CUSTOMER INFO & NOTES                          */}
      {/* =================================================================== */}
      {activeTab === 'details' && (
        <form onSubmit={handleSaveCustomerDetails} className="space-y-5">
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-[17px] font-bold text-[#0F172A]">Customer Information &amp; Notes</h2>
              <p className="text-[13px] text-[#64748B]">
                Keep contact details, consignee info, DHL courier address, VAT number, and buying preferences up to date.
              </p>
            </div>
            <button
              type="submit"
              disabled={savingDetails}
              className="h-10 px-5 rounded-lg bg-[#0B1426] hover:bg-[#1E293B] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {savingDetails ? 'Saving...' : 'Save Customer Details'}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Left Column: Contact & Account */}
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4">
              <div className="flex items-center gap-2 text-[14px] font-bold text-[#0B1426]">
                <User className="w-4 h-4 text-[#C8102E]" />
                <span>Contact &amp; Account</span>
              </div>

              <div>
                <span className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Buyer Type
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
                      onClick={() => setAccountType(opt.id)}
                      className={`h-9 rounded-lg text-[13px] font-semibold border cursor-pointer transition-colors ${
                        accountType === opt.id
                          ? 'bg-[#0B1426] text-white border-[#0B1426]'
                          : 'bg-[#F8FAFC] text-[#334155] border-[#CBD5E1] hover:border-[#0B1426]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                  />
                  <FieldError message={detailErrors.displayName} />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                    Company / Yard Name
                  </label>
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="e.g. Clarke Imports Ltd"
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                    WhatsApp Number *
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+44 7700 900123"
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                  />
                  <FieldError message={detailErrors.phone} />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                    Second / Office Phone
                  </label>
                  <input
                    type="text"
                    value={secondaryPhone}
                    onChange={(e) => setSecondaryPhone(e.target.value)}
                    placeholder="Optional"
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="buyer@example.com"
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                  />
                  <FieldError message={detailErrors.email} />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                    Preferred Currency
                  </label>
                  <select
                    value={preferredCurrency}
                    onChange={(e) => setPreferredCurrency(e.target.value as RepOrderCurrency)}
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13.5px] font-semibold"
                  >
                    {REP_ORDER_CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c} ({REP_CURRENCY_SYMBOLS[c].trim()})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Right Column: Business Details, Preferences & Notes */}
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4">
              <div className="flex items-center gap-2 text-[14px] font-bold text-[#0B1426]">
                <Building2 className="w-4 h-4 text-[#C8102E]" />
                <span>Business Info, Buying Habits &amp; Notes</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                    VAT / Tax Number
                  </label>
                  <input
                    type="text"
                    value={vatNumber}
                    onChange={(e) => setVatNumber(e.target.value)}
                    placeholder="Optional"
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                    Company Reg / ID No
                  </label>
                  <input
                    type="text"
                    value={companyRegNumber}
                    onChange={(e) => setCompanyRegNumber(e.target.value)}
                    placeholder="Optional"
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Payment Terms
                </label>
                <input
                  type="text"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  placeholder="e.g. 50% deposit, 50% before vessel arrival"
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Cars They Usually Buy
                </label>
                <input
                  type="text"
                  value={preferredCars}
                  onChange={(e) => setPreferredCars(e.target.value)}
                  placeholder="e.g. Toyota Prius, Honda Fit, Aqua, Grade 4+"
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Notes &amp; Reminders
                </label>
                <textarea
                  rows={3}
                  value={repNotes}
                  onChange={(e) => setRepNotes(e.target.value)}
                  placeholder="Anything important to remember about this customer..."
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-[13px]"
                />
              </div>
            </div>
          </div>

          {/* Full-width Shipping, Consignee & DHL Section */}
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4">
            <div className="flex items-center gap-2 text-[14px] font-bold text-[#0B1426]">
              <MapPin className="w-4 h-4 text-[#C8102E]" />
              <span>Shipping, Consignee &amp; Document Delivery</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Country
                </label>
                <input
                  type="text"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  City / Area
                </label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Birmingham"
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Default Port
                </label>
                <select
                  value={defaultPortId}
                  onChange={(e) => {
                    setDefaultPortId(e.target.value);
                    const p = getPortById(e.target.value);
                    if (p.country) setCountry(p.country);
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13.5px]"
                >
                  {GLOBAL_PORTS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}, {p.country}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Consignee Name (for B/L)
                </label>
                <input
                  type="text"
                  value={consigneeName}
                  onChange={(e) => setConsigneeName(e.target.value)}
                  placeholder="Full name or company on Bill of Lading"
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Notify Party / Clearing Agent
                </label>
                <input
                  type="text"
                  value={notifyParty}
                  onChange={(e) => setNotifyParty(e.target.value)}
                  placeholder="Same as consignee or clearing agent"
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Consignee Address
                </label>
                <textarea
                  rows={2}
                  value={consigneeAddress}
                  onChange={(e) => setConsigneeAddress(e.target.value)}
                  placeholder="Full street address, postcode, country..."
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-[13px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  DHL / Courier Address (for original papers)
                </label>
                <textarea
                  rows={2}
                  value={dhlAddress}
                  onChange={(e) => setDhlAddress(e.target.value)}
                  placeholder="Where to send original Export Certificate & B/L..."
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-[13px]"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={savingDetails}
                className="h-10 px-5 rounded-lg bg-[#0B1426] hover:bg-[#1E293B] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingDetails ? 'Saving...' : 'Save Customer Details'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* =================================================================== */}
      {/* CENTERED MODAL 1: + ADD CAR BOUGHT                                  */}
      {/* =================================================================== */}
      <CenteredModal
        open={addCarOpen}
        onClose={() => setAddCarOpen(false)}
        widthClass="max-w-2xl"
        title={`Add Car Bought — ${customer.displayName}`}
        subtitle="Automatically appears here and in your Orders tab for tracking payments, shipping and papers."
        footer={
          <>
            <button
              type="button"
              onClick={() => setAddCarOpen(false)}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155] text-[13px] font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="cust-page-add-car-form"
              disabled={savingCar || Boolean(carChassisDupMsg)}
              className="h-10 px-5 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingCar ? 'Saving Car...' : 'Save Car Bought'}
            </button>
          </>
        }
      >
        <form id="cust-page-add-car-form" onSubmit={handleSaveCarBought} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Make *</label>
              <input
                type="text"
                value={carMake}
                onChange={(e) => setCarMake(e.target.value)}
                placeholder="e.g. Toyota"
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
              <FieldError message={carErrors.make} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Model *
              </label>
              <input
                type="text"
                value={carModel}
                onChange={(e) => setCarModel(e.target.value)}
                placeholder="e.g. Prius"
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
              <FieldError message={carErrors.model} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Year *</label>
              <input
                type="number"
                min={1980}
                max={2030}
                value={carYear}
                onChange={(e) => setCarYear(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Chassis No * (Unique)
              </label>
              <input
                type="text"
                value={carChassis}
                onChange={(e) => {
                  setCarChassis(e.target.value.toUpperCase());
                  if (carChassisDupMsg) setCarChassisDupMsg('');
                }}
                onBlur={handleChassisBlur}
                placeholder="e.g. ZVW51-6012345"
                className={`w-full h-9 px-3 rounded-lg border font-mono text-[13px] ${
                  carChassisDupMsg ? 'border-[#C8102E] bg-red-50/40' : 'border-[#CBD5E1]'
                }`}
              />
              {carChassisDupMsg ? (
                <div className="mt-1 flex items-start gap-1.5 text-[12px] font-semibold text-[#C8102E]">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{carChassisDupMsg}</span>
                </div>
              ) : (
                <FieldError message={carErrors.chassis} />
              )}
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Colour</label>
              <input
                type="text"
                value={carColour}
                onChange={(e) => setCarColour(e.target.value)}
                placeholder="e.g. Pearl White"
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Mileage (km)
              </label>
              <input
                type="number"
                min={0}
                value={carMileage}
                onChange={(e) => setCarMileage(e.target.value)}
                placeholder="e.g. 48000"
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Supplier
              </label>
              <select
                value={carSupplier}
                onChange={(e) => setCarSupplier(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
              >
                {SUPPLIER_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Auction &amp; Lot
              </label>
              <input
                type="text"
                value={carAuctionLot}
                onChange={(e) => setCarAuctionLot(e.target.value)}
                placeholder="e.g. USS Tokyo #1204"
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-[#E2E8F0]">
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Currency
              </label>
              <select
                value={carCurrency}
                onChange={(e) => setCarCurrency(e.target.value as RepOrderCurrency)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px] font-semibold"
              >
                {REP_ORDER_CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c} ({REP_CURRENCY_SYMBOLS[c].trim()})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                C&amp;F Price ({REP_CURRENCY_SYMBOLS[carCurrency].trim()}) *
              </label>
              <input
                type="number"
                min={0}
                value={carCnfPrice}
                onChange={(e) => setCarCnfPrice(e.target.value)}
                placeholder="8500"
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
              <FieldError message={carErrors.cnf} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Paid So Far
              </label>
              <input
                type="number"
                min={0}
                value={carPaidNow}
                onChange={(e) => setCarPaidNow(e.target.value)}
                placeholder="0"
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Payment Due
              </label>
              <input
                type="date"
                value={carDueDate}
                onChange={(e) => setCarDueDate(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[12.5px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[#E2E8F0]">
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Loading Port
              </label>
              <select
                value={carLoadingPort}
                onChange={(e) => setCarLoadingPort(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
              >
                {LOADING_PORTS.map((lp) => (
                  <option key={lp} value={lp}>
                    {lp}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Destination Port
              </label>
              <select
                value={carDestPortId}
                onChange={(e) => setCarDestPortId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
              >
                {GLOBAL_PORTS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}, {p.country}
                  </option>
                ))}
                <option value="CUSTOM">Other / Custom Port...</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Status</label>
              <select
                value={carStatus}
                onChange={(e) => setCarStatus(e.target.value as RepOrderStatus)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
              >
                {REP_STATUS_ORDER.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_META[s].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {carDestPortId === 'CUSTOM' && (
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Custom Destination Port Name
              </label>
              <input
                type="text"
                value={carCustomPort}
                onChange={(e) => setCarCustomPort(e.target.value)}
                placeholder="e.g. Dublin Port"
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Vessel Name (Optional)
              </label>
              <input
                type="text"
                value={carVessel}
                onChange={(e) => setCarVessel(e.target.value)}
                placeholder="e.g. Morning Lily"
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                B/L Number (Optional)
              </label>
              <input
                type="text"
                value={carBlNumber}
                onChange={(e) => setCarBlNumber(e.target.value)}
                placeholder="e.g. HLCU-TYO-2026-881"
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] font-mono text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                ETD (Departure)
              </label>
              <input
                type="date"
                value={carEtdDate}
                onChange={(e) => setCarEtdDate(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[12.5px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                ETA (Arrival)
              </label>
              <input
                type="date"
                value={carEtaDate}
                onChange={(e) => setCarEtaDate(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[12.5px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#334155] mb-1">Notes</label>
            <input
              type="text"
              value={carNotes}
              onChange={(e) => setCarNotes(e.target.value)}
              placeholder="Optional notes on this car or shipment..."
              className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
            />
          </div>
        </form>
      </CenteredModal>

      {/* =================================================================== */}
      {/* CENTERED MODAL 2: + RECORD PAYMENT                                  */}
      {/* =================================================================== */}
      <CenteredModal
        open={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        widthClass="max-w-lg"
        title={`Record Payment — ${customer.displayName}`}
        subtitle="Log a bank transfer, cash deposit, or balance payment against any car."
        footer={
          <>
            <button
              type="button"
              onClick={() => setPaymentModalOpen(false)}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155] text-[13px] font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="cust-page-record-payment-form"
              disabled={savingPayment}
              className="h-10 px-5 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingPayment ? 'Saving...' : 'Save Payment'}
            </button>
          </>
        }
      >
        <form id="cust-page-record-payment-form" onSubmit={handleSavePayment} className="space-y-4">
          <div>
            <label className="block text-[12px] font-semibold text-[#334155] mb-1">
              Which Car *
            </label>
            <select
              value={paymentOrderId}
              onChange={(e) => {
                setPaymentOrderId(e.target.value);
                const m = customerOrders.find((c) => c.order.id === e.target.value);
                if (m && m.pricing.balance > 0) {
                  setPayAmount(String(m.pricing.balance));
                }
              }}
              className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13.5px]"
            >
              {customerOrders.map(({ order, pricing }) => (
                <option key={order.id} value={order.id}>
                  {order.vehicleTitle} ({order.orderNumber}) —{' '}
                  {pricing.balance > 0
                    ? `Due ${formatRepMoney(pricing.balance, pricing.currency)}`
                    : 'Paid'}
                </option>
              ))}
            </select>
          </div>

          {selectedPaymentOrderItem && (
            <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-3 flex items-center justify-between text-[12.5px] tabular-nums">
              <span className="text-[#475569]">
                Total:{' '}
                <strong className="text-[#0F172A]">
                  {formatRepMoney(
                    selectedPaymentOrderItem.pricing.cnf,
                    selectedPaymentOrderItem.pricing.currency
                  )}
                </strong>
              </span>
              <span className="text-[#16A34A] font-semibold">
                Paid:{' '}
                {formatRepMoney(
                  selectedPaymentOrderItem.pricing.paid,
                  selectedPaymentOrderItem.pricing.currency
                )}
              </span>
              <span className="text-[#C8102E] font-bold">
                Balance:{' '}
                {formatRepMoney(
                  selectedPaymentOrderItem.pricing.balance,
                  selectedPaymentOrderItem.pricing.currency
                )}
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Amount (
                {selectedPaymentOrderItem
                  ? REP_CURRENCY_SYMBOLS[selectedPaymentOrderItem.pricing.currency].trim()
                  : REP_CURRENCY_SYMBOLS[preferredCurrency].trim()}
                ) *
              </label>
              <input
                type="number"
                min={1}
                step="any"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                placeholder="e.g. 2500"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px] font-semibold"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Date *</label>
              <input
                type="date"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#334155] mb-1">
              Payment Method
            </label>
            <div className="grid grid-cols-3 gap-2">
              {PAYMENT_METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPayMethod(m)}
                  className={`h-9 rounded-lg text-[12.5px] font-semibold border cursor-pointer transition-colors ${
                    payMethod === m
                      ? 'bg-[#0B1426] text-white border-[#0B1426]'
                      : 'bg-[#F8FAFC] text-[#334155] border-[#CBD5E1] hover:border-[#0B1426]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#334155] mb-1">
              Reference / Note (Optional)
            </label>
            <input
              type="text"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              placeholder="e.g. TT Ref #8932 or Deposit 1"
              className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13.5px]"
            />
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#334155] mb-1">
              Bank Slip / Receipt (Optional)
            </label>
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              onChange={(e) => setPayProofFile(e.target.files?.[0] || null)}
              className="w-full text-[12.5px] text-[#475569] file:mr-3 file:h-9 file:px-3 file:rounded-lg file:border file:border-[#CBD5E1] file:bg-white file:text-[12.5px] file:font-semibold file:text-[#0F172A] file:cursor-pointer"
            />
          </div>

          {payError && <FieldError message={payError} />}
        </form>
      </CenteredModal>

      {/* =================================================================== */}
      {/* CENTERED MODAL 3: EDIT CAR DETAILS                                  */}
      {/* =================================================================== */}
      <CenteredModal
        open={Boolean(editCarOrder)}
        onClose={() => setEditCarOrder(null)}
        widthClass="max-w-lg"
        title={editCarOrder ? `Edit Car — ${editCarOrder.orderNumber}` : 'Edit Car'}
        subtitle="Update vehicle details, chassis, mileage, or auction reference."
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditCarOrder(null)}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155] text-[13px] font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="cust-page-edit-car-form"
              disabled={savingCarEdit}
              className="h-10 px-5 rounded-lg bg-[#0B1426] hover:bg-[#1E293B] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingCarEdit ? 'Saving...' : 'Save Car'}
            </button>
          </>
        }
      >
        <form id="cust-page-edit-car-form" onSubmit={handleSaveCarEdit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Make</label>
              <input
                type="text"
                value={carEditDraft.make}
                onChange={(e) => setCarEditDraft({ ...carEditDraft, make: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Model</label>
              <input
                type="text"
                value={carEditDraft.model}
                onChange={(e) => setCarEditDraft({ ...carEditDraft, model: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Year</label>
              <input
                type="number"
                value={carEditDraft.year}
                onChange={(e) => setCarEditDraft({ ...carEditDraft, year: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Chassis No
              </label>
              <input
                type="text"
                value={carEditDraft.chassisCode}
                onChange={(e) =>
                  setCarEditDraft({ ...carEditDraft, chassisCode: e.target.value.toUpperCase() })
                }
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] font-mono text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Colour</label>
              <input
                type="text"
                value={carEditDraft.colour}
                onChange={(e) => setCarEditDraft({ ...carEditDraft, colour: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Mileage (km)
              </label>
              <input
                type="number"
                value={carEditDraft.mileageKm}
                onChange={(e) => setCarEditDraft({ ...carEditDraft, mileageKm: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Supplier
              </label>
              <select
                value={carEditDraft.supplierName}
                onChange={(e) =>
                  setCarEditDraft({ ...carEditDraft, supplierName: e.target.value })
                }
                className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
              >
                {SUPPLIER_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#334155] mb-1">
              Auction &amp; Lot
            </label>
            <input
              type="text"
              value={carEditDraft.auctionAndLot}
              onChange={(e) => setCarEditDraft({ ...carEditDraft, auctionAndLot: e.target.value })}
              className="w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
            />
          </div>
        </form>
      </CenteredModal>

      {/* Click-to-Edit Financial Value Modal */}
      <EditFinancialValueModal
        open={financialModal.open}
        onClose={() => setFinancialModal((prev) => ({ ...prev, open: false }))}
        mode={financialModal.mode}
        initialOrder={financialModal.order}
        customer={customer}
        customerOrders={customerOrders.map((c) => c.order)}
        initialFocusField={financialModal.focusField}
        fxRates={fxRates}
        actorRole={role}
        actorUid={repUid}
        actorName={repName}
        onSaved={(msg) => onNotify(msg)}
      />
    </div>
  );
}
