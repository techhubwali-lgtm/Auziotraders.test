import {
  AlertTriangle,
  Anchor,
  ArrowRight,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  MessageCircle,
  PackageCheck,
  Pencil,
  Plus,
  Search,
  Ship,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { GLOBAL_PORTS, getPortById } from '../../data/ports';
import {
  REP_CURRENCY_SYMBOLS,
  REP_ORDER_CURRENCIES,
  REP_STATUS_ORDER,
  addSalesRepOrderPayment,
  bulkImportSalesRepOrders,
  checkGlobalChassisExists,
  convertRepMoney,
  createSalesRepCustomer,
  createSalesRepOrder,
  deriveRepStatusFromOrder,
  formatRepMoney,
  getOrderNativePricing,
  normalizeChassisKey,
  normalizeRepCurrency,
  permanentlyDeleteOrder,
  updateSalesRepOrder,
  uploadSalesRepOrderPaper,
  type BulkRepOrderImportRow,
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
import { downloadRepOrderInvoicePdf } from '../../utils/repOrderInvoicePdf';
import { CenteredModal, ConfirmModal, EmptyState, FieldError } from '../ui/DesignSystem';
import { EditFinancialValueModal } from './EditFinancialValueModal';

interface SalesRepOrdersTabProps {
  role: UserRole;
  isSuperAdmin: boolean;
  repUid: string;
  repName: string;
  repEmail: string;
  teamLeadUid?: string;
  fxRates: Record<string, number>;
  settings: CompanySettings;
  myCustomers: UserProfile[];
  myOrders: ExportOrder[];
  allOrders: ExportOrder[];
  documents: ExportDocument[];
  initialOpenOrderId?: string | null;
  onClearInitialOpenOrderId?: () => void;
  onNotify: (msg: string) => void;
}

type OrderFilterKey = 'all' | 'money_owed' | 'on_the_way' | 'delivered';

type ExcelMappingField =
  | 'customer'
  | 'make'
  | 'model'
  | 'year'
  | 'chassis'
  | 'supplier'
  | 'cnf'
  | 'currency'
  | 'paid'
  | 'port'
  | 'status';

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

const EXCEL_FIELDS: Array<{ key: ExcelMappingField; label: string; required?: boolean }> = [
  { key: 'customer', label: 'Customer', required: true },
  { key: 'make', label: 'Make', required: true },
  { key: 'model', label: 'Model', required: true },
  { key: 'year', label: 'Year' },
  { key: 'chassis', label: 'Chassis No', required: true },
  { key: 'supplier', label: 'Supplier' },
  { key: 'cnf', label: 'C&F Price', required: true },
  { key: 'currency', label: 'Currency' },
  { key: 'paid', label: 'Paid Amount' },
  { key: 'port', label: 'Destination Port' },
  { key: 'status', label: 'Status' },
];

function formatShortDayMonth(dateStr?: string): string {
  if (!dateStr) return '';
  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) return dateStr;
  return new Date(parsed).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
}

function daysFromToday(dateStr?: string): number | null {
  if (!dateStr) return null;
  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) return null;
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((parsed - startToday) / (1000 * 60 * 60 * 24));
}

function buildWhatsAppUrl(phone: string | undefined, message: string): string {
  const digits = (phone || '').replace(/[^\d]/g, '');
  if (digits) {
    return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
  }
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

function parseExcelStatus(raw?: string): RepOrderStatus {
  const v = (raw || '').trim().toLowerCase();
  if (v.includes('deliv') || v.includes('complete') || v.includes('done')) return 'delivered';
  if (v.includes('arriv')) return 'arrived';
  if (v.includes('ship') || v.includes('water') || v.includes('vessel')) return 'shipped';
  if (v.includes('purch') || v.includes('bought') || v.includes('yard')) return 'purchased';
  return 'booked';
}

function parseNumericCell(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  const cleaned = String(raw || '').replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function autoMapExcelHeader(headers: string[]): Record<ExcelMappingField, string> {
  const map: Record<ExcelMappingField, string> = {
    customer: '',
    make: '',
    model: '',
    year: '',
    chassis: '',
    supplier: '',
    cnf: '',
    currency: '',
    paid: '',
    port: '',
    status: '',
  };

  const matchers: Record<ExcelMappingField, RegExp[]> = {
    customer: [/customer/i, /buyer/i, /client/i, /dealer/i, /name/i],
    make: [/^make$/i, /brand/i, /car make/i],
    model: [/^model$/i, /car model/i, /vehicle/i],
    year: [/^year$/i, /yr/i, /model year/i],
    chassis: [/chassis/i, /vin/i, /frame/i],
    supplier: [/supplier/i, /vendor/i, /source/i],
    cnf: [/c&f/i, /cnf/i, /cif/i, /price/i, /total/i, /amount/i],
    currency: [/curr/i, /ccy/i],
    paid: [/paid/i, /deposit/i, /received/i],
    port: [/port/i, /dest/i],
    status: [/status/i, /stage/i],
  };

  for (const field of Object.keys(matchers) as ExcelMappingField[]) {
    for (const rx of matchers[field]) {
      const hit = headers.find((h) => rx.test(h.trim()));
      if (hit) {
        map[field] = hit;
        break;
      }
    }
  }
  return map;
}

export function SalesRepOrdersTab({
  role,
  isSuperAdmin,
  repUid,
  repName,
  repEmail,
  teamLeadUid,
  fxRates,
  settings,
  myCustomers,
  myOrders,
  allOrders,
  documents,
  initialOpenOrderId,
  onClearInitialOpenOrderId,
  onNotify,
}: SalesRepOrdersTabProps) {
  const [summaryCurrency, setSummaryCurrency] = useState<RepOrderCurrency>('GBP');
  const [filterKey, setFilterKey] = useState<OrderFilterKey>('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Centered modal states
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [focusPapersInModal, setFocusPapersInModal] = useState(false);
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [addPaymentOrderId, setAddPaymentOrderId] = useState<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExportOrder | null>(null);
  const [financialEditState, setFinancialEditState] = useState<{
    open: boolean;
    order: ExportOrder | null;
    focusField: 'cnf' | 'paid';
  }>({ open: false, order: null, focusField: 'cnf' });

  useEffect(() => {
    if (initialOpenOrderId) {
      setSelectedOrderId(initialOpenOrderId);
      setFocusPapersInModal(false);
      onClearInitialOpenOrderId?.();
    }
  }, [initialOpenOrderId, onClearInitialOpenOrderId]);

  // Build customer phone lookup
  const customerMap = useMemo(() => {
    const m = new Map<string, UserProfile>();
    for (const c of myCustomers) {
      m.set(c.uid, c);
    }
    return m;
  }, [myCustomers]);

  // Index documents per order for fast Papers Card & To do today lookups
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

  const getOrderDocs = (order: ExportOrder) => {
    const byId = docsByOrder.get(order.id);
    const byNo = docsByOrder.get(order.orderNumber);
    return {
      invoice: byId?.invoice || byNo?.invoice,
      exportCert: byId?.exportCert || byNo?.exportCert,
      billOfLading: byId?.billOfLading || byNo?.billOfLading,
    };
  };

  // Enrich orders with derived repStatus, native pricing, and helper labels
  const enrichedOrders = useMemo(() => {
    return myOrders
      .map((order) => {
        const status = deriveRepStatusFromOrder(order);
        const pricing = getOrderNativePricing(order, fxRates);
        const papers = getOrderDocs(order);
        const customerProfile =
          customerMap.get(order.customerId) ||
          myCustomers.find(
            (c) =>
              c.displayName.toLowerCase() === (order.customerName || '').toLowerCase() ||
              (c.companyName || '').toLowerCase() === (order.customerCompany || '').toLowerCase()
          );
        const buyerType: 'dealer' | 'customer' =
          order.buyerType || (customerProfile?.role === 'dealer' ? 'dealer' : 'customer');

        // Auto-calculated Next Step text
        let nextStep = 'In progress';
        let nextStepTone: 'red' | 'amber' | 'blue' | 'green' | 'slate' = 'slate';
        if (status === 'delivered' && pricing.balance <= 0) {
          nextStep = 'Done';
          nextStepTone = 'green';
        } else if (status === 'shipped' && !papers.billOfLading) {
          nextStep = 'Upload Bill of Lading';
          nextStepTone = 'amber';
        } else if (status === 'arrived') {
          nextStep = pricing.balance > 0
            ? `Collect ${formatRepMoney(pricing.balance, pricing.currency)} & book delivery`
            : 'Book delivery';
          nextStepTone = pricing.balance > 0 ? 'red' : 'blue';
        } else if (pricing.balance > 0) {
          const refDate = order.etaDate || order.paymentDueDate;
          const shortDate = formatShortDayMonth(refDate);
          nextStep = shortDate
            ? `Collect ${formatRepMoney(pricing.balance, pricing.currency)} before ${shortDate}`
            : `Collect ${formatRepMoney(pricing.balance, pricing.currency)}`;
          nextStepTone = 'red';
        } else if (status === 'booked') {
          nextStep = 'Confirm car purchase';
          nextStepTone = 'blue';
        } else if (status === 'purchased') {
          nextStep = 'Book vessel & shipping';
          nextStepTone = 'blue';
        } else if (status === 'shipped') {
          const etaShort = formatShortDayMonth(order.etaDate);
          nextStep = etaShort ? `Arrives ${etaShort}` : 'On the water';
          nextStepTone = 'blue';
        }

        return {
          order,
          status,
          pricing,
          papers,
          buyerType,
          customerPhone: customerProfile?.phone || '',
          nextStep,
          nextStepTone,
        };
      })
      .sort((a, b) => {
        const aTime = Date.parse(a.order.dealDate || '') || 0;
        const bTime = Date.parse(b.order.dealDate || '') || 0;
        if (bTime !== aTime) return bTime - aTime;
        return (b.order.orderNumber || '').localeCompare(a.order.orderNumber || '');
      });
  }, [myOrders, fxRates, docsByOrder, customerMap, myCustomers]);

  // ---------------------------------------------------------------------------
  // 4 Summary Cards Metrics
  // ---------------------------------------------------------------------------
  const summaryStats = useMemo(() => {
    const openItems = enrichedOrders.filter((e) => e.status !== 'delivered');
    const owedItems = openItems.filter((e) => e.pricing.balance > 0);
    const totalOwedInSummaryCurrency = owedItems.reduce((sum, item) => {
      return (
        sum +
        convertRepMoney(item.pricing.balance, item.pricing.currency, summaryCurrency, fxRates)
      );
    }, 0);

    const shippedItems = enrichedOrders.filter((e) => e.status === 'shipped');
    const upcomingArrivals = shippedItems
      .map((e) => ({ dateStr: e.order.etaDate, ms: Date.parse(e.order.etaDate || '') }))
      .filter((x) => !Number.isNaN(x.ms))
      .sort((a, b) => a.ms - b.ms);
    const nextArrivalLabel = upcomingArrivals[0]
      ? `Next arrival: ${formatShortDayMonth(upcomingArrivals[0].dateStr)}`
      : shippedItems.length > 0
        ? 'Add arrival dates'
        : 'No cars at sea';

    const deliveredCount = enrichedOrders.filter((e) => e.status === 'delivered').length;

    return {
      openCount: openItems.length,
      owedAmount: Math.round(totalOwedInSummaryCurrency),
      owedCarsCount: owedItems.length,
      shippedCount: shippedItems.length,
      nextArrivalLabel,
      deliveredCount,
    };
  }, [enrichedOrders, summaryCurrency, fxRates]);

  // ---------------------------------------------------------------------------
  // Automatic "To do today" Items (Max 5 Most Urgent)
  // ---------------------------------------------------------------------------
  interface TodoItem {
    id: string;
    priority: number;
    kind: 'collect' | 'upload_bl' | 'delivery';
    text: string;
    subtext: string;
    orderId: string;
    whatsappHref?: string;
  }

  const todoItems = useMemo<TodoItem[]>(() => {
    const list: TodoItem[] = [];

    for (const item of enrichedOrders) {
      const { order, status, pricing, papers, customerPhone } = item;

      // 1. Balance due > 0 and arrival/due date within 30 days (or past due)
      const arrivalDays = daysFromToday(order.etaDate);
      const dueDays = daysFromToday(order.paymentDueDate);
      const relevantDays = arrivalDays !== null ? arrivalDays : dueDays;
      const isUrgentPayment =
        pricing.balance > 0 &&
        status !== 'delivered' &&
        (relevantDays !== null ? relevantDays <= 30 : status === 'shipped' || status === 'arrived');

      if (isUrgentPayment) {
        const balanceFormatted = formatRepMoney(pricing.balance, pricing.currency);
        const dueLabel = order.etaDate
          ? `Arrival ${formatShortDayMonth(order.etaDate)}`
          : order.paymentDueDate
            ? `Due ${formatShortDayMonth(order.paymentDueDate)}`
            : 'Payment needed';
        const waMsg = `Hi ${order.customerName}, quick reminder from Auzio Traders regarding your ${order.vehicleTitle} (${order.orderNumber}, Chassis ${order.chassisCode || order.vehicleStockCode}). The remaining balance is ${balanceFormatted}${order.etaDate ? ` before arrival on ${formatShortDayMonth(order.etaDate)}` : ''}. Please share the transfer slip once sent. Thank you!`;

        list.push({
          id: `collect-${order.id}`,
          priority: relevantDays !== null && relevantDays <= 7 ? 1 : 2,
          kind: 'collect',
          text: `Collect ${balanceFormatted} from ${order.customerName}`,
          subtext: `${order.vehicleTitle} · ${dueLabel}`,
          orderId: order.id,
          whatsappHref: buildWhatsAppUrl(customerPhone, waMsg),
        });
      }

      // 2. Status is Shipped and Bill of Lading is missing
      if (status === 'shipped' && !papers.billOfLading) {
        list.push({
          id: `bl-${order.id}`,
          priority: 2,
          kind: 'upload_bl',
          text: `Upload Bill of Lading — ${order.vehicleTitle} (${order.orderNumber})`,
          subtext: `${order.customerName} · ${order.vesselName || 'Vessel on water'}`,
          orderId: order.id,
        });
      }

      // 3. Status is Arrived -> Book delivery
      if (status === 'arrived') {
        list.push({
          id: `deliv-${order.id}`,
          priority: 1,
          kind: 'delivery',
          text: `Book delivery for ${order.customerName}`,
          subtext: `${order.vehicleTitle} arrived at ${order.destinationPortName || 'destination port'}`,
          orderId: order.id,
        });
      }
    }

    return list.sort((a, b) => a.priority - b.priority).slice(0, 5);
  }, [enrichedOrders]);

  // ---------------------------------------------------------------------------
  // Filter Counts & Filtered Table Rows
  // ---------------------------------------------------------------------------
  const filterCounts = useMemo(() => {
    let moneyOwed = 0;
    let onTheWay = 0;
    let delivered = 0;
    for (const e of enrichedOrders) {
      if (e.pricing.balance > 0) moneyOwed++;
      if (e.status === 'delivered') delivered++;
      else onTheWay++;
    }
    return {
      all: enrichedOrders.length,
      money_owed: moneyOwed,
      on_the_way: onTheWay,
      delivered,
    };
  }, [enrichedOrders]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return enrichedOrders.filter((e) => {
      if (filterKey === 'money_owed' && e.pricing.balance <= 0) return false;
      if (filterKey === 'on_the_way' && e.status === 'delivered') return false;
      if (filterKey === 'delivered' && e.status !== 'delivered') return false;
      if (!q) return true;
      const hay = `${e.order.customerName} ${e.order.customerCompany} ${e.order.orderNumber} ${e.order.vehicleTitle} ${e.order.chassisCode || ''} ${e.order.destinationPortName || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [enrichedOrders, filterKey, searchTerm]);

  const activeOrderItem = useMemo(
    () => enrichedOrders.find((e) => e.order.id === selectedOrderId) || null,
    [enrichedOrders, selectedOrderId]
  );

  const addPaymentOrderItem = useMemo(
    () => enrichedOrders.find((e) => e.order.id === addPaymentOrderId) || null,
    [enrichedOrders, addPaymentOrderId]
  );

  // ===========================================================================
  // ORDER DETAIL MODAL INLINE EDIT STATE (Car Card & Shipping Card & Papers)
  // ===========================================================================
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [editingCar, setEditingCar] = useState(false);
  const [carDraft, setCarDraft] = useState({
    make: '',
    model: '',
    year: '',
    colour: '',
    mileageKm: '',
    chassisCode: '',
    supplierName: 'AA Japan',
    auctionAndLot: '',
  });
  const [savingCar, setSavingCar] = useState(false);

  const [editingShipping, setEditingShipping] = useState(false);
  const [shipDraft, setShipDraft] = useState({
    loadingPort: 'Yokohama',
    destinationPortName: '',
    vesselName: '',
    blNumber: '',
    etdDate: '',
    etaDate: '',
  });
  const [savingShip, setSavingShip] = useState(false);

  const [uploadingPaperType, setUploadingPaperType] = useState<string | null>(null);
  const invoiceInputRef = useRef<HTMLInputElement | null>(null);
  const exportCertInputRef = useRef<HTMLInputElement | null>(null);
  const blInputRef = useRef<HTMLInputElement | null>(null);

  const openOrderDetail = (orderId: string, focusPapers = false) => {
    setSelectedOrderId(orderId);
    setFocusPapersInModal(focusPapers);
    setEditingCar(false);
    setEditingShipping(false);
  };

  const handleStatusChange = async (newStatus: RepOrderStatus) => {
    if (!activeOrderItem) return;
    setUpdatingStatus(true);
    try {
      await updateSalesRepOrder({
        order: activeOrderItem.order,
        allOrders,
        updates: { repStatus: newStatus },
        actorRole: role,
        actorUid: repUid,
        actorName: repName,
      });
      onNotify(`Order ${activeOrderItem.order.orderNumber} marked as ${STATUS_META[newStatus].label}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const startEditCar = () => {
    if (!activeOrderItem) return;
    const o = activeOrderItem.order;
    const titleParts = (o.vehicleTitle || '').split(' ');
    const inferredYear = o.vehicleYear || (Number(titleParts[0]) > 1980 ? Number(titleParts[0]) : 2020);
    const inferredMake = o.vehicleMake || titleParts[1] || '';
    const inferredModel = o.vehicleModel || titleParts.slice(2).join(' ') || '';
    setCarDraft({
      make: inferredMake,
      model: inferredModel,
      year: String(inferredYear),
      colour: o.vehicleColour || '',
      mileageKm: o.vehicleMileageKm ? String(o.vehicleMileageKm) : '',
      chassisCode: o.chassisCode || o.vehicleStockCode || '',
      supplierName: o.supplierName || 'AA Japan',
      auctionAndLot: o.auctionAndLot || '',
    });
    setEditingCar(true);
  };

  const handleSaveCar = async () => {
    if (!activeOrderItem) return;
    setSavingCar(true);
    try {
      await updateSalesRepOrder({
        order: activeOrderItem.order,
        allOrders,
        updates: {
          vehicleMake: carDraft.make,
          vehicleModel: carDraft.model,
          vehicleYear: Number(carDraft.year) || new Date().getFullYear(),
          vehicleColour: carDraft.colour,
          vehicleMileageKm: Number(carDraft.mileageKm) || 0,
          chassisCode: carDraft.chassisCode,
          supplierName: carDraft.supplierName,
          auctionAndLot: carDraft.auctionAndLot,
        },
        actorRole: role,
        actorUid: repUid,
        actorName: repName,
      });
      setEditingCar(false);
      onNotify(`Saved car details for ${activeOrderItem.order.orderNumber}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save car details.');
    } finally {
      setSavingCar(false);
    }
  };

  const startEditShipping = () => {
    if (!activeOrderItem) return;
    const o = activeOrderItem.order;
    setShipDraft({
      loadingPort: o.loadingPort || 'Yokohama',
      destinationPortName: o.destinationPortName || '',
      vesselName: o.vesselName || '',
      blNumber: o.blNumber || '',
      etdDate: o.etdDate || '',
      etaDate: o.etaDate || '',
    });
    setEditingShipping(true);
  };

  const handleSaveShipping = async () => {
    if (!activeOrderItem) return;
    setSavingShip(true);
    try {
      await updateSalesRepOrder({
        order: activeOrderItem.order,
        allOrders,
        updates: {
          loadingPort: shipDraft.loadingPort,
          destinationPortName: shipDraft.destinationPortName,
          vesselName: shipDraft.vesselName,
          blNumber: shipDraft.blNumber,
          etdDate: shipDraft.etdDate,
          etaDate: shipDraft.etaDate,
        },
        actorRole: role,
        actorUid: repUid,
        actorName: repName,
      });
      setEditingShipping(false);
      onNotify(`Saved shipping details for ${activeOrderItem.order.orderNumber}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save shipping details.');
    } finally {
      setSavingShip(false);
    }
  };

  const handlePaperFileUpload = async (
    docType: 'commercial_invoice' | 'export_certificate' | 'bill_of_lading',
    file?: File | null
  ) => {
    if (!activeOrderItem || !file) return;
    setUploadingPaperType(docType);
    try {
      await uploadSalesRepOrderPaper({
        order: activeOrderItem.order,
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
      onNotify(`${label} uploaded and saved to Documents Vault.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not upload file.');
    } finally {
      setUploadingPaperType(null);
    }
  };

  // ===========================================================================
  // + NEW ORDER MODAL STATE
  // ===========================================================================
  const [noCustomerId, setNoCustomerId] = useState('');
  const [noInlineNewCustomer, setNoInlineNewCustomer] = useState(false);
  const [noQuickCustName, setNoQuickCustName] = useState('');
  const [noQuickCustPhone, setNoQuickCustPhone] = useState('');
  const [noQuickCustType, setNoQuickCustType] = useState<'dealer' | 'customer'>('dealer');
  const [noCurrency, setNoCurrency] = useState<RepOrderCurrency>('GBP');
  const [noMake, setNoMake] = useState('');
  const [noModel, setNoModel] = useState('');
  const [noYear, setNoYear] = useState(String(new Date().getFullYear() - 4));
  const [noColour, setNoColour] = useState('');
  const [noMileage, setNoMileage] = useState('');
  const [noChassis, setNoChassis] = useState('');
  const [noChassisDupMsg, setNoChassisDupMsg] = useState('');
  const [noSupplier, setNoSupplier] = useState('AA Japan');
  const [noAuctionLot, setNoAuctionLot] = useState('');
  const [noCnfPrice, setNoCnfPrice] = useState('');
  const [noInitialPaid, setNoInitialPaid] = useState('');
  const [noDueDate, setNoDueDate] = useState('');
  const [noLoadingPort, setNoLoadingPort] = useState('Yokohama');
  const [noDestPortId, setNoDestPortId] = useState('southampton-uk');
  const [noCustomDestPort, setNoCustomDestPort] = useState('');
  const [noStatus, setNoStatus] = useState<RepOrderStatus>('booked');
  const [noVesselName, setNoVesselName] = useState('');
  const [noBlNumber, setNoBlNumber] = useState('');
  const [noEtdDate, setNoEtdDate] = useState('');
  const [noEtaDate, setNoEtaDate] = useState('');
  const [noNotes, setNoNotes] = useState('');
  const [noErrors, setNoErrors] = useState<Record<string, string>>({});
  const [savingNewOrder, setSavingNewOrder] = useState(false);

  const openNewOrderModal = () => {
    setNoCustomerId(myCustomers[0]?.uid || '');
    setNoInlineNewCustomer(myCustomers.length === 0);
    setNoQuickCustName('');
    setNoQuickCustPhone('');
    setNoQuickCustType('dealer');
    setNoCurrency(summaryCurrency);
    setNoMake('');
    setNoModel('');
    setNoYear(String(new Date().getFullYear() - 4));
    setNoColour('');
    setNoMileage('');
    setNoChassis('');
    setNoChassisDupMsg('');
    setNoSupplier('AA Japan');
    setNoAuctionLot('');
    setNoCnfPrice('');
    setNoInitialPaid('');
    setNoDueDate('');
    setNoLoadingPort('Yokohama');
    setNoDestPortId(myCustomers[0]?.defaultPortId || 'southampton-uk');
    setNoCustomDestPort('');
    setNoStatus('booked');
    setNoVesselName('');
    setNoBlNumber('');
    setNoEtdDate('');
    setNoEtaDate('');
    setNoNotes('');
    setNoErrors({});
    setNewOrderOpen(true);
  };

  const handleCheckNewChassisBlur = async () => {
    const clean = noChassis.trim();
    if (!clean) {
      setNoChassisDupMsg('');
      return;
    }
    const res = await checkGlobalChassisExists(clean, allOrders);
    if (res.exists) {
      setNoChassisDupMsg(
        `Duplicate blocked: Chassis "${clean.toUpperCase()}" already exists on ${res.existingOrderNumber || 'another order'}.`
      );
    } else {
      setNoChassisDupMsg('');
    }
  };

  const handleSubmitNewOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};

    if (noInlineNewCustomer) {
      if (noQuickCustName.trim().length < 2) errs.customer = 'Enter the customer or dealer name.';
      if (noQuickCustPhone.trim().length < 6) errs.quickPhone = 'Enter WhatsApp or phone number.';
    } else if (!noCustomerId) {
      errs.customer = 'Select a customer or add a new one.';
    }

    if (noMake.trim().length < 2) errs.make = 'Enter the car make (e.g. Toyota).';
    if (noModel.trim().length < 1) errs.model = 'Enter the car model (e.g. Prius).';
    if (!normalizeChassisKey(noChassis)) errs.chassis = 'Enter the Chassis Number.';
    if (!(Number(noCnfPrice) > 0)) errs.cnf = 'Enter the C&F price.';

    setNoErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSavingNewOrder(true);
    try {
      const dupCheck = await checkGlobalChassisExists(noChassis, allOrders);
      if (dupCheck.exists) {
        const msg = `Duplicate blocked: Chassis "${noChassis.trim().toUpperCase()}" already exists on ${dupCheck.existingOrderNumber || 'another order'}.`;
        setNoChassisDupMsg(msg);
        setNoErrors({ chassis: msg });
        setSavingNewOrder(false);
        return;
      }

      const selectedPort =
        noDestPortId === 'CUSTOM' ? null : getPortById(noDestPortId);
      const destPortName =
        noDestPortId === 'CUSTOM'
          ? noCustomDestPort.trim() || 'Custom Port'
          : selectedPort?.name || 'Southampton';
      const destCountry = selectedPort?.country || 'United Kingdom';

      let customerId = noCustomerId;
      let customerName = '';
      let customerCompany = '';
      let buyerType: 'dealer' | 'customer' = 'dealer';

      if (noInlineNewCustomer) {
        const digits = noQuickCustPhone.replace(/[^\d]/g, '') || Date.now().toString();
        customerId = await createSalesRepCustomer({
          displayName: noQuickCustName.trim(),
          companyName: noQuickCustName.trim(),
          email: `wa-${digits.slice(-10)}@client.auziotraders.local`,
          phone: noQuickCustPhone.trim(),
          country: destCountry,
          defaultPortId: selectedPort?.id || 'southampton-uk',
          repNotes: 'Added during order creation',
          accountType: noQuickCustType,
          repUid,
          repName,
          repEmail,
          teamLeadUid,
          actorRole: role,
        });
        customerName = noQuickCustName.trim();
        customerCompany = noQuickCustName.trim();
        buyerType = noQuickCustType;
      } else {
        const found = myCustomers.find((c) => c.uid === noCustomerId);
        customerName = found?.displayName || 'Customer';
        customerCompany = found?.companyName || customerName;
        buyerType = found?.role === 'dealer' ? 'dealer' : 'customer';
      }

      const created = await createSalesRepOrder({
        existingOrders: allOrders,
        customerId,
        customerName,
        customerCompany,
        buyerType,
        orderCurrency: noCurrency,
        make: noMake,
        model: noModel,
        year: Number(noYear) || new Date().getFullYear(),
        colour: noColour,
        mileageKm: Number(noMileage) || 0,
        chassisCode: noChassis,
        supplierName: noSupplier,
        auctionAndLot: noAuctionLot,
        cnfPriceNative: Number(noCnfPrice) || 0,
        initialPaidNative: Number(noInitialPaid) || 0,
        paymentDueDate: noDueDate,
        loadingPort: noLoadingPort,
        destinationPortId: selectedPort?.id || 'custom-port',
        destinationPortName: destPortName,
        destinationCountry: destCountry,
        repStatus: noStatus,
        vesselName: noVesselName,
        blNumber: noBlNumber,
        etdDate: noEtdDate,
        etaDate: noEtaDate,
        repNotes: noNotes,
        fxRates,
        repUid,
        repName,
        teamLeadUid,
        actorRole: role,
      });

      onNotify(`Order ${created.orderNumber} created for ${customerName}.`);
      setNewOrderOpen(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save order.');
    } finally {
      setSavingNewOrder(false);
    }
  };

  // ===========================================================================
  // + ADD PAYMENT MODAL STATE
  // ===========================================================================
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<RepPaymentMethod>('Bank transfer');
  const [payRef, setPayRef] = useState('');
  const [payProofFile, setPayProofFile] = useState<File | null>(null);
  const [payError, setPayError] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);

  const openAddPaymentModal = (orderId: string) => {
    const item = enrichedOrders.find((e) => e.order.id === orderId);
    setAddPaymentOrderId(orderId);
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayAmount(item && item.pricing.balance > 0 ? String(item.pricing.balance) : '');
    setPayMethod('Bank transfer');
    setPayRef('');
    setPayProofFile(null);
    setPayError('');
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addPaymentOrderItem) return;
    const amt = Number(payAmount);
    if (!(amt > 0)) {
      setPayError('Please enter a payment amount greater than 0.');
      return;
    }
    setPayError('');
    setSavingPayment(true);
    try {
      await addSalesRepOrderPayment({
        order: addPaymentOrderItem.order,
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
        `Recorded ${formatRepMoney(amt, addPaymentOrderItem.pricing.currency)} payment on ${addPaymentOrderItem.order.orderNumber}.`
      );
      setAddPaymentOrderId(null);
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Could not record payment.');
    } finally {
      setSavingPayment(false);
    }
  };

  // ===========================================================================
  // IMPORT FROM EXCEL 3-STEP WIZARD STATE
  // ===========================================================================
  const [impStep, setImpStep] = useState<1 | 2 | 3>(1);
  const [impFileName, setImpFileName] = useState('');
  const [impHeaders, setImpHeaders] = useState<string[]>([]);
  const [impRawRows, setImpRawRows] = useState<Record<string, unknown>[]>([]);
  const [impMapping, setImpMapping] = useState<Record<ExcelMappingField, string>>({
    customer: '',
    make: '',
    model: '',
    year: '',
    chassis: '',
    supplier: '',
    cnf: '',
    currency: '',
    paid: '',
    port: '',
    status: '',
  });
  const [impPreviewRows, setImpPreviewRows] = useState<
    Array<{
      rowIndex: number;
      data: BulkRepOrderImportRow;
      status: 'ready' | 'duplicate' | 'invalid';
      reason?: string;
    }>
  >([]);
  const [impCheckingPreview, setImpCheckingPreview] = useState(false);
  const [impImporting, setImpImporting] = useState(false);
  const [impError, setImpError] = useState('');
  const excelFileInputRef = useRef<HTMLInputElement | null>(null);

  const openImportModal = () => {
    setImpStep(1);
    setImpFileName('');
    setImpHeaders([]);
    setImpRawRows([]);
    setImpPreviewRows([]);
    setImpError('');
    setImportModalOpen(true);
  };

  const handleDownloadSampleTemplate = () => {
    const sampleData = [
      {
        Customer: 'London Auto Imports',
        Make: 'Toyota',
        Model: 'Prius',
        Year: 2020,
        'Chassis No': 'ZVW51-6012345',
        Supplier: 'AA Japan',
        'C&F Price': 8500,
        Currency: 'GBP',
        'Paid Amount': 2500,
        'Destination Port': 'Southampton',
        Status: 'Shipped',
      },
      {
        Customer: 'Midlands Motor Group',
        Make: 'Honda',
        Model: 'Fit Hybrid',
        Year: 2021,
        'Chassis No': 'GR3-1045678',
        Supplier: 'Apex Traders',
        'C&F Price': 7200,
        Currency: 'GBP',
        'Paid Amount': 7200,
        'Destination Port': 'Bristol',
        Status: 'Purchased',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Orders');
    XLSX.writeFile(wb, 'Auzio-Sales-Orders-Template.xlsx');
  };

  const handleExcelFileSelected = async (file?: File | null) => {
    if (!file) return;
    setImpError('');
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheet = workbook.SheetNames[0];
      if (!firstSheet) {
        setImpError('The selected file has no sheets.');
        return;
      }
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[firstSheet], {
        defval: '',
      });
      if (rows.length === 0) {
        setImpError('The spreadsheet is empty. Add at least one order row and try again.');
        return;
      }
      const headers = Object.keys(rows[0] || {});
      setImpFileName(file.name);
      setImpHeaders(headers);
      setImpRawRows(rows.slice(0, 300));
      setImpMapping(autoMapExcelHeader(headers));
      setImpStep(2);
    } catch {
      setImpError('Could not read that file. Please upload a valid .xlsx or .csv spreadsheet.');
    }
  };

  const handleBuildImportPreview = async () => {
    if (!impMapping.customer || !impMapping.make || !impMapping.chassis || !impMapping.cnf) {
      setImpError('Please map at least Customer, Make, Chassis No, and C&F Price.');
      return;
    }
    setImpError('');
    setImpCheckingPreview(true);

    try {
      const seenInFile = new Set<string>();
      const preview: Array<{
        rowIndex: number;
        data: BulkRepOrderImportRow;
        status: 'ready' | 'duplicate' | 'invalid';
        reason?: string;
      }> = [];

      for (let i = 0; i < impRawRows.length; i++) {
        const raw = impRawRows[i];
        const customerName = String(raw[impMapping.customer] ?? '').trim();
        const make = String(raw[impMapping.make] ?? '').trim();
        const model = impMapping.model ? String(raw[impMapping.model] ?? '').trim() : '';
        const year = impMapping.year
          ? parseNumericCell(raw[impMapping.year]) || new Date().getFullYear()
          : new Date().getFullYear();
        const chassisCode = String(raw[impMapping.chassis] ?? '')
          .trim()
          .toUpperCase();
        const supplierName = impMapping.supplier
          ? String(raw[impMapping.supplier] ?? '').trim() || 'AA Japan'
          : 'AA Japan';
        const cnfPriceNative = parseNumericCell(raw[impMapping.cnf]);
        const currency = impMapping.currency
          ? normalizeRepCurrency(String(raw[impMapping.currency] ?? ''))
          : summaryCurrency;
        const paidAmountNative = impMapping.paid ? parseNumericCell(raw[impMapping.paid]) : 0;
        const destinationPortName = impMapping.port
          ? String(raw[impMapping.port] ?? '').trim() || 'Southampton'
          : 'Southampton';
        const repStatus = impMapping.status
          ? parseExcelStatus(String(raw[impMapping.status] ?? ''))
          : 'booked';

        const matchedCust = myCustomers.find(
          (c) =>
            c.displayName.toLowerCase() === customerName.toLowerCase() ||
            (c.companyName || '').toLowerCase() === customerName.toLowerCase()
        );

        const rowData: BulkRepOrderImportRow = {
          customerName,
          customerId: matchedCust?.uid || '',
          customerCompany: matchedCust?.companyName || customerName,
          buyerType: matchedCust?.role === 'customer' ? 'customer' : 'dealer',
          make,
          model,
          year,
          chassisCode,
          supplierName,
          cnfPriceNative,
          currency,
          paidAmountNative,
          destinationPortName,
          repStatus,
        };

        const key = normalizeChassisKey(chassisCode);
        if (!customerName || !make || !key || cnfPriceNative <= 0) {
          preview.push({
            rowIndex: i + 2,
            data: rowData,
            status: 'invalid',
            reason: !key
              ? 'Missing Chassis No'
              : !customerName
                ? 'Missing Customer'
                : !make
                  ? 'Missing Make'
                  : 'C&F Price must be > 0',
          });
          continue;
        }

        if (seenInFile.has(key)) {
          preview.push({
            rowIndex: i + 2,
            data: rowData,
            status: 'duplicate',
            reason: 'Duplicate chassis in this file',
          });
          continue;
        }

        const existsGlobal = await checkGlobalChassisExists(chassisCode, allOrders);
        if (existsGlobal.exists) {
          preview.push({
            rowIndex: i + 2,
            data: rowData,
            status: 'duplicate',
            reason: `Already on ${existsGlobal.existingOrderNumber || 'existing order'}`,
          });
          continue;
        }

        seenInFile.add(key);
        preview.push({
          rowIndex: i + 2,
          data: rowData,
          status: 'ready',
        });
      }

      setImpPreviewRows(preview);
      setImpStep(3);
    } finally {
      setImpCheckingPreview(false);
    }
  };

  const handleConfirmExcelImport = async () => {
    const validRows = impPreviewRows.filter((r) => r.status === 'ready').map((r) => r.data);
    if (validRows.length === 0) {
      setImpError('There are no valid new rows to import.');
      return;
    }
    setImpImporting(true);
    try {
      const res = await bulkImportSalesRepOrders({
        rows: validRows,
        existingOrders: allOrders,
        fxRates,
        repUid,
        repName,
        teamLeadUid,
        actorRole: role,
      });
      onNotify(
        `Imported ${res.importedCount} order${res.importedCount === 1 ? '' : 's'} from Excel${res.skippedDuplicates > 0 ? ` (${res.skippedDuplicates} skipped)` : ''}.`
      );
      setImportModalOpen(false);
    } catch (err) {
      setImpError(err instanceof Error ? err.message : 'Import failed. Please try again.');
    } finally {
      setImpImporting(false);
    }
  };

  // Super Admin-only permanent delete handler
  const handleSuperAdminDeleteOrder = async () => {
    if (!deleteTarget || !isSuperAdmin) return;
    try {
      await permanentlyDeleteOrder({
        order: deleteTarget,
        actorRole: role,
        actorName: repName,
      });
      if (selectedOrderId === deleteTarget.id) setSelectedOrderId(null);
      onNotify(`Deleted order ${deleteTarget.orderNumber}.`);
      setDeleteTarget(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete order.');
    }
  };

  const readyImportCount = impPreviewRows.filter((r) => r.status === 'ready').length;
  const dupImportCount = impPreviewRows.filter((r) => r.status === 'duplicate').length;

  return (
    <div className="space-y-5">
      {/* =================================================================== */}
      {/* TOP HEADER ROW                                                      */}
      {/* =================================================================== */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white rounded-xl border border-[#E2E8F0] p-5">
        <div>
          <h2 className="text-[22px] font-bold text-[#0B1426] leading-tight">Orders</h2>
          <p className="text-[14px] text-[#64748B] mt-0.5">
            Every car your customers bought, with payments, shipping and papers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Summary Display Currency Selector */}
          <div className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC]">
            <span className="text-[12px] font-medium text-[#64748B]">Totals in</span>
            <select
              aria-label="Summary display currency"
              value={summaryCurrency}
              onChange={(e) => setSummaryCurrency(e.target.value as RepOrderCurrency)}
              className="bg-transparent text-[13px] font-bold text-[#0B1426] focus:outline-none cursor-pointer"
            >
              {REP_ORDER_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c} ({REP_CURRENCY_SYMBOLS[c].trim()})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={openImportModal}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0B1426] text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#15803D]" strokeWidth={1.75} />
            <span>Import from Excel</span>
          </button>

          <button
            type="button"
            onClick={openNewOrderModal}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold shadow-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" strokeWidth={2.25} />
            <span>New Order</span>
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* 4 SUMMARY CARDS                                                     */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#475569]">Open orders</span>
            <Car className="w-4 h-4 text-[#0B1426]" strokeWidth={1.75} />
          </div>
          <div className="text-[30px] font-bold text-[#0F172A] mt-2 leading-none tabular-nums">
            {summaryStats.openCount}
          </div>
          <p className="text-[13px] text-[#64748B] mt-2">Not yet delivered</p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#475569]">Money to collect</span>
            <CreditCard className="w-4 h-4 text-[#C8102E]" strokeWidth={1.75} />
          </div>
          <div className="text-[30px] font-bold text-[#C8102E] mt-2 leading-none tabular-nums">
            {formatRepMoney(summaryStats.owedAmount, summaryCurrency)}
          </div>
          <p className="text-[13px] text-[#64748B] mt-2 tabular-nums">
            From {summaryStats.owedCarsCount} {summaryStats.owedCarsCount === 1 ? 'car' : 'cars'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#475569]">On the ship</span>
            <Ship className="w-4 h-4 text-[#2563EB]" strokeWidth={1.75} />
          </div>
          <div className="text-[30px] font-bold text-[#0F172A] mt-2 leading-none tabular-nums">
            {summaryStats.shippedCount}
          </div>
          <p className="text-[13px] text-[#64748B] mt-2 truncate">{summaryStats.nextArrivalLabel}</p>
        </div>

        <div className="bg-white rounded-xl border border-[#E2E8F0] p-5">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-semibold text-[#475569]">Delivered</span>
            <PackageCheck className="w-4 h-4 text-[#16A34A]" strokeWidth={1.75} />
          </div>
          <div className="text-[30px] font-bold text-[#0F172A] mt-2 leading-none tabular-nums">
            {summaryStats.deliveredCount}
          </div>
          <p className="text-[13px] text-[#64748B] mt-2">Completed handovers</p>
        </div>
      </div>

      {/* =================================================================== */}
      {/* AUTOMATIC 'TO DO TODAY' BOX                                         */}
      {/* =================================================================== */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
        <div className="px-5 py-3.5 bg-[#0B1426] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ClipboardCheck className="w-4 h-4 text-[#F87171]" strokeWidth={2} />
            <h3 className="text-[14px] font-semibold">To do today</h3>
          </div>
          <span className="text-[12px] text-[#CBD5E1] font-medium">
            {todoItems.length === 0
              ? 'All caught up'
              : `${todoItems.length} urgent ${todoItems.length === 1 ? 'item' : 'items'}`}
          </span>
        </div>

        {todoItems.length === 0 ? (
          <div className="px-5 py-4 flex items-center gap-2.5 text-[13px] text-[#475569]">
            <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
            <span>
              No urgent collections, missing Bills of Lading, or pending deliveries today.
            </span>
          </div>
        ) : (
          <div className="divide-y divide-[#F1F5F9]">
            {todoItems.map((todo) => (
              <div
                key={todo.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F8FAFC] transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={`mt-1.5 w-2.5 h-2.5 rounded-full shrink-0 ${
                      todo.kind === 'collect'
                        ? 'bg-[#C8102E]'
                        : todo.kind === 'upload_bl'
                          ? 'bg-[#D97706]'
                          : 'bg-[#2563EB]'
                    }`}
                  />
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[#0F172A] truncate">
                      {todo.text}
                    </p>
                    <p className="text-[12px] text-[#64748B] truncate">{todo.subtext}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {todo.kind === 'collect' && todo.whatsappHref && (
                    <a
                      href={todo.whatsappHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-[13px] font-semibold transition-colors whitespace-nowrap"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>WhatsApp</span>
                    </a>
                  )}
                  {todo.kind === 'upload_bl' && (
                    <button
                      type="button"
                      onClick={() => openOrderDetail(todo.orderId, true)}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#0B1426] hover:bg-[#1E293B] text-white text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload</span>
                    </button>
                  )}
                  {todo.kind === 'delivery' && (
                    <button
                      type="button"
                      onClick={() => openOrderDetail(todo.orderId, false)}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#0B1426] text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>Open</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* FILTERS, SEARCH & ORDERS TABLE (1 ROW = 1 CAR)                      */}
      {/* =================================================================== */}
      <div className="bg-white rounded-xl border border-[#E2E8F0] overflow-hidden">
        {/* Filter Bar & Search */}
        <div className="p-4 border-b border-[#E2E8F0] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'all', label: 'All', count: filterCounts.all },
                { key: 'money_owed', label: 'Money owed', count: filterCounts.money_owed },
                { key: 'on_the_way', label: 'On the way', count: filterCounts.on_the_way },
                { key: 'delivered', label: 'Delivered', count: filterCounts.delivered },
              ] as const
            ).map((f) => {
              const active = filterKey === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setFilterKey(f.key)}
                  className={`h-9 px-3.5 rounded-lg text-[13px] font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0B1426] text-white'
                      : 'bg-[#F1F5F9] text-[#334155] hover:bg-[#E2E8F0]'
                  }`}
                >
                  <span>{f.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[11px] font-bold tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-white text-[#475569]'
                    }`}
                  >
                    {f.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full lg:w-80">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Customer name, Chassis number, or Car"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#0B1426]"
            />
          </div>
        </div>

        {/* Orders Table */}
        {filteredRows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Car className="w-6 h-6" />}
              title={
                enrichedOrders.length === 0
                  ? 'No orders yet'
                  : 'No orders match your filter'
              }
              description={
                enrichedOrders.length === 0
                  ? 'Add your first customer order or import your existing Excel spreadsheet to get started.'
                  : 'Try switching the filter pill or clearing your search.'
              }
              actionLabel={enrichedOrders.length === 0 ? '+ New Order' : undefined}
              onAction={enrichedOrders.length === 0 ? openNewOrderModal : undefined}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[920px]">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[12px] font-semibold text-[#475569] uppercase tracking-wider">
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Car</th>
                  <th className="py-3 px-4">Port</th>
                  <th className="py-3 px-4">Payment</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Next step</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-[13px]">
                {filteredRows.map(({ order, status, pricing, buyerType, nextStep, nextStepTone }) => {
                  const pct =
                    pricing.cnf > 0
                      ? Math.min(100, Math.round((pricing.paid / pricing.cnf) * 100))
                      : 100;
                  const fullyPaid = pricing.balance <= 0;
                  const stMeta = STATUS_META[status];

                  return (
                    <tr
                      key={order.id}
                      onClick={() => openOrderDetail(order.id)}
                      className="hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                    >
                      {/* Customer */}
                      <td className="py-3.5 px-4 align-top">
                        <div className="font-bold text-[#0F172A] leading-snug">
                          {order.customerName}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-[11px] font-semibold text-[#475569]">
                            {order.orderNumber}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                              buyerType === 'dealer'
                                ? 'bg-[#0B1426]/10 text-[#0B1426]'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {buyerType === 'dealer' ? 'Dealer' : 'Retail buyer'}
                          </span>
                        </div>
                      </td>

                      {/* Car */}
                      <td className="py-3.5 px-4 align-top">
                        <div className="font-semibold text-[#0F172A] leading-snug">
                          {order.vehicleTitle}
                        </div>
                        <div className="mt-1 font-mono text-[12px] text-[#64748B]">
                          {order.chassisCode || order.vehicleStockCode || '—'}
                        </div>
                      </td>

                      {/* Port */}
                      <td className="py-3.5 px-4 align-top text-[#334155] font-medium">
                        {order.destinationPortName || '—'}
                      </td>

                      {/* Payment (Click-to-Edit) */}
                      <td
                        className="py-3.5 px-4 align-top min-w-[190px]"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFinancialEditState({
                            open: true,
                            order,
                            focusField: 'cnf',
                          });
                        }}
                      >
                        <div
                          title="Click to edit C&F price or paid amount"
                          className="group rounded-lg p-1.5 -m-1.5 hover:bg-slate-100/90 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-1.5 text-[13px] font-semibold text-[#0F172A] tabular-nums">
                            <span>
                              {formatRepMoney(pricing.paid, pricing.currency)}{' '}
                              <span className="font-normal text-[#64748B]">of</span>{' '}
                              {formatRepMoney(pricing.cnf, pricing.currency)}
                            </span>
                            <Pencil className="w-3 h-3 shrink-0 text-[#94A3B8] group-hover:text-[#0B1426] transition-colors" />
                          </div>
                          <div className="mt-1.5 h-2 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                fullyPaid ? 'bg-[#16A34A]' : 'bg-[#C8102E]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4 align-top">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[12px] font-semibold whitespace-nowrap ${stMeta.pillClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${stMeta.dotClass}`} />
                          {stMeta.label}
                        </span>
                      </td>

                      {/* Next step */}
                      <td className="py-3.5 px-4 align-top">
                        <span
                          className={`text-[13px] font-medium ${
                            nextStepTone === 'red'
                              ? 'text-[#C8102E] font-semibold'
                              : nextStepTone === 'amber'
                                ? 'text-[#B45309] font-semibold'
                                : nextStepTone === 'green'
                                  ? 'text-[#15803D] font-semibold'
                                  : 'text-[#334155]'
                          }`}
                        >
                          {nextStep}
                        </span>
                      </td>

                      {/* Action */}
                      <td
                        className="py-3.5 px-4 align-top text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openOrderDetail(order.id)}
                            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#0B1426] hover:text-white hover:border-[#0B1426] text-[#0B1426] text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <span>Open</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>

                          {isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(order)}
                              title="Delete order (Super Admin only)"
                              className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* CENTERED MODAL 1: ORDER DETAIL (max-w-3xl)                          */}
      {/* =================================================================== */}
      <CenteredModal
        open={Boolean(activeOrderItem)}
        onClose={() => setSelectedOrderId(null)}
        title={activeOrderItem ? activeOrderItem.order.vehicleTitle : 'Order Details'}
        subtitle={
          activeOrderItem
            ? `${activeOrderItem.order.orderNumber} · ${activeOrderItem.order.customerName} · ${activeOrderItem.buyerType === 'dealer' ? 'Dealer' : 'Retail buyer'}`
            : ''
        }
        widthClass="max-w-3xl"
        footer={
          activeOrderItem && (
            <div className="w-full flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155] text-[13px] font-semibold transition-colors cursor-pointer"
              >
                Close
              </button>

              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href={buildWhatsAppUrl(
                    activeOrderItem.customerPhone,
                    `Hi ${activeOrderItem.order.customerName}, update from Auzio Traders on your ${activeOrderItem.order.vehicleTitle} (${activeOrderItem.order.orderNumber}, Chassis ${activeOrderItem.order.chassisCode || activeOrderItem.order.vehicleStockCode}): Status is currently ${STATUS_META[activeOrderItem.status].label}.${activeOrderItem.order.vesselName ? ` Ship: ${activeOrderItem.order.vesselName}.` : ''}${activeOrderItem.order.etaDate ? ` Est. arrival: ${formatShortDayMonth(activeOrderItem.order.etaDate)}.` : ''} Paid ${formatRepMoney(activeOrderItem.pricing.paid, activeOrderItem.pricing.currency)} of ${formatRepMoney(activeOrderItem.pricing.cnf, activeOrderItem.pricing.currency)}${activeOrderItem.pricing.balance > 0 ? ` (Balance due: ${formatRepMoney(activeOrderItem.pricing.balance, activeOrderItem.pricing.currency)})` : ' (Paid in Full)'}.`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-[13px] font-semibold transition-colors whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Send update on WhatsApp</span>
                </a>

                <button
                  type="button"
                  onClick={() =>
                    downloadRepOrderInvoicePdf({
                      order: activeOrderItem.order,
                      settings,
                      fxRates,
                    })
                  }
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-[#0B1426] hover:bg-[#1E293B] text-white text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Invoice</span>
                </button>
              </div>
            </div>
          )
        }
      >
        {activeOrderItem && (() => {
          const { order, status, pricing, papers } = activeOrderItem;
          const currentStageIdx = REP_STATUS_ORDER.indexOf(status);
          const pct =
            pricing.cnf > 0
              ? Math.min(100, Math.round((pricing.paid / pricing.cnf) * 100))
              : 100;
          const fullyPaid = pricing.balance <= 0;
          const paymentsList = Array.isArray(order.repPayments) ? order.repPayments : [];

          return (
            <div className="space-y-5">
              {/* Top Status Switcher + 5-Step Progress Line */}
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-[12px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Order Progress
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="rep-order-status-select"
                      className="text-[12px] font-semibold text-[#475569]"
                    >
                      Status:
                    </label>
                    <select
                      id="rep-order-status-select"
                      disabled={updatingStatus}
                      value={status}
                      onChange={(e) => handleStatusChange(e.target.value as RepOrderStatus)}
                      className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px] font-semibold text-[#0B1426] focus:outline-none focus:border-[#0B1426] cursor-pointer"
                    >
                      {REP_STATUS_ORDER.map((st) => (
                        <option key={st} value={st}>
                          {STATUS_META[st].label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* 5-Step Horizontal Stepper */}
                <div className="grid grid-cols-5 gap-2">
                  {REP_STATUS_ORDER.map((st, idx) => {
                    const isCompleted = idx <= currentStageIdx;
                    const isCurrent = idx === currentStageIdx;
                    const stageDate = order.repStageDates?.[st];

                    return (
                      <button
                        key={st}
                        type="button"
                        disabled={updatingStatus}
                        onClick={() => handleStatusChange(st)}
                        className="flex flex-col items-center text-center group cursor-pointer"
                      >
                        <div className="w-full flex items-center">
                          <div
                            className={`h-0.5 flex-1 ${
                              idx === 0
                                ? 'bg-transparent'
                                : idx <= currentStageIdx
                                  ? 'bg-[#16A34A]'
                                  : 'bg-[#CBD5E1]'
                            }`}
                          />
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 border-2 transition-colors ${
                              isCompleted
                                ? 'bg-[#16A34A] border-[#16A34A] text-white'
                                : 'bg-white border-[#CBD5E1] text-[#94A3B8] group-hover:border-[#0B1426]'
                            } ${isCurrent ? 'ring-4 ring-[#16A34A]/15' : ''}`}
                          >
                            {isCompleted ? (
                              <Check className="w-4 h-4" strokeWidth={2.5} />
                            ) : (
                              <span className="text-[11px] font-bold">{idx + 1}</span>
                            )}
                          </div>
                          <div
                            className={`h-0.5 flex-1 ${
                              idx === REP_STATUS_ORDER.length - 1
                                ? 'bg-transparent'
                                : idx < currentStageIdx
                                  ? 'bg-[#16A34A]'
                                  : 'bg-[#CBD5E1]'
                            }`}
                          />
                        </div>
                        <span
                          className={`mt-1.5 text-[12px] font-semibold ${
                            isCompleted ? 'text-[#0F172A]' : 'text-[#64748B]'
                          }`}
                        >
                          {STATUS_META[st].label}
                        </span>
                        <span className="text-[11px] text-[#64748B] h-4">
                          {stageDate ? formatShortDayMonth(stageDate) : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Two-Column Body */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* LEFT COLUMN: Car Card + Shipping Card */}
                <div className="space-y-5">
                  {/* CAR CARD */}
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Car className="w-4 h-4 text-[#0B1426]" />
                        <h4 className="text-[14px] font-bold text-[#0B1426]">Car details</h4>
                      </div>
                      {!editingCar ? (
                        <button
                          type="button"
                          onClick={startEditCar}
                          className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#475569] hover:text-[#0B1426] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingCar(false)}
                            className="text-[12px] font-medium text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={savingCar}
                            onClick={handleSaveCar}
                            className="px-2.5 py-1 rounded-md bg-[#0B1426] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {savingCar ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      )}
                    </div>

                    {!editingCar ? (
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-[13px]">
                        <div className="col-span-2">
                          <dt className="text-[11px] font-medium text-[#64748B] uppercase">
                            Chassis No
                          </dt>
                          <dd className="font-mono font-semibold text-[#0F172A] mt-0.5">
                            {order.chassisCode || order.vehicleStockCode || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-medium text-[#64748B] uppercase">
                            Year &amp; Colour
                          </dt>
                          <dd className="font-medium text-[#0F172A] mt-0.5">
                            {[order.vehicleYear || '', order.vehicleColour || '']
                              .filter(Boolean)
                              .join(' · ') || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-medium text-[#64748B] uppercase">
                            Mileage
                          </dt>
                          <dd className="font-medium text-[#0F172A] mt-0.5 tabular-nums">
                            {order.vehicleMileageKm
                              ? `${order.vehicleMileageKm.toLocaleString()} km`
                              : '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-medium text-[#64748B] uppercase">
                            Supplier
                          </dt>
                          <dd className="font-medium text-[#0F172A] mt-0.5">
                            {order.supplierName || 'AA Japan'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-medium text-[#64748B] uppercase">
                            Auction &amp; Lot
                          </dt>
                          <dd className="font-medium text-[#0F172A] mt-0.5">
                            {order.auctionAndLot || '—'}
                          </dd>
                        </div>
                      </dl>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5 text-[13px]">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                            Make
                          </label>
                          <input
                            type="text"
                            value={carDraft.make}
                            onChange={(e) => setCarDraft({ ...carDraft, make: e.target.value })}
                            className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[13px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                            Model
                          </label>
                          <input
                            type="text"
                            value={carDraft.model}
                            onChange={(e) => setCarDraft({ ...carDraft, model: e.target.value })}
                            className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[13px]"
                          />
                        </div>
                        <div className="col-span-2">
                          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                            Chassis No
                          </label>
                          <input
                            type="text"
                            value={carDraft.chassisCode}
                            onChange={(e) =>
                              setCarDraft({ ...carDraft, chassisCode: e.target.value.toUpperCase() })
                            }
                            className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] font-mono text-[13px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                            Year
                          </label>
                          <input
                            type="number"
                            value={carDraft.year}
                            onChange={(e) => setCarDraft({ ...carDraft, year: e.target.value })}
                            className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[13px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                            Colour
                          </label>
                          <input
                            type="text"
                            value={carDraft.colour}
                            onChange={(e) => setCarDraft({ ...carDraft, colour: e.target.value })}
                            className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[13px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                            Mileage (km)
                          </label>
                          <input
                            type="number"
                            value={carDraft.mileageKm}
                            onChange={(e) =>
                              setCarDraft({ ...carDraft, mileageKm: e.target.value })
                            }
                            className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[13px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                            Supplier
                          </label>
                          <select
                            value={carDraft.supplierName}
                            onChange={(e) =>
                              setCarDraft({ ...carDraft, supplierName: e.target.value })
                            }
                            className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
                          >
                            {SUPPLIER_OPTIONS.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="col-span-2">
                          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                            Auction &amp; Lot No
                          </label>
                          <input
                            type="text"
                            value={carDraft.auctionAndLot}
                            onChange={(e) =>
                              setCarDraft({ ...carDraft, auctionAndLot: e.target.value })
                            }
                            placeholder="e.g. USS Tokyo · Lot 40821"
                            className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[13px]"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* SHIPPING CARD */}
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Anchor className="w-4 h-4 text-[#0B1426]" />
                        <h4 className="text-[14px] font-bold text-[#0B1426]">Shipping</h4>
                      </div>
                      {!editingShipping ? (
                        <button
                          type="button"
                          onClick={startEditShipping}
                          className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#475569] hover:text-[#0B1426] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingShipping(false)}
                            className="text-[12px] font-medium text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={savingShip}
                            onClick={handleSaveShipping}
                            className="px-2.5 py-1 rounded-md bg-[#0B1426] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {savingShip ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      )}
                    </div>

                    {!editingShipping ? (
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-[13px]">
                        <div className="col-span-2">
                          <dt className="text-[11px] font-medium text-[#64748B] uppercase">
                            Route
                          </dt>
                          <dd className="font-semibold text-[#0F172A] mt-0.5">
                            {order.loadingPort || 'Yokohama'} &rarr;{' '}
                            {order.destinationPortName || 'To be confirmed'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-medium text-[#64748B] uppercase">
                            Ship name
                          </dt>
                          <dd className="font-medium text-[#0F172A] mt-0.5">
                            {order.vesselName || 'Not added yet'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-medium text-[#64748B] uppercase">
                            B/L number
                          </dt>
                          <dd className="font-mono font-medium text-[#0F172A] mt-0.5">
                            {order.blNumber || 'Not added yet'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-medium text-[#64748B] uppercase">
                            Left Japan
                          </dt>
                          <dd className="font-medium text-[#0F172A] mt-0.5">
                            {order.etdDate ? formatShortDayMonth(order.etdDate) : '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] font-medium text-[#64748B] uppercase">
                            Arrival date
                          </dt>
                          <dd className="font-medium text-[#0F172A] mt-0.5">
                            {order.etaDate ? formatShortDayMonth(order.etaDate) : '—'}
                          </dd>
                        </div>
                      </dl>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5 text-[13px]">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                            Loading port
                          </label>
                          <select
                            value={shipDraft.loadingPort}
                            onChange={(e) =>
                              setShipDraft({ ...shipDraft, loadingPort: e.target.value })
                            }
                            className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
                          >
                            {LOADING_PORTS.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                            Destination port
                          </label>
                          <input
                            type="text"
                            value={shipDraft.destinationPortName}
                            onChange={(e) =>
                              setShipDraft({ ...shipDraft, destinationPortName: e.target.value })
                            }
                            className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[13px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                            Ship name
                          </label>
                          <input
                            type="text"
                            value={shipDraft.vesselName}
                            onChange={(e) =>
                              setShipDraft({ ...shipDraft, vesselName: e.target.value })
                            }
                            placeholder="e.g. Morning Lily"
                            className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[13px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                            B/L number
                          </label>
                          <input
                            type="text"
                            value={shipDraft.blNumber}
                            onChange={(e) =>
                              setShipDraft({ ...shipDraft, blNumber: e.target.value.toUpperCase() })
                            }
                            placeholder="e.g. NYKS123456"
                            className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] font-mono text-[13px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                            Left Japan date
                          </label>
                          <input
                            type="date"
                            value={shipDraft.etdDate}
                            onChange={(e) =>
                              setShipDraft({ ...shipDraft, etdDate: e.target.value })
                            }
                            className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[13px]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                            Arrival date
                          </label>
                          <input
                            type="date"
                            value={shipDraft.etaDate}
                            onChange={(e) =>
                              setShipDraft({ ...shipDraft, etaDate: e.target.value })
                            }
                            className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5E1] text-[13px]"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* RIGHT COLUMN: Payment Card + Papers Card */}
                <div className="space-y-5">
                  {/* PAYMENT CARD */}
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CreditCard className="w-4 h-4 text-[#0B1426]" />
                        <h4 className="text-[14px] font-bold text-[#0B1426]">Payments</h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => openAddPaymentModal(order.id)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[12px] font-semibold transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Payment</span>
                      </button>
                    </div>

                    {/* Prominent Balance Figure (Click-to-Edit C&F / Paid) */}
                    <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold text-[#64748B]">
                          Balance left to pay
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setFinancialEditState({
                              open: true,
                              order,
                              focusField: 'cnf',
                            })
                          }
                          title="Click to edit C&F price"
                          className="group inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-white hover:ring-1 hover:ring-[#CBD5E1] text-[12px] font-semibold text-[#334155] tabular-nums transition-all cursor-pointer"
                        >
                          <span>C&amp;F {formatRepMoney(pricing.cnf, pricing.currency)}</span>
                          <Pencil className="w-3 h-3 text-[#94A3B8] group-hover:text-[#0B1426]" />
                        </button>
                      </div>
                      <div
                        className={`mt-1 text-[28px] font-bold leading-tight tabular-nums ${
                          fullyPaid ? 'text-[#16A34A]' : 'text-[#C8102E]'
                        }`}
                      >
                        {fullyPaid
                          ? `${formatRepMoney(0, pricing.currency)} Paid in Full`
                          : formatRepMoney(pricing.balance, pricing.currency)}
                      </div>
                      <div className="mt-2.5 h-2 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            fullyPaid ? 'bg-[#16A34A]' : 'bg-[#C8102E]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#475569] tabular-nums">
                        <button
                          type="button"
                          onClick={() =>
                            setFinancialEditState({
                              open: true,
                              order,
                              focusField: 'paid',
                            })
                          }
                          title="Click to edit Paid amount"
                          className="group inline-flex items-center gap-1 px-1.5 py-0.5 -ml-1.5 rounded hover:bg-white hover:ring-1 hover:ring-[#BBF7D0] text-[#16A34A] font-semibold transition-all cursor-pointer"
                        >
                          <span>{formatRepMoney(pricing.paid, pricing.currency)} paid</span>
                          <Pencil className="w-3 h-3 text-[#16A34A]/60 group-hover:text-[#15803D]" />
                        </button>
                        {(order.paymentDueDate || order.etaDate) && (
                          <span>
                            due before {formatShortDayMonth(order.paymentDueDate || order.etaDate)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Recorded Payments List */}
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                        Recorded payments ({paymentsList.length})
                      </div>
                      {paymentsList.length === 0 ? (
                        <p className="text-[12px] text-[#64748B] py-1">
                          No individual payments logged yet. Click &ldquo;+ Add Payment&rdquo; when
                          money arrives.
                        </p>
                      ) : (
                        <div className="divide-y divide-[#F1F5F9] border border-[#E2E8F0] rounded-lg overflow-hidden">
                          {paymentsList.map((p) => (
                            <div
                              key={p.id}
                              className="px-3 py-2 flex items-center justify-between gap-2 text-[12px] bg-white"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-[#0F172A] flex items-center gap-1.5">
                                  <span>{formatShortDayMonth(p.date) || p.date}</span>
                                  <span className="text-[#94A3B8]">·</span>
                                  <span className="font-normal text-[#475569]">{p.method}</span>
                                </div>
                                <div className="text-[11px] text-[#64748B] truncate font-mono">
                                  Ref: {p.reference}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className="font-bold text-[#15803D] tabular-nums">
                                  {formatRepMoney(p.amount, p.currency || pricing.currency)}
                                </div>
                                {p.proofUrl && (
                                  <a
                                    href={p.proofUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:underline"
                                  >
                                    <span>Proof</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* PAPERS CARD */}
                  <div
                    className={`rounded-xl border bg-white p-4 space-y-3 transition-all ${
                      focusPapersInModal
                        ? 'border-[#C8102E] ring-2 ring-[#C8102E]/15'
                        : 'border-[#E2E8F0]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-[#0B1426]" />
                        <h4 className="text-[14px] font-bold text-[#0B1426]">Papers</h4>
                      </div>
                      <span className="text-[11px] text-[#64748B]">Synced with Vault</span>
                    </div>

                    {/* Hidden file inputs for inline paper upload */}
                    <input
                      ref={invoiceInputRef}
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        void handlePaperFileUpload('commercial_invoice', f);
                      }}
                    />
                    <input
                      ref={exportCertInputRef}
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        void handlePaperFileUpload('export_certificate', f);
                      }}
                    />
                    <input
                      ref={blInputRef}
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        void handlePaperFileUpload('bill_of_lading', f);
                      }}
                    />

                    <div className="divide-y divide-[#F1F5F9] border border-[#E2E8F0] rounded-lg overflow-hidden">
                      {(
                        [
                          {
                            label: 'Invoice',
                            docType: 'commercial_invoice' as const,
                            doc: papers.invoice,
                            inputRef: invoiceInputRef,
                          },
                          {
                            label: 'Export Certificate',
                            docType: 'export_certificate' as const,
                            doc: papers.exportCert,
                            inputRef: exportCertInputRef,
                          },
                          {
                            label: 'Bill of Lading',
                            docType: 'bill_of_lading' as const,
                            doc: papers.billOfLading,
                            inputRef: blInputRef,
                          },
                        ]
                      ).map((row) => {
                        const isUploading = uploadingPaperType === row.docType;
                        return (
                          <div
                            key={row.docType}
                            className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-white"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {row.doc ? (
                                <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
                              ) : (
                                <span className="w-4 h-4 rounded-full border-2 border-[#CBD5E1] shrink-0" />
                              )}
                              <div className="min-w-0">
                                <div className="text-[13px] font-semibold text-[#0F172A]">
                                  {row.label}
                                </div>
                                {row.doc && (
                                  <div className="text-[11px] text-[#64748B] truncate">
                                    {row.doc.fileName}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {row.doc ? (
                                <>
                                  <a
                                    href={row.doc.fileUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-[12px] font-semibold"
                                  >
                                    <span>View</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                  <button
                                    type="button"
                                    disabled={isUploading}
                                    onClick={() => row.inputRef.current?.click()}
                                    className="text-[11px] font-medium text-[#64748B] hover:text-[#0B1426] cursor-pointer"
                                  >
                                    {isUploading ? '...' : 'Replace'}
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isUploading}
                                  onClick={() => row.inputRef.current?.click()}
                                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#0B1426] hover:text-white hover:border-[#0B1426] text-[#0B1426] text-[12px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <Upload className="w-3.5 h-3.5" />
                                  <span>{isUploading ? 'Uploading...' : 'Upload'}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {order.repNotes && (
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-[13px] text-[#475569]">
                  <span className="font-semibold text-[#0F172A]">Notes: </span>
                  {order.repNotes}
                </div>
              )}
            </div>
          );
        })()}
      </CenteredModal>

      {/* =================================================================== */}
      {/* CENTERED MODAL 2: + NEW ORDER (max-w-2xl)                           */}
      {/* =================================================================== */}
      <CenteredModal
        open={newOrderOpen}
        onClose={() => setNewOrderOpen(false)}
        title="New Order"
        subtitle="Record a car your customer bought. Ship and B/L details can be added later."
        widthClass="max-w-2xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setNewOrderOpen(false)}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155] text-[13px] font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="sales-rep-new-order-form"
              disabled={savingNewOrder || Boolean(noChassisDupMsg)}
              className="h-10 px-5 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingNewOrder ? 'Saving...' : 'Save Order'}
            </button>
          </>
        }
      >
        <form id="sales-rep-new-order-form" onSubmit={handleSubmitNewOrder} className="space-y-5">
          {/* Customer Selection + Inline + New Customer */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[13px] font-bold text-[#0B1426]">Customer *</label>
              <button
                type="button"
                onClick={() => setNoInlineNewCustomer((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#C8102E] hover:underline cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{noInlineNewCustomer ? 'Pick existing customer' : '+ New Customer'}</span>
              </button>
            </div>

            {!noInlineNewCustomer ? (
              <div>
                <select
                  value={noCustomerId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setNoCustomerId(id);
                    const c = myCustomers.find((x) => x.uid === id);
                    if (c?.defaultPortId) setNoDestPortId(c.defaultPortId);
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[14px] text-[#0F172A]"
                >
                  <option value="">Select a customer...</option>
                  {myCustomers.map((c) => (
                    <option key={c.uid} value={c.uid}>
                      {c.displayName}
                      {c.companyName && c.companyName !== c.displayName ? ` (${c.companyName})` : ''}{' '}
                      — {c.role === 'dealer' ? 'Dealer' : 'Retail'}
                    </option>
                  ))}
                </select>
                <FieldError message={noErrors.customer} />
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-[#475569] mb-1">
                    Name / Dealer *
                  </label>
                  <input
                    type="text"
                    value={noQuickCustName}
                    onChange={(e) => setNoQuickCustName(e.target.value)}
                    placeholder="e.g. UK Motors Ltd"
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
                  />
                  <FieldError message={noErrors.customer} />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#475569] mb-1">
                    WhatsApp / Phone *
                  </label>
                  <input
                    type="text"
                    value={noQuickCustPhone}
                    onChange={(e) => setNoQuickCustPhone(e.target.value)}
                    placeholder="+44 7700 900123"
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
                  />
                  <FieldError message={noErrors.quickPhone} />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#475569] mb-1">
                    Buyer Type
                  </label>
                  <select
                    value={noQuickCustType}
                    onChange={(e) => setNoQuickCustType(e.target.value as 'dealer' | 'customer')}
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
                  >
                    <option value="dealer">Dealer</option>
                    <option value="customer">Retail buyer</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Car Details */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Make *</label>
              <input
                type="text"
                value={noMake}
                onChange={(e) => setNoMake(e.target.value)}
                placeholder="e.g. Toyota"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px]"
              />
              <FieldError message={noErrors.make} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Model *</label>
              <input
                type="text"
                value={noModel}
                onChange={(e) => setNoModel(e.target.value)}
                placeholder="e.g. Prius"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px]"
              />
              <FieldError message={noErrors.model} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Year *</label>
              <input
                type="number"
                min={1980}
                max={2030}
                value={noYear}
                onChange={(e) => setNoYear(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Chassis No * (Must be unique)
              </label>
              <input
                type="text"
                value={noChassis}
                onChange={(e) => {
                  setNoChassis(e.target.value.toUpperCase());
                  if (noChassisDupMsg) setNoChassisDupMsg('');
                }}
                onBlur={handleCheckNewChassisBlur}
                placeholder="e.g. ZVW51-6012345"
                className={`w-full h-10 px-3 rounded-lg border font-mono text-[14px] ${
                  noChassisDupMsg ? 'border-[#C8102E] bg-red-50/40' : 'border-[#CBD5E1]'
                }`}
              />
              {noChassisDupMsg && (
                <div className="mt-1.5 flex items-start gap-1.5 text-[12px] font-semibold text-[#C8102E]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{noChassisDupMsg}</span>
                </div>
              )}
              {!noChassisDupMsg && <FieldError message={noErrors.chassis} />}
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Colour</label>
              <input
                type="text"
                value={noColour}
                onChange={(e) => setNoColour(e.target.value)}
                placeholder="e.g. Pearl White"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Mileage (km)
              </label>
              <input
                type="number"
                min={0}
                value={noMileage}
                onChange={(e) => setNoMileage(e.target.value)}
                placeholder="e.g. 54000"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Supplier</label>
              <select
                value={noSupplier}
                onChange={(e) => setNoSupplier(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[14px]"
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
                value={noAuctionLot}
                onChange={(e) => setNoAuctionLot(e.target.value)}
                placeholder="e.g. USS Tokyo #4082"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px]"
              />
            </div>
          </div>

          {/* Pricing & Currency */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5 pt-1 border-t border-[#E2E8F0]">
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Currency *
              </label>
              <select
                value={noCurrency}
                onChange={(e) => setNoCurrency(e.target.value as RepOrderCurrency)}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[14px] font-semibold"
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
                C&amp;F Price ({REP_CURRENCY_SYMBOLS[noCurrency].trim()}) *
              </label>
              <input
                type="number"
                min={0}
                value={noCnfPrice}
                onChange={(e) => setNoCnfPrice(e.target.value)}
                placeholder="8500"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px]"
              />
              <FieldError message={noErrors.cnf} />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Deposit Paid (optional)
              </label>
              <input
                type="number"
                min={0}
                value={noInitialPaid}
                onChange={(e) => setNoInitialPaid(e.target.value)}
                placeholder="0"
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Payment Due Date
              </label>
              <input
                type="date"
                value={noDueDate}
                onChange={(e) => setNoDueDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
              />
            </div>
          </div>

          {/* Ports & Status */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1 border-t border-[#E2E8F0]">
            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Loading Port
              </label>
              <select
                value={noLoadingPort}
                onChange={(e) => setNoLoadingPort(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[14px]"
              >
                {LOADING_PORTS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Destination Port
              </label>
              <select
                value={noDestPortId}
                onChange={(e) => setNoDestPortId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[14px]"
              >
                {GLOBAL_PORTS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}, {p.country}
                  </option>
                ))}
                <option value="CUSTOM">Other port...</option>
              </select>
              {noDestPortId === 'CUSTOM' && (
                <input
                  type="text"
                  value={noCustomDestPort}
                  onChange={(e) => setNoCustomDestPort(e.target.value)}
                  placeholder="Enter destination port name"
                  className="mt-2 w-full h-9 px-3 rounded-lg border border-[#CBD5E1] text-[13px]"
                />
              )}
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">Status</label>
              <select
                value={noStatus}
                onChange={(e) => setNoStatus(e.target.value as RepOrderStatus)}
                className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[14px]"
              >
                {REP_STATUS_ORDER.map((st) => (
                  <option key={st} value={st}>
                    {STATUS_META[st].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Optional Shipping Details & Notes */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-3">
            <div className="text-[12px] font-semibold text-[#475569]">
              Shipping Details (Optional — can be added later)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={noVesselName}
                onChange={(e) => setNoVesselName(e.target.value)}
                placeholder="Ship name (optional)"
                className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
              />
              <input
                type="text"
                value={noBlNumber}
                onChange={(e) => setNoBlNumber(e.target.value.toUpperCase())}
                placeholder="B/L number (optional)"
                className="h-9 px-3 rounded-lg border border-[#CBD5E1] bg-white font-mono text-[13px]"
              />
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#64748B] shrink-0" />
                <input
                  type="date"
                  value={noEtdDate}
                  onChange={(e) => setNoEtdDate(e.target.value)}
                  aria-label="Left Japan date"
                  className="flex-1 h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
                />
              </div>
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#64748B] shrink-0" />
                <input
                  type="date"
                  value={noEtaDate}
                  onChange={(e) => setNoEtaDate(e.target.value)}
                  aria-label="Arrival date"
                  className="flex-1 h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#334155] mb-1">Notes</label>
            <textarea
              rows={2}
              value={noNotes}
              onChange={(e) => setNoNotes(e.target.value)}
              placeholder="Any delivery instructions or buyer notes..."
              className="w-full px-3 py-2 rounded-lg border border-[#CBD5E1] text-[13px]"
            />
          </div>
        </form>
      </CenteredModal>

      {/* =================================================================== */}
      {/* CENTERED MODAL 3: + ADD PAYMENT (max-w-lg, stacked above detail)    */}
      {/* =================================================================== */}
      <CenteredModal
        open={Boolean(addPaymentOrderItem)}
        onClose={() => setAddPaymentOrderId(null)}
        title="Add Payment"
        subtitle={
          addPaymentOrderItem
            ? `${addPaymentOrderItem.order.orderNumber} · ${addPaymentOrderItem.order.customerName} · Balance: ${formatRepMoney(addPaymentOrderItem.pricing.balance, addPaymentOrderItem.pricing.currency)}`
            : ''
        }
        widthClass="max-w-lg"
        zIndexClass="z-[60]"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAddPaymentOrderId(null)}
              className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155] text-[13px] font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="sales-rep-add-payment-form"
              disabled={savingPayment}
              className="h-10 px-5 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingPayment ? 'Saving...' : 'Save Payment'}
            </button>
          </>
        }
      >
        {addPaymentOrderItem && (
          <form
            id="sales-rep-add-payment-form"
            onSubmit={handleSubmitPayment}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Date *
                </label>
                <input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px]"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Amount ({REP_CURRENCY_SYMBOLS[addPaymentOrderItem.pricing.currency].trim()}) *
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder={String(addPaymentOrderItem.pricing.balance || 1000)}
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px] font-semibold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Method *
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as RepPaymentMethod)}
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] bg-white text-[14px]"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                  Reference No
                </label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="e.g. TT-89412"
                  className="w-full h-10 px-3 rounded-lg border border-[#CBD5E1] text-[14px]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#334155] mb-1">
                Upload Proof (Image or PDF — optional)
              </label>
              <label className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-lg border border-dashed border-[#94A3B8] bg-[#F8FAFC] hover:bg-[#F1F5F9] cursor-pointer">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Upload className="w-4 h-4 text-[#475569] shrink-0" />
                  <span className="text-[13px] text-[#334155] truncate">
                    {payProofFile ? payProofFile.name : 'Choose bank slip photo or PDF...'}
                  </span>
                </div>
                <span className="text-[12px] font-semibold text-[#0B1426] shrink-0">Browse</span>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp"
                  className="hidden"
                  onChange={(e) => setPayProofFile(e.target.files?.[0] || null)}
                />
              </label>
            </div>

            <FieldError message={payError} />
          </form>
        )}
      </CenteredModal>

      {/* =================================================================== */}
      {/* CENTERED MODAL 4: IMPORT FROM EXCEL 3-STEP WIZARD (max-w-3xl)       */}
      {/* =================================================================== */}
      <CenteredModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Import Orders from Excel"
        subtitle="Bring your personal Excel or CSV spreadsheet into your Auzio Orders tracker in 3 quick steps."
        widthClass="max-w-3xl"
        footer={
          <div className="w-full flex items-center justify-between gap-3">
            <div>
              {impStep > 1 && (
                <button
                  type="button"
                  onClick={() => setImpStep((prev) => (prev === 3 ? 2 : 1))}
                  className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155] text-[13px] font-semibold cursor-pointer"
                >
                  Back
                </button>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="h-10 px-4 rounded-lg border border-[#CBD5E1] bg-white hover:bg-[#F8FAFC] text-[#334155] text-[13px] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              {impStep === 2 && (
                <button
                  type="button"
                  disabled={impCheckingPreview}
                  onClick={handleBuildImportPreview}
                  className="h-10 px-5 rounded-lg bg-[#0B1426] hover:bg-[#1E293B] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {impCheckingPreview ? 'Checking duplicates...' : 'Preview Rows →'}
                </button>
              )}
              {impStep === 3 && (
                <button
                  type="button"
                  disabled={impImporting || readyImportCount === 0}
                  onClick={handleConfirmExcelImport}
                  className="h-10 px-5 rounded-lg bg-[#C8102E] hover:bg-[#A60D26] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {impImporting
                    ? 'Importing...'
                    : `Import ${readyImportCount} Valid ${readyImportCount === 1 ? 'Order' : 'Orders'}`}
                </button>
              )}
            </div>
          </div>
        }
      >
        <div className="space-y-5">
          {/* Stepper Header */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { num: 1, label: '1. Upload file' },
              { num: 2, label: '2. Match columns' },
              { num: 3, label: '3. Check & import' },
            ].map((s) => (
              <div
                key={s.num}
                className={`px-3 py-2 rounded-lg border text-[12px] font-semibold text-center ${
                  impStep === s.num
                    ? 'bg-[#0B1426] text-white border-[#0B1426]'
                    : impStep > s.num
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]'
                }`}
              >
                {s.label}
              </div>
            ))}
          </div>

          {impError && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-[13px] font-medium text-[#C8102E]">
              {impError}
            </div>
          )}

          {/* STEP 1: Upload .xlsx or .csv */}
          {impStep === 1 && (
            <div className="space-y-4">
              <input
                ref={excelFileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  void handleExcelFileSelected(f);
                }}
              />
              <div
                onClick={() => excelFileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  void handleExcelFileSelected(f);
                }}
                className="rounded-xl border-2 border-dashed border-[#94A3B8] bg-[#F8FAFC] hover:bg-[#F1F5F9] p-10 text-center cursor-pointer transition-colors"
              >
                <FileSpreadsheet className="w-10 h-10 text-[#15803D] mx-auto mb-3" />
                <p className="text-[15px] font-bold text-[#0B1426]">
                  Drop your Excel (.xlsx) or CSV file here
                </p>
                <p className="text-[13px] text-[#64748B] mt-1">
                  or click to choose a file from your computer
                </p>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-white px-4 py-3">
                <span className="text-[13px] text-[#475569]">
                  Need a clean starting sheet? Download our sample Excel template.
                </span>
                <button
                  type="button"
                  onClick={handleDownloadSampleTemplate}
                  className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#0B1426] hover:underline cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  <span>Sample .xlsx</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Map Spreadsheet Columns */}
          {impStep === 2 && (
            <div className="space-y-3">
              <div className="text-[13px] text-[#475569]">
                Loaded <strong className="text-[#0F172A]">{impFileName}</strong> ({impRawRows.length}{' '}
                rows). Match your spreadsheet columns below:
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {EXCEL_FIELDS.map((field) => (
                  <div key={field.key} className="flex flex-col gap-1">
                    <label className="text-[12px] font-semibold text-[#334155]">
                      {field.label} {field.required && <span className="text-[#C8102E]">*</span>}
                    </label>
                    <select
                      value={impMapping[field.key]}
                      onChange={(e) =>
                        setImpMapping({ ...impMapping, [field.key]: e.target.value })
                      }
                      className="h-9 px-2.5 rounded-lg border border-[#CBD5E1] bg-white text-[13px]"
                    >
                      <option value="">-- Skip / Not in file --</option>
                      {impHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STEP 3: Preview & Duplicate Chassis Highlight */}
          {impStep === 3 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-[13px]">
                <span className="px-2.5 py-1 rounded-md bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">
                  {readyImportCount} ready to import
                </span>
                {dupImportCount > 0 && (
                  <span className="px-2.5 py-1 rounded-md bg-amber-50 text-amber-800 font-semibold border border-amber-200">
                    {dupImportCount} duplicate chassis (will be skipped)
                  </span>
                )}
              </div>

              <div className="border border-[#E2E8F0] rounded-xl overflow-x-auto max-h-[340px]">
                <table className="w-full text-left border-collapse text-[12px] min-w-[680px]">
                  <thead className="bg-[#F8FAFC] sticky top-0 border-b border-[#E2E8F0] text-[#475569]">
                    <tr>
                      <th className="py-2.5 px-3">Row</th>
                      <th className="py-2.5 px-3">Customer</th>
                      <th className="py-2.5 px-3">Car</th>
                      <th className="py-2.5 px-3">Chassis No</th>
                      <th className="py-2.5 px-3">C&amp;F</th>
                      <th className="py-2.5 px-3">Check</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {impPreviewRows.map((row) => (
                      <tr
                        key={row.rowIndex}
                        className={
                          row.status === 'duplicate'
                            ? 'bg-amber-50/70'
                            : row.status === 'invalid'
                              ? 'bg-red-50/60'
                              : 'bg-white'
                        }
                      >
                        <td className="py-2 px-3 text-[#64748B] tabular-nums">{row.rowIndex}</td>
                        <td className="py-2 px-3 font-semibold text-[#0F172A]">
                          {row.data.customerName || '—'}
                        </td>
                        <td className="py-2 px-3 text-[#334155]">
                          {row.data.year} {row.data.make} {row.data.model}
                        </td>
                        <td className="py-2 px-3 font-mono font-semibold text-[#0F172A]">
                          {row.data.chassisCode || '—'}
                        </td>
                        <td className="py-2 px-3 tabular-nums">
                          {formatRepMoney(row.data.cnfPriceNative, row.data.currency)}
                        </td>
                        <td className="py-2 px-3">
                          {row.status === 'ready' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <Check className="w-3.5 h-3.5" /> Ready
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-800 font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5" /> {row.reason}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </CenteredModal>

      {/* Click-to-Edit Financial Value Modal */}
      <EditFinancialValueModal
        open={financialEditState.open}
        onClose={() => setFinancialEditState((prev) => ({ ...prev, open: false }))}
        mode="order"
        initialOrder={financialEditState.order}
        initialFocusField={financialEditState.focusField}
        fxRates={fxRates}
        actorRole={role}
        actorUid={repUid}
        actorName={repName}
        onSaved={(msg) => onNotify(msg)}
      />

      {/* Super Admin-only Delete Confirmation Modal */}
      {isSuperAdmin && (
        <ConfirmModal
          open={Boolean(deleteTarget)}
          title="Delete Order Permanently?"
          message={`Are you sure you want to permanently delete ${deleteTarget?.orderNumber || ''} (${deleteTarget?.vehicleTitle || ''})? This cannot be undone.`}
          confirmLabel="Delete Order"
          danger
          onCancel={() => setDeleteTarget(null)}
          onConfirm={handleSuperAdminDeleteOrder}
        />
      )}
    </div>
  );
}
