import { sendEmailVerification } from 'firebase/auth';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Gavel,
  Heart,
  LayoutDashboard,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  Package,
  Radio,
  Send,
  ShieldCheck,
  Ship,
  Upload,
  UserCheck,
  UserCircle2,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { VesselLeafletMap } from '../components/VesselLeafletMap';
import { VehicleImage } from '../components/VehicleImage';
import { EmptyState, FieldError, StatusBadge } from '../components/ui/DesignSystem';
import {
  ALL_CURRENCIES,
  calculateCif,
  formatMoney,
  getPortById,
  GLOBAL_PORTS,
  TRADE_MILESTONE_META,
  TRADE_MILESTONE_ORDER,
} from '../data/ports';
import { EN_COPY } from '../i18n/en';
import { auth, uploadFileAsset } from '../lib/firebase';
import {
  createVaultDocument,
  logDocumentCustomerAccess,
  PERMANENTLY_INTERNAL_DOC_TYPES,
  submitCustomerKyc,
} from '../services/enterpriseService';
import { getVesselFreshness } from '../services/vesselTrackingService';
import { formatDate, isValidIntlPhone } from '../utils/formatters';
import type {
  CifBreakdown,
  CompanySettings,
  CurrencyCode,
  ExportDocument,
  ExportOrder,
  OrderMessage,
  Quotation,
  RegisteredVessel,
  SourcingRequest,
  UserProfile,
  Vehicle,
} from '../types/portal';

export type CustomerPortalTab =
  | 'overview'
  | 'orders'
  | 'quotations'
  | 'sourcing'
  | 'documents'
  | 'payments'
  | 'saved'
  | 'messages'
  | 'profile';

interface CustomerPortalViewProps {
  activeTab: CustomerPortalTab;
  onTabChange: (tab: CustomerPortalTab) => void;
  profile: UserProfile | null;
  currency: CurrencyCode;
  settings: CompanySettings;
  vehicles: Vehicle[];
  sourcingRequests: SourcingRequest[];
  quotations: Quotation[];
  orders: ExportOrder[];
  vessels?: RegisteredVessel[];
  messages: OrderMessage[];
  documents: ExportDocument[];
  savedVehicleIds?: string[];
  prefillVehicle: Vehicle | null;
  isLiveFirestoreMode: boolean;
  onClearPrefillVehicle: () => void;
  onSaveProfile: (updates: {
    displayName: string;
    companyName: string;
    country: string;
    defaultPortId: string;
    phone: string;
    consigneeName?: string;
    consigneeAddress: string;
    notifyParty?: string;
    dhlAddress?: string;
    vatNumber?: string;
    companyRegNumber?: string;
  }) => Promise<void>;
  onCreateSourcingRequest: (input: {
    make: string;
    model: string;
    yearMin: number;
    yearMax: number;
    mileageMaxKm: number;
    gradePref: string;
    engineCc: string;
    transmission: string;
    fuelType: string;
    colorPref: string;
    quantity: number;
    maxBudgetUsd: number;
    budgetCurrency: CurrencyCode;
    destinationCountry: string;
    destinationPortId: string;
    sourcingChannel: 'auction' | 'stock' | 'either';
    referenceLinks: string;
    notes: string;
    maxBidAcknowledged: boolean;
  }) => Promise<string>;
  onRespondQuotation: (params: {
    quotation: Quotation;
    decision: 'approved' | 'declined';
    declineReason?: string;
  }) => Promise<void>;
  onSendOrderMessage: (orderId: string, body: string) => Promise<void>;
  onOpenProforma: (params: {
    vehicle: Vehicle;
    cif: CifBreakdown;
    trackingCode?: string;
    currency?: CurrencyCode;
    lockedExchangeRate?: number;
    lockedRateDate?: string;
    isRateLocked?: boolean;
  }) => void;
  onToggleSavedVehicle?: (vehicleId: string) => void;
  onSelectVehicle?: (vehicle: Vehicle) => void;
  onNotify?: (msg: string) => void;
  onOpenVesselTracking?: () => void;
  onOpenCustomerLogin: () => void;
}

export function CustomerPortalView({
  activeTab,
  onTabChange,
  profile,
  currency,
  settings,
  vehicles,
  sourcingRequests,
  quotations,
  orders,
  vessels = [],
  messages,
  documents,
  savedVehicleIds,
  prefillVehicle,
  onClearPrefillVehicle,
  onSaveProfile,
  onCreateSourcingRequest,
  onRespondQuotation,
  onSendOrderMessage,
  onOpenProforma,
  onToggleSavedVehicle,
  onSelectVehicle,
  onNotify,
  onOpenVesselTracking,
  onOpenCustomerLogin,
}: CustomerPortalViewProps) {
  const fmt = (usd: number) => formatMoney(usd, currency, settings.exchangeRates);

  // Email verification resend state
  const [resendingVerify, setResendingVerify] = useState(false);
  const [verifySent, setVerifySent] = useState(false);
  const needsEmailVerification = Boolean(auth.currentUser && !auth.currentUser.emailVerified);

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setResendingVerify(true);
    try {
      await sendEmailVerification(auth.currentUser);
      setVerifySent(true);
      onNotify?.('Verification email sent. Please check your inbox.');
    } catch {
      onNotify?.('Could not send verification email right now. Please try again shortly.');
    } finally {
      setResendingVerify(false);
    }
  };

  // Extended Profile & Consignee form state
  const [pName, setPName] = useState(profile?.displayName || '');
  const [pCompany, setPCompany] = useState(profile?.companyName || '');
  const [pPortId, setPPortId] = useState(profile?.defaultPortId || 'southampton-uk');
  const [pCountry, setPCountry] = useState(profile?.country || 'United Kingdom');
  const [pPhone, setPPhone] = useState(profile?.phone || '');
  const [pConsigneeName, setPConsigneeName] = useState(profile?.consigneeName || '');
  const [pAddress, setPAddress] = useState(profile?.consigneeAddress || '');
  const [pNotifyParty, setPNotifyParty] = useState(profile?.notifyParty || '');
  const [pDhlAddress, setPDhlAddress] = useState(profile?.dhlAddress || '');
  const [pVatNumber, setPVatNumber] = useState(profile?.vatNumber || '');
  const [pCompanyReg, setPCompanyReg] = useState(profile?.companyRegNumber || '');
  const [pPhoneError, setPPhoneError] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // KYC Upload state
  const [kycIdFile, setKycIdFile] = useState<File | null>(null);
  const [kycBizFile, setKycBizFile] = useState<File | null>(null);
  const [kycSubmitting, setKycSubmitting] = useState(false);
  const [kycError, setKycError] = useState('');
  const [kycSuccess, setKycSuccess] = useState('');

  // SWIFT Payment Receipt Upload state
  const [receiptOrderId, setReceiptOrderId] = useState('');
  const [receiptRef, setReceiptRef] = useState('');
  const [receiptNotes, setReceiptNotes] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptUploading, setReceiptUploading] = useState(false);
  const [receiptError, setReceiptError] = useState('');
  const [receiptSuccess, setReceiptSuccess] = useState('');

  useEffect(() => {
    if (!profile) return;
    setPName(profile.displayName || '');
    setPCompany(profile.companyName || '');
    setPPortId(profile.defaultPortId || 'southampton-uk');
    setPCountry(profile.country || 'United Kingdom');
    setPPhone(profile.phone || '');
    setPConsigneeName(profile.consigneeName || '');
    setPAddress(profile.consigneeAddress || '');
    setPNotifyParty(profile.notifyParty || '');
    setPDhlAddress(profile.dhlAddress || '');
    setPVatNumber(profile.vatNumber || '');
    setPCompanyReg(profile.companyRegNumber || '');
  }, [profile]);

  // Sourcing Wizard state (UK defaults)
  const [srMake, setSrMake] = useState('Toyota');
  const [srModel, setSrModel] = useState('');
  const [srYearMin, setSrYearMin] = useState(2020);
  const [srYearMax, setSrYearMax] = useState(2024);
  const [srMileageMax, setSrMileageMax] = useState(50000);
  const [srGrade, setSrGrade] = useState('4.5 or higher');
  const [srEngineCc, setSrEngineCc] = useState('2000 cc');
  const [srTrans, setSrTrans] = useState('Automatic');
  const [srFuel, setSrFuel] = useState('Hybrid');
  const [srColor, setSrColor] = useState('Pearl White / Silver');
  const [srQty, setSrQty] = useState(1);
  const [srMaxBudgetUsd, setSrMaxBudgetUsd] = useState(18000);
  const [srBudgetCurrency, setSrBudgetCurrency] = useState<CurrencyCode>(currency || 'GBP');
  const [srPortId, setSrPortId] = useState(profile?.defaultPortId || 'southampton-uk');
  const [srChannel, setSrChannel] = useState<'auction' | 'stock' | 'either'>('auction');
  const [srRefLinks, setSrRefLinks] = useState('');
  const [srNotes, setSrNotes] = useState('');
  const [srMaxBidAck, setSrMaxBidAck] = useState(false);
  const [submittingSr, setSubmittingSr] = useState(false);
  const [srError, setSrError] = useState('');

  // Pre-fill Sourcing Wizard when clicking "Bid / Quote" on a vehicle
  useEffect(() => {
    if (!prefillVehicle) return;
    setSrMake(prefillVehicle.make);
    setSrModel(`${prefillVehicle.model} ${prefillVehicle.trim}`.trim());
    setSrYearMin(prefillVehicle.year);
    setSrYearMax(prefillVehicle.year);
    setSrMileageMax(Math.max(40000, prefillVehicle.mileageKm + 10000));
    setSrGrade(`${prefillVehicle.auctionReport.exteriorGrade} or higher`);
    setSrEngineCc(`${prefillVehicle.engineCc} cc`);
    setSrTrans(prefillVehicle.transmission);
    setSrFuel(prefillVehicle.fuelType);
    setSrColor(prefillVehicle.exteriorColor);
    setSrMaxBudgetUsd(Math.round(prefillVehicle.fobPriceUsd * 1.05));
    setSrChannel(prefillVehicle.listingType === 'auction_listing' ? 'auction' : 'stock');
    setSrRefLinks(
      `Stock Ref: ${prefillVehicle.stockCode} (${prefillVehicle.auctionReport.auctionHouse} Lot #${prefillVehicle.auctionReport.lotNumber})`
    );
    setSrNotes(
      `Requesting official bidding quotation & inspection sheet translation for ${prefillVehicle.stockCode} (${prefillVehicle.year} ${prefillVehicle.make} ${prefillVehicle.model}, Chassis ${prefillVehicle.chassisCode}).`
    );
    onTabChange('sourcing');
  }, [prefillVehicle, onTabChange]);

  // Quotation approval/decline state
  const [decliningId, setDecliningId] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const [busyQuoteId, setBusyQuoteId] = useState<string | null>(null);

  // Strict customer data isolation on top of Firestore Security Rules
  const myRequests = useMemo(
    () => (profile ? sourcingRequests.filter((r) => r.customerId === profile.uid) : []),
    [sourcingRequests, profile]
  );
  const myQuotations = useMemo(
    () => (profile ? quotations.filter((q) => q.customerId === profile.uid) : []),
    [quotations, profile]
  );
  const myOrders = useMemo(
    () => (profile ? orders.filter((o) => o.customerId === profile.uid && !o.archived) : []),
    [orders, profile]
  );
  const myVisibleDocs = useMemo(
    () =>
      profile
        ? documents.filter(
            (d) =>
              d.customerId === profile.uid &&
              d.isCustomerVisible === true &&
              !PERMANENTLY_INTERNAL_DOC_TYPES.includes(d.docType) &&
              !d.archived
          )
        : [],
    [documents, profile]
  );
  const effectiveSavedIds = useMemo(
    () => savedVehicleIds ?? profile?.savedVehicleIds ?? [],
    [savedVehicleIds, profile?.savedVehicleIds]
  );
  const mySavedVehicles = useMemo(
    () => vehicles.filter((v) => effectiveSavedIds.includes(v.id) && v.status !== 'archived'),
    [vehicles, effectiveSavedIds]
  );

  // Order selection for tracking & messages
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [messageDraft, setMessageDraft] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  useEffect(() => {
    if (myOrders.length > 0 && !myOrders.some((o) => o.id === selectedOrderId)) {
      setSelectedOrderId(myOrders[0].id);
    }
    if (myOrders.length > 0 && !myOrders.some((o) => o.id === receiptOrderId)) {
      setReceiptOrderId(myOrders[0].id);
    }
  }, [myOrders, selectedOrderId, receiptOrderId]);

  const activeOrder = myOrders.find((o) => o.id === selectedOrderId) || myOrders[0] || null;
  const activeOrderVessel = useMemo(() => {
    if (!activeOrder || vessels.length === 0) return null;
    if (activeOrder.vesselId) {
      const byId = vessels.find((v) => v.id === activeOrder.vesselId);
      if (byId) return byId;
    }
    if (activeOrder.vesselMmsi) {
      const byMmsi = vessels.find((v) => v.mmsi === activeOrder.vesselMmsi);
      if (byMmsi) return byMmsi;
    }
    if (activeOrder.vesselName) {
      const needle = activeOrder.vesselName.trim().toLowerCase();
      return vessels.find((v) => v.name.trim().toLowerCase() === needle) || null;
    }
    return null;
  }, [activeOrder, vessels]);

  const activeOrderMessages = useMemo(
    () =>
      activeOrder && profile
        ? messages.filter(
            (m) =>
              m.orderId === activeOrder.id &&
              m.customerId === profile.uid &&
              m.isInternalStaffOnly === false
          )
        : [],
    [messages, activeOrder, profile]
  );

  // Overview computed KPIs
  const carsOnWater = useMemo(
    () => myOrders.filter((o) => o.milestone === 'shipped' || o.milestone === 'arrived_port'),
    [myOrders]
  );
  const totalBalanceDueUsd = useMemo(
    () =>
      myOrders.reduce((sum, o) => {
        const bal =
          typeof o.balanceUsd === 'number'
            ? o.balanceUsd
            : Math.max(0, (o.totalCifUsd || 0) - (o.paidUsd || 0));
        return sum + Math.max(0, bal);
      }, 0),
    [myOrders]
  );
  const pendingQuoteCount = myQuotations.filter((q) => q.status === 'sent').length;

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-5">
        <div className="w-12 h-12 rounded-xl bg-[#0B1B33] text-white flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h1 className="text-2xl font-bold text-[#111827]">Customer &amp; Dealer Portal</h1>
        <p className="text-sm text-[#6B7280]">
          Sign in with your verified account to manage sourcing requests, authorize auction bid
          ceilings, track live shipments, upload payment receipts, and download export documents.
        </p>
        <button
          type="button"
          onClick={onOpenCustomerLogin}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#C8102E] rounded-lg hover:bg-[#A30D25] cursor-pointer"
        >
          <Building2 className="w-4 h-4" />
          Sign In to Portal
        </button>
      </div>
    );
  }

  const navItems: {
    id: CustomerPortalTab;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'orders', label: 'My Orders & Tracking', icon: Ship, badge: myOrders.length || undefined },
    {
      id: 'quotations',
      label: 'Quotes & Bids',
      icon: Gavel,
      badge: pendingQuoteCount || myQuotations.length || undefined,
    },
    { id: 'sourcing', label: 'Request a Car', icon: ClipboardList, badge: myRequests.length || undefined },
    { id: 'documents', label: 'Documents', icon: FileCheck2, badge: myVisibleDocs.length || undefined },
    { id: 'payments', label: 'Payments', icon: CreditCard },
    { id: 'saved', label: 'Saved Cars', icon: Heart, badge: mySavedVehicles.length || undefined },
    { id: 'messages', label: 'Messages', icon: MessageSquare },
    { id: 'profile', label: 'Profile & KYC', icon: UserCircle2 },
  ];

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setPPhoneError('');
    if (pPhone.trim() && !isValidIntlPhone(pPhone)) {
      setPPhoneError('Enter a valid international phone number (e.g. +44 7700 900000).');
      return;
    }
    setSavingProfile(true);
    try {
      await onSaveProfile({
        displayName: pName.trim(),
        companyName: pCompany.trim(),
        country: pCountry,
        defaultPortId: pPortId,
        phone: pPhone.trim(),
        consigneeName: pConsigneeName.trim(),
        consigneeAddress: pAddress.trim(),
        notifyParty: pNotifyParty.trim(),
        dhlAddress: pDhlAddress.trim(),
        vatNumber: pVatNumber.trim(),
        companyRegNumber: pCompanyReg.trim(),
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleKycSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setKycError('');
    setKycSuccess('');
    if (!kycIdFile) {
      setKycError('Please attach a clear photo or PDF of your Passport or Photo ID.');
      return;
    }
    setKycSubmitting(true);
    try {
      const idUpload = await uploadFileAsset(`kyc/${profile.uid}`, kycIdFile);
      let bizUrl = '';
      let bizName = '';
      if (kycBizFile) {
        const bizUpload = await uploadFileAsset(`kyc/${profile.uid}`, kycBizFile);
        bizUrl = bizUpload.url;
        bizName = bizUpload.fileName;
      }
      await submitCustomerKyc({
        customerId: profile.uid,
        customerName: pName.trim() || profile.displayName,
        companyName: pCompany.trim() || profile.companyName,
        idDocumentUrl: idUpload.url,
        idDocumentName: idUpload.fileName,
        businessDocUrl: bizUrl,
        businessDocName: bizName,
        vatNumber: pVatNumber.trim(),
        companyRegNumber: pCompanyReg.trim(),
      });
      setKycIdFile(null);
      setKycBizFile(null);
      setKycSuccess('KYC documents submitted for verification.');
      onNotify?.('KYC documents uploaded and queued for review.');
    } catch (err) {
      setKycError(err instanceof Error ? err.message : 'Unable to upload KYC documents.');
    } finally {
      setKycSubmitting(false);
    }
  };

  const handleReceiptSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReceiptError('');
    setReceiptSuccess('');
    const targetOrder = myOrders.find((o) => o.id === receiptOrderId);
    if (!targetOrder) {
      setReceiptError('Please select an order for this payment receipt.');
      return;
    }
    if (!receiptFile) {
      setReceiptError('Please select your SWIFT / bank wire receipt (PDF or image).');
      return;
    }
    setReceiptUploading(true);
    try {
      const uploaded = await uploadFileAsset(`receipts/${profile.uid}`, receiptFile);
      await createVaultDocument({
        orderId: targetOrder.id,
        orderNumber: targetOrder.orderNumber,
        customerId: profile.uid,
        title: `SWIFT Payment Receipt${receiptRef.trim() ? ` (${receiptRef.trim()})` : ''}`,
        docType: 'payment_receipt',
        fileName: uploaded.fileName,
        fileUrl: uploaded.url,
        uploadedByName: profile.displayName,
        notes: receiptNotes.trim() || `Uploaded by customer for ${targetOrder.orderNumber}`,
        actorRole: profile.role,
      });
      setReceiptRef('');
      setReceiptNotes('');
      setReceiptFile(null);
      setReceiptSuccess('SWIFT receipt uploaded to Accounts for verification.');
      onNotify?.(`Payment receipt uploaded for ${targetOrder.orderNumber}`);
    } catch (err) {
      setReceiptError(err instanceof Error ? err.message : 'Unable to upload payment receipt.');
    } finally {
      setReceiptUploading(false);
    }
  };

  const handleSourcingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSrError('');
    if (!srMake.trim() || !srModel.trim()) {
      setSrError('Please specify both target Make and Model.');
      return;
    }
    if (!srMaxBidAck) {
      setSrError(
        'You must accept the Maximum Bid Ceiling authorization clause before submitting a sourcing request.'
      );
      return;
    }
    const targetPort = getPortById(srPortId);
    setSubmittingSr(true);
    try {
      await onCreateSourcingRequest({
        make: srMake.trim(),
        model: srModel.trim(),
        yearMin: Number(srYearMin),
        yearMax: Number(srYearMax),
        mileageMaxKm: Number(srMileageMax),
        gradePref: srGrade,
        engineCc: srEngineCc,
        transmission: srTrans,
        fuelType: srFuel,
        colorPref: srColor,
        quantity: Number(srQty),
        maxBudgetUsd: Number(srMaxBudgetUsd),
        budgetCurrency: srBudgetCurrency,
        destinationCountry: targetPort.country,
        destinationPortId: targetPort.id,
        sourcingChannel: srChannel,
        referenceLinks: srRefLinks,
        notes: srNotes,
        maxBidAcknowledged: true,
      });
      setSrModel('');
      setSrRefLinks('');
      setSrNotes('');
      setSrMaxBidAck(false);
      onClearPrefillVehicle();
    } catch (err) {
      setSrError(err instanceof Error ? err.message : 'Unable to submit sourcing request.');
    } finally {
      setSubmittingSr(false);
    }
  };

  const handleMessageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || !messageDraft.trim()) return;
    setSendingMsg(true);
    try {
      await onSendOrderMessage(activeOrder.id, messageDraft.trim());
      setMessageDraft('');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleDocAccess = (docRecord: ExportDocument, action: 'view' | 'download') => {
    void logDocumentCustomerAccess({
      docRecord,
      viewerUid: profile.uid,
      viewerName: profile.displayName,
      action,
    });
  };

  const hasBankDetails = Boolean(
    settings.bankName?.trim() && settings.accountNumber?.trim() && settings.swiftCode?.trim()
  );
  const kycStatusLabel =
    profile.kycStatus === 'approved' || profile.verified
      ? 'Approved'
      : profile.kycStatus === 'under_review'
        ? 'Under Review'
        : profile.kycStatus === 'rejected'
          ? 'Rejected'
          : 'Pending';
  const kycBadgeTone =
    kycStatusLabel === 'Approved'
      ? 'green'
      : kycStatusLabel === 'Rejected'
        ? 'red'
        : kycStatusLabel === 'Under Review'
          ? 'blue'
          : 'amber';

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F7F8FA] flex flex-col lg:flex-row">
      {/* Left Navigation Sidebar (#0B1B33 Navy matching Admin Console) */}
      <aside className="lg:w-64 bg-[#0B1B33] text-white shrink-0 flex flex-col">
        <div className="p-5 border-b border-white/10 space-y-1.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-red-400">
            Buyer Portal
          </div>
          <div className="text-base font-bold text-white truncate">
            {profile.companyName || profile.displayName}
          </div>
          <div className="text-xs text-slate-300 truncate">{profile.email}</div>
          <div className="pt-1.5">
            <StatusBadge label={`KYC: ${kycStatusLabel}`} tone={kycBadgeTone} />
          </div>
        </div>

        {/* Desktop Vertical Navigation / Mobile Horizontal Scroll */}
        <nav className="p-2.5 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#C8102E] text-white font-semibold'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 text-xs rounded-full tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-white/10 text-slate-200'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Default Port Summary (Desktop) */}
        <div className="hidden lg:block mt-auto p-4 border-t border-white/10 text-xs text-slate-300 space-y-1">
          <div className="text-slate-400">Default Discharge Port</div>
          <div className="font-semibold text-white">
            {getPortById(profile.defaultPortId || 'southampton-uk').name},{' '}
            {profile.country || 'United Kingdom'}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-6xl space-y-6">
        {/* Email Verification Banner */}
        {needsEmailVerification && (
          <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" />
              <span>
                Please verify your email address (<strong>{profile.email}</strong>) to receive
                official quotation and shipping notifications.
              </span>
            </div>
            <button
              type="button"
              disabled={resendingVerify || verifySent}
              onClick={() => void handleResendVerification()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1B33] hover:bg-slate-800 text-white font-semibold disabled:opacity-60 cursor-pointer"
            >
              {resendingVerify && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <Mail className="w-3.5 h-3.5" />
              <span>{verifySent ? 'Verification Email Sent' : 'Resend Verification Email'}</span>
            </button>
          </div>
        )}

        {/* ===================================================================
            SECTION 1: OVERVIEW
        =================================================================== */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-[#111827]">
                Welcome back, {profile.displayName}
              </h1>
              <p className="text-sm text-[#6B7280] mt-1">
                Live overview of your orders, quotes, documents, and saved vehicles.
              </p>
            </div>

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              <button
                type="button"
                onClick={() => onTabChange('orders')}
                className="auzio-card p-4 text-left hover:border-[#0B1B33] transition-colors cursor-pointer"
              >
                <div className="text-xs font-medium text-[#6B7280]">Cars on Water</div>
                <div className="text-2xl font-bold text-[#111827] mt-1 tabular-nums">
                  {carsOnWater.length}
                </div>
                <div className="text-xs text-[#6B7280] mt-1 truncate">
                  {carsOnWater[0]?.vesselName
                    ? `${carsOnWater[0].vesselName}${carsOnWater[0].etaDate ? ` · ETA ${formatDate(carsOnWater[0].etaDate)}` : ''}`
                    : `${myOrders.length} total order${myOrders.length === 1 ? '' : 's'}`}
                </div>
              </button>

              <button
                type="button"
                onClick={() => onTabChange('payments')}
                className="auzio-card p-4 text-left hover:border-[#0B1B33] transition-colors cursor-pointer"
              >
                <div className="text-xs font-medium text-[#6B7280]">Balance Due</div>
                <div className="text-2xl font-bold text-[#111827] mt-1 tabular-nums">
                  {fmt(totalBalanceDueUsd)}
                </div>
                <div className="text-xs text-[#6B7280] mt-1">Across open orders</div>
              </button>

              <button
                type="button"
                onClick={() => onTabChange('documents')}
                className="auzio-card p-4 text-left hover:border-[#0B1B33] transition-colors cursor-pointer"
              >
                <div className="text-xs font-medium text-[#6B7280]">Ready Documents</div>
                <div className="text-2xl font-bold text-[#111827] mt-1 tabular-nums">
                  {myVisibleDocs.length}
                </div>
                <div className="text-xs text-[#6B7280] mt-1">Released to your vault</div>
              </button>

              <button
                type="button"
                onClick={() => onTabChange('quotations')}
                className="auzio-card p-4 text-left hover:border-[#0B1B33] transition-colors cursor-pointer"
              >
                <div className="text-xs font-medium text-[#6B7280]">Active Quotes</div>
                <div className="text-2xl font-bold text-[#111827] mt-1 tabular-nums">
                  {pendingQuoteCount}
                </div>
                <div className="text-xs text-[#6B7280] mt-1">
                  {myQuotations.length} total issued
                </div>
              </button>

              <button
                type="button"
                onClick={() => onTabChange('saved')}
                className="auzio-card p-4 text-left hover:border-[#0B1B33] transition-colors cursor-pointer"
              >
                <div className="text-xs font-medium text-[#6B7280]">Saved Cars</div>
                <div className="text-2xl font-bold text-[#111827] mt-1 tabular-nums">
                  {mySavedVehicles.length}
                </div>
                <div className="text-xs text-[#6B7280] mt-1">Shortlisted vehicles</div>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Recent Orders Table */}
              <div className="lg:col-span-8 auzio-card overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E5E7EB] flex items-center justify-between">
                  <h2 className="text-base font-semibold text-[#111827]">Recent Orders</h2>
                  <button
                    type="button"
                    onClick={() => onTabChange('orders')}
                    className="text-xs font-semibold text-[#C8102E] hover:underline cursor-pointer"
                  >
                    View All Orders
                  </button>
                </div>
                {myOrders.length === 0 ? (
                  <div className="p-6">
                    <EmptyState
                      icon={<Ship className="w-5 h-5" />}
                      title="No orders yet"
                      description="Submit a car sourcing request or approve a quote to start your first export order."
                      actionLabel="Request a Car"
                      onAction={() => onTabChange('sourcing')}
                    />
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F7F8FA] text-[#6B7280] border-b border-[#E5E7EB]">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Order</th>
                          <th className="px-4 py-3 font-semibold">Vehicle</th>
                          <th className="px-4 py-3 font-semibold">Stage</th>
                          <th className="px-4 py-3 font-semibold text-right">CIF Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E7EB]">
                        {myOrders.slice(0, 5).map((ord) => (
                          <tr
                            key={ord.id}
                            onClick={() => {
                              setSelectedOrderId(ord.id);
                              onTabChange('orders');
                            }}
                            className="hover:bg-[#F7F8FA] cursor-pointer"
                          >
                            <td className="px-4 py-3 font-semibold text-[#111827] tabular-nums">
                              {ord.orderNumber}
                            </td>
                            <td className="px-4 py-3 text-[#111827]">{ord.vehicleTitle}</td>
                            <td className="px-4 py-3">
                              <StatusBadge
                                label={
                                  TRADE_MILESTONE_META[ord.milestone]?.label ||
                                  ord.milestone.replace(/_/g, ' ')
                                }
                                tone={
                                  ord.milestone === 'completed'
                                    ? 'green'
                                    : ord.milestone === 'shipped' || ord.milestone === 'arrived_port'
                                      ? 'blue'
                                      : 'amber'
                                }
                              />
                            </td>
                            <td className="px-4 py-3 text-right font-semibold text-[#111827] tabular-nums">
                              {fmt(ord.totalCifUsd)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Real Assigned Representative / Export Desk Card */}
              <div className="lg:col-span-4 space-y-4">
                <div className="auzio-card p-5 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#C8102E]">
                    <UserCheck className="w-4 h-4" />
                    <span>
                      {profile.assignedRepName ? 'Your Account Representative' : 'Export Desk Contact'}
                    </span>
                  </div>
                  {profile.assignedRepName ? (
                    <>
                      <div className="text-base font-bold text-[#111827]">
                        {profile.assignedRepName}
                      </div>
                      {profile.assignedRepEmail && (
                        <a
                          href={`mailto:${profile.assignedRepEmail}`}
                          className="block text-xs text-[#2563EB] hover:underline"
                        >
                          {profile.assignedRepEmail}
                        </a>
                      )}
                      <p className="text-xs text-[#6B7280] leading-relaxed">
                        Your dedicated coordinator for auction sheet translations, bidding
                        authorizations, and shipping schedules.
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="text-base font-bold text-[#111827]">
                        {settings.companyName || 'Auzio Traders'} Export Desk
                      </div>
                      {settings.supportEmail && (
                        <a
                          href={`mailto:${settings.supportEmail}`}
                          className="block text-xs text-[#2563EB] hover:underline"
                        >
                          {settings.supportEmail}
                        </a>
                      )}
                      {(settings.whatsappNumber || settings.whatsappPhone || settings.phone) && (
                        <div className="text-xs text-[#6B7280] tabular-nums">
                          {settings.whatsappNumber || settings.whatsappPhone || settings.phone}
                        </div>
                      )}
                      <p className="text-xs text-[#6B7280] leading-relaxed">
                        A dedicated representative will be assigned once you submit a sourcing
                        request or quotation.
                      </p>
                    </>
                  )}
                </div>

                {kycStatusLabel !== 'Approved' && (
                  <div className="auzio-card p-5 space-y-2.5 bg-amber-50/50 border-amber-200">
                    <div className="text-xs font-semibold text-[#111827] flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#D97706]" />
                      <span>Complete Importer Verification</span>
                    </div>
                    <p className="text-xs text-[#6B7280] leading-relaxed">
                      Upload your Photo ID and dealer details so our team can authorize live auction
                      bidding and release Bills of Lading smoothly.
                    </p>
                    <button
                      type="button"
                      onClick={() => onTabChange('profile')}
                      className="text-xs font-semibold text-[#C8102E] hover:underline cursor-pointer"
                    >
                      Go to Profile &amp; KYC &rarr;
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================
            SECTION 2: MY ORDERS & LIVE TRACKING
        =================================================================== */}
        {activeTab === 'orders' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-[#111827]">My Orders &amp; Live Tracking</h1>
              <p className="text-sm text-[#6B7280] mt-1">
                Follow every export stage from purchase through sea transit and port arrival.
              </p>
            </div>

            {myOrders.length === 0 ? (
              <div className="auzio-card p-8">
                <EmptyState
                  icon={<Package className="w-5 h-5" />}
                  title="No active export orders"
                  description="Once you approve a quotation and our team confirms your order, live 14-stage tracking will appear here."
                  actionLabel="View Quotes & Bids"
                  onAction={() => onTabChange('quotations')}
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Order Selector List */}
                <div className="lg:col-span-4 space-y-2.5">
                  {myOrders.map((ord) => {
                    const selected = activeOrder?.id === ord.id;
                    return (
                      <button
                        key={ord.id}
                        type="button"
                        onClick={() => setSelectedOrderId(ord.id)}
                        className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer space-y-1.5 ${
                          selected
                            ? 'bg-[#0B1B33] text-white border-[#0B1B33]'
                            : 'bg-white text-[#111827] border-[#E5E7EB] hover:border-[#0B1B33]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold tabular-nums">{ord.orderNumber}</span>
                          <span className={selected ? 'text-red-300' : 'text-[#6B7280]'}>
                            {TRADE_MILESTONE_META[ord.milestone]?.label || ord.milestone}
                          </span>
                        </div>
                        <div className="text-sm font-bold truncate">{ord.vehicleTitle}</div>
                        <div
                          className={`text-xs tabular-nums ${
                            selected ? 'text-slate-300' : 'text-[#6B7280]'
                          }`}
                        >
                          {ord.destinationPortName} · {fmt(ord.totalCifUsd)}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Selected Order Detail + 14-Stage Timeline + Vessel Map */}
                {activeOrder && (
                  <div className="lg:col-span-8 space-y-5">
                    <div className="auzio-card p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E7EB] pb-4">
                        <div>
                          <div className="text-xs font-semibold text-[#C8102E] tabular-nums">
                            {activeOrder.orderNumber} · Tracking {activeOrder.trackingCode}
                          </div>
                          <h2 className="text-lg font-bold text-[#111827] mt-0.5">
                            {activeOrder.vehicleTitle}
                          </h2>
                          <div className="text-xs text-[#6B7280] mt-0.5">
                            Destination: {activeOrder.destinationPortName}
                            {activeOrder.containerNumber
                              ? ` · Container ${activeOrder.containerNumber}`
                              : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const matchedVehicle = vehicles.find(
                                (v) => v.id === activeOrder.vehicleId
                              );
                              const fallbackVehicle: Vehicle = matchedVehicle || {
                                id: activeOrder.vehicleId || activeOrder.id,
                                stockCode: activeOrder.vehicleStockCode,
                                listingType: activeOrder.listingType || 'auzio_stock',
                                auctionDate: '',
                                make: activeOrder.vehicleTitle.split(' ')[1] || 'Vehicle',
                                model: activeOrder.vehicleTitle,
                                trim: '',
                                year: Number(activeOrder.vehicleTitle.slice(0, 4)) || 2022,
                                chassisCode: '',
                                mileageKm: 0,
                                engineCc: 0,
                                fuelType: 'Hybrid',
                                transmission: 'Automatic',
                                drivetrain: '2WD',
                                steering: 'RHD',
                                exteriorColor: '',
                                bodyType: 'SUV',
                                fobPriceUsd: activeOrder.fobUsd,
                                volumeM3: 14,
                                originPort: 'Yokohama',
                                status: 'sold',
                                featured: false,
                                images: [],
                                features: [],
                                auctionReport: {
                                  auctionHouse: 'Export Order',
                                  lotNumber: activeOrder.orderNumber,
                                  exteriorGrade: '4.5',
                                  interiorGrade: 'B',
                                  inspectorNotes: '',
                                  inspectionDate: '',
                                  mechanicalStatus: {
                                    engine: 'Checked',
                                    transmission: 'Checked',
                                    suspension: 'Checked',
                                    airConditioning: 'Checked',
                                    frame: 'Checked',
                                  },
                                  panelMarks: {},
                                },
                              };
                              const cif: CifBreakdown = calculateCif({
                                fobUsd: activeOrder.fobUsd,
                                volumeM3: fallbackVehicle.volumeM3,
                                portId: activeOrder.destinationPortId,
                                shippingMethod: activeOrder.shippingMethod,
                                includeInsurance: activeOrder.insuranceUsd > 0,
                              });
                              onOpenProforma({
                                vehicle: fallbackVehicle,
                                cif: {
                                  ...cif,
                                  fobUsd: activeOrder.fobUsd,
                                  freightUsd: activeOrder.freightUsd,
                                  inspectionUsd: activeOrder.inspectionUsd,
                                  insuranceUsd: activeOrder.insuranceUsd,
                                  totalCifUsd: activeOrder.totalCifUsd,
                                },
                                trackingCode: activeOrder.trackingCode,
                                currency: activeOrder.lockedCurrency || activeOrder.currency,
                                lockedExchangeRate: activeOrder.lockedExchangeRate,
                                lockedRateDate: activeOrder.lockedRateDate,
                                isRateLocked: Boolean(activeOrder.lockedExchangeRate),
                              });
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#111827] bg-white border border-[#E5E7EB] hover:border-[#0B1B33] rounded-lg cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5 text-[#C8102E]" />
                            Proforma Invoice
                          </button>
                          {onOpenVesselTracking && (
                            <button
                              type="button"
                              onClick={onOpenVesselTracking}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0B1B33] hover:bg-slate-800 rounded-lg cursor-pointer"
                            >
                              <Radio className="w-3.5 h-3.5 text-red-400" />
                              Full Vessel Map
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Key Shipment Metadata */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div className="p-3 rounded-lg bg-[#F7F8FA] border border-[#E5E7EB]">
                          <div className="text-[#6B7280]">Vessel / Voyage</div>
                          <div className="font-semibold text-[#111827] mt-0.5 truncate">
                            {activeOrder.vesselName || 'Pending Booking'}
                          </div>
                        </div>
                        <div className="p-3 rounded-lg bg-[#F7F8FA] border border-[#E5E7EB]">
                          <div className="text-[#6B7280]">Bill of Lading</div>
                          <div className="font-semibold text-[#111827] mt-0.5 tabular-nums truncate">
                            {activeOrder.blNumber || 'Pending Issue'}
                          </div>
                        </div>
                        <div className="p-3 rounded-lg bg-[#F7F8FA] border border-[#E5E7EB]">
                          <div className="text-[#6B7280]">ETD / ETA</div>
                          <div className="font-semibold text-[#111827] mt-0.5 tabular-nums">
                            {activeOrder.etdDate ? formatDate(activeOrder.etdDate) : 'TBD'} →{' '}
                            {activeOrder.etaDate ? formatDate(activeOrder.etaDate) : 'TBD'}
                          </div>
                        </div>
                        <div className="p-3 rounded-lg bg-[#F7F8FA] border border-[#E5E7EB]">
                          <div className="text-[#6B7280]">Balance Due</div>
                          <div className="font-semibold text-[#111827] mt-0.5 tabular-nums">
                            {fmt(
                              typeof activeOrder.balanceUsd === 'number'
                                ? activeOrder.balanceUsd
                                : Math.max(0, activeOrder.totalCifUsd - (activeOrder.paidUsd || 0))
                            )}
                          </div>
                        </div>
                      </div>

                      {/* 14-Stage Trade Milestone Timeline */}
                      <div className="space-y-2.5 pt-2">
                        <div className="text-xs font-semibold text-[#111827]">
                          14-Stage Export Progress
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                          {TRADE_MILESTONE_ORDER.map((step, idx) => {
                            const currentIdx = TRADE_MILESTONE_ORDER.indexOf(activeOrder.milestone);
                            const done = idx < currentIdx;
                            const current = idx === currentIdx;
                            return (
                              <div
                                key={step}
                                className={`px-2.5 py-2 rounded-lg border text-xs flex items-center gap-2 ${
                                  current
                                    ? 'bg-[#0B1B33] text-white border-[#0B1B33] font-semibold'
                                    : done
                                      ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                                      : 'bg-[#F7F8FA] text-[#6B7280] border-[#E5E7EB]'
                                }`}
                              >
                                <span
                                  className={`w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${
                                    current
                                      ? 'bg-[#C8102E] text-white'
                                      : done
                                        ? 'bg-[#16A34A] text-white'
                                        : 'bg-[#E5E7EB] text-[#6B7280]'
                                  }`}
                                >
                                  {idx + 1}
                                </span>
                                <span className="truncate">
                                  {TRADE_MILESTONE_META[step]?.label || step}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Live Vessel Map when assigned */}
                    {activeOrderVessel && (
                      <div className="auzio-card overflow-hidden">
                        <div className="px-5 py-3 border-b border-[#E5E7EB] flex items-center justify-between text-xs">
                          <span className="font-semibold text-[#111827] flex items-center gap-2">
                            <Ship className="w-4 h-4 text-[#C8102E]" />
                            Live Vessel Position — {activeOrderVessel.name}
                          </span>
                          <span className="text-[#6B7280]">
                            {getVesselFreshness(activeOrderVessel).label}
                          </span>
                        </div>
                        <div className="h-72">
                          <VesselLeafletMap
                            vessels={[activeOrderVessel]}
                            selectedVesselId={activeOrderVessel.id}
                            onSelectVessel={() => {}}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ===================================================================
            SECTION 3: QUOTES & MAXIMUM BID AUTHORIZATION
        =================================================================== */}
        {activeTab === 'quotations' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl font-bold text-[#111827]">Quotes &amp; Bid Authorizations</h1>
              <p className="text-sm text-[#6B7280] mt-1">
                Review itemized CIF breakdowns and authorize your Maximum Bid Ceiling before live
                bidding.
              </p>
            </div>

            {myQuotations.length === 0 ? (
              <div className="auzio-card p-8">
                <EmptyState
                  icon={<Gavel className="w-5 h-5" />}
                  title="No quotations issued yet"
                  description="Submit a car sourcing request to receive an itemized CIF quotation and Maximum Bid Ceiling."
                  actionLabel="Request a Car"
                  onAction={() => onTabChange('sourcing')}
                />
              </div>
            ) : (
              myQuotations.map((q) => (
                <div key={q.id} className="auzio-card overflow-hidden">
                  <div className="px-5 py-4 bg-[#F7F8FA] border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-[#C8102E] tabular-nums">
                        {q.quoteNumber} · Stock/Lot {q.stockCode} · Valid until{' '}
                        {formatDate(q.validUntil)}
                      </div>
                      <h3 className="text-base font-bold text-[#111827] mt-0.5">
                        {q.vehicleTitle}
                      </h3>
                      <div className="text-xs text-[#6B7280]">
                        Destination: {q.destinationPortName} · Prepared by {q.preparedByName}
                      </div>
                    </div>
                    <StatusBadge
                      label={q.status.toUpperCase()}
                      tone={
                        q.status === 'approved'
                          ? 'green'
                          : q.status === 'declined'
                            ? 'red'
                            : 'amber'
                      }
                    />
                  </div>

                  <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-7 space-y-2 text-xs">
                      <div className="font-semibold text-[#111827] mb-2">
                        Itemized Trade Cost Breakdown
                      </div>
                      {[
                        { label: 'Vehicle FOB / Auction Hammer', tag: 'ESTIMATE', val: q.fobVehicleUsd },
                        { label: 'Auction & Buying Service Fee', tag: 'FIXED', val: q.auctionFeeUsd },
                        { label: 'Export Deregistration & Customs Docs', tag: 'FIXED', val: q.exportDocsUsd },
                        { label: 'Pre-Export Inspection', tag: 'FIXED', val: q.jevicInspectionUsd },
                        { label: `Ocean Freight to ${q.destinationPortName}`, tag: 'ESTIMATE', val: q.seaFreightUsd },
                        { label: 'Marine Transit Insurance', tag: 'FIXED', val: q.marineInsuranceUsd },
                      ].map((row) => (
                        <div
                          key={row.label}
                          className="flex justify-between py-1.5 border-b border-[#E5E7EB]"
                        >
                          <span className="text-[#6B7280]">
                            {row.label}{' '}
                            <span
                              className={`text-[11px] font-medium ${
                                row.tag === 'ESTIMATE' ? 'text-[#C8102E]' : 'text-[#6B7280]'
                              }`}
                            >
                              ({row.tag})
                            </span>
                          </span>
                          <span className="font-semibold text-[#111827] tabular-nums">
                            {fmt(row.val)}
                          </span>
                        </div>
                      ))}
                      <div className="flex justify-between pt-2 text-sm font-bold text-[#111827]">
                        <span>Estimated Total Landed CIF</span>
                        <span className="tabular-nums">{fmt(q.totalCifUsd)}</span>
                      </div>
                      {q.notes && <p className="text-xs text-[#6B7280] pt-2">{q.notes}</p>}
                    </div>

                    <div className="lg:col-span-5 bg-[#F7F8FA] border border-[#E5E7EB] rounded-xl p-5 flex flex-col justify-between space-y-4">
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-[#111827] flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-[#C8102E]" />
                          Authorized Maximum Bid Ceiling
                        </div>
                        <div className="text-2xl font-bold tabular-nums text-[#111827]">
                          {fmt(q.authorizedMaxBidUsd)}
                        </div>
                        <p className="text-xs text-[#6B7280] leading-relaxed">
                          Staff are strictly blocked from entering any auction bid above this
                          ceiling.
                        </p>
                      </div>

                      {q.status === 'sent' ? (
                        <div className="space-y-2.5">
                          <button
                            type="button"
                            disabled={busyQuoteId === q.id}
                            onClick={async () => {
                              setBusyQuoteId(q.id);
                              try {
                                await onRespondQuotation({ quotation: q, decision: 'approved' });
                              } finally {
                                setBusyQuoteId(null);
                              }
                            }}
                            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-white bg-[#16A34A] hover:bg-emerald-700 rounded-lg disabled:opacity-60 cursor-pointer"
                          >
                            {busyQuoteId === q.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-4 h-4" />
                            )}
                            Approve &amp; Authorize Max Bid Ceiling
                          </button>

                          {decliningId === q.id ? (
                            <div className="space-y-2 pt-1">
                              <input
                                type="text"
                                value={declineReason}
                                onChange={(e) => setDeclineReason(e.target.value)}
                                placeholder="Reason for declining (optional)..."
                                className="auzio-input text-xs"
                              />
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={busyQuoteId === q.id}
                                  onClick={async () => {
                                    setBusyQuoteId(q.id);
                                    try {
                                      await onRespondQuotation({
                                        quotation: q,
                                        decision: 'declined',
                                        declineReason,
                                      });
                                      setDecliningId(null);
                                      setDeclineReason('');
                                    } finally {
                                      setBusyQuoteId(null);
                                    }
                                  }}
                                  className="flex-1 py-2 text-xs font-semibold text-white bg-[#DC2626] rounded-lg cursor-pointer"
                                >
                                  Confirm Decline
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDecliningId(null)}
                                  className="px-3 py-2 text-xs font-semibold text-[#111827] bg-white border border-[#E5E7EB] rounded-lg cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setDecliningId(q.id)}
                              className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-[#6B7280] bg-white border border-[#E5E7EB] hover:border-[#DC2626] hover:text-[#DC2626] rounded-lg cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Decline Quotation
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="text-xs text-[#6B7280]">
                          {q.status === 'approved'
                            ? `Authorized${q.approvedAt ? ` on ${formatDate(q.approvedAt)}` : ''}.`
                            : q.declineReason
                              ? `Declined: ${q.declineReason}`
                              : 'Quotation declined.'}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* ===================================================================
            SECTION 4: REQUEST A CAR (SOURCING WIZARD)
        =================================================================== */}
        {activeTab === 'sourcing' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-[#111827]">Request a Car</h1>
              <p className="text-sm text-[#6B7280] mt-1">
                Tell us your target specifications and maximum budget. Our buyers will shortlist
                inspected Japanese auction or stock vehicles.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form onSubmit={handleSourcingSubmit} className="lg:col-span-7 auzio-card p-6 space-y-5">
                <div className="flex items-start justify-between gap-3 border-b border-[#E5E7EB] pb-3">
                  <div>
                    <h2 className="text-base font-bold text-[#111827] flex items-center gap-2">
                      <Gavel className="w-4 h-4 text-[#C8102E]" />
                      Vehicle Sourcing &amp; Auction Bid Request
                    </h2>
                    <p className="text-xs text-[#6B7280] mt-0.5">
                      Default destination: Southampton / Liverpool UK or select any port worldwide.
                    </p>
                  </div>
                  {prefillVehicle && (
                    <button
                      type="button"
                      onClick={onClearPrefillVehicle}
                      className="text-xs font-semibold text-[#C8102E] hover:underline cursor-pointer shrink-0"
                    >
                      Clear Pre-fill
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">Make *</label>
                    <input
                      type="text"
                      required
                      value={srMake}
                      onChange={(e) => setSrMake(e.target.value)}
                      placeholder="Toyota, Honda, Nissan..."
                      className="auzio-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Model &amp; Trim *
                    </label>
                    <input
                      type="text"
                      required
                      value={srModel}
                      onChange={(e) => setSrModel(e.target.value)}
                      placeholder="Alphard Hybrid, Prius, Yaris..."
                      className="auzio-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Year Range (Min – Max)
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        min={1990}
                        max={2027}
                        value={srYearMin}
                        onChange={(e) => setSrYearMin(Number(e.target.value))}
                        className="auzio-input tabular-nums"
                      />
                      <input
                        type="number"
                        min={1990}
                        max={2027}
                        value={srYearMax}
                        onChange={(e) => setSrYearMax(Number(e.target.value))}
                        className="auzio-input tabular-nums"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Max Mileage (km)
                    </label>
                    <input
                      type="number"
                      min={5000}
                      step={5000}
                      value={srMileageMax}
                      onChange={(e) => setSrMileageMax(Number(e.target.value))}
                      className="auzio-input tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Auction Grade Preference
                    </label>
                    <select
                      value={srGrade}
                      onChange={(e) => setSrGrade(e.target.value)}
                      className="auzio-input"
                    >
                      <option value="5 / S">Grade 5 / S (Near New)</option>
                      <option value="4.5 or higher">Grade 4.5 or higher</option>
                      <option value="4 or higher">Grade 4 or higher</option>
                      <option value="3.5 or higher">Grade 3.5 or higher</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">Engine CC</label>
                    <input
                      type="text"
                      value={srEngineCc}
                      onChange={(e) => setSrEngineCc(e.target.value)}
                      placeholder="1500 cc / 2000 cc"
                      className="auzio-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Transmission &amp; Fuel
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={srTrans}
                        onChange={(e) => setSrTrans(e.target.value)}
                        className="auzio-input text-xs"
                      >
                        <option value="Automatic">Automatic</option>
                        <option value="CVT">CVT</option>
                        <option value="Manual">Manual</option>
                      </select>
                      <select
                        value={srFuel}
                        onChange={(e) => setSrFuel(e.target.value)}
                        className="auzio-input text-xs"
                      >
                        <option value="Hybrid">Hybrid</option>
                        <option value="Petrol">Petrol</option>
                        <option value="Diesel">Diesel</option>
                        <option value="Electric">Electric</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Color &amp; Quantity
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={srColor}
                        onChange={(e) => setSrColor(e.target.value)}
                        className="col-span-2 auzio-input text-xs"
                      />
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={srQty}
                        onChange={(e) => setSrQty(Number(e.target.value))}
                        className="auzio-input text-xs tabular-nums"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Max Budget Ceiling (USD Equiv.) *
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="number"
                        required
                        min={1000}
                        step={500}
                        value={srMaxBudgetUsd}
                        onChange={(e) => setSrMaxBudgetUsd(Number(e.target.value))}
                        className="col-span-2 auzio-input tabular-nums font-semibold"
                      />
                      <select
                        value={srBudgetCurrency}
                        onChange={(e) => setSrBudgetCurrency(e.target.value as CurrencyCode)}
                        className="auzio-input text-xs"
                      >
                        {ALL_CURRENCIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Destination Port *
                    </label>
                    <select
                      value={srPortId}
                      onChange={(e) => setSrPortId(e.target.value)}
                      className="auzio-input text-xs"
                    >
                      {GLOBAL_PORTS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.country} — {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Preferred Sourcing Channel
                    </label>
                    <select
                      value={srChannel}
                      onChange={(e) =>
                        setSrChannel(e.target.value as 'auction' | 'stock' | 'either')
                      }
                      className="auzio-input text-xs"
                    >
                      <option value="auction">Japanese Auto Auctions</option>
                      <option value="stock">Physical Stock Only</option>
                      <option value="either">Either Auction or Verified Stock</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Reference Lot / Stock Code (Optional)
                    </label>
                    <input
                      type="text"
                      value={srRefLinks}
                      onChange={(e) => setSrRefLinks(e.target.value)}
                      placeholder="Stock ID or auction lot..."
                      className="auzio-input text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#111827] mb-1">
                    Additional Notes / UK Compliance Preferences
                  </label>
                  <textarea
                    rows={2}
                    value={srNotes}
                    onChange={(e) => setSrNotes(e.target.value)}
                    placeholder="IVA/MOT preferences, desired equipment, preferred arrival port..."
                    className="auzio-input text-xs"
                  />
                </div>

                <label className="flex items-start gap-2.5 p-3.5 bg-red-50 border border-red-200 rounded-lg cursor-pointer">
                  <input
                    type="checkbox"
                    checked={srMaxBidAck}
                    onChange={(e) => setSrMaxBidAck(e.target.checked)}
                    className="mt-0.5 accent-[#C8102E] shrink-0"
                  />
                  <span className="text-xs text-red-950 leading-relaxed">
                    <strong className="font-semibold">
                      Maximum Bid Ceiling Authorization (Required):
                    </strong>{' '}
                    {EN_COPY.legal.maxBidClause}
                  </span>
                </label>

                <FieldError error={srError} />

                <button
                  type="submit"
                  disabled={submittingSr}
                  className="auzio-btn-primary inline-flex items-center gap-2"
                >
                  {submittingSr && <Loader2 className="w-4 h-4 animate-spin" />}
                  Submit Sourcing Request
                </button>
              </form>

              <div className="lg:col-span-5 space-y-3">
                <h3 className="text-sm font-bold text-[#111827] flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-[#6B7280]" />
                  Your Submitted Requests ({myRequests.length})
                </h3>
                {myRequests.length === 0 ? (
                  <div className="auzio-card p-6 text-center text-xs text-[#6B7280]">
                    No sourcing requests submitted yet.
                  </div>
                ) : (
                  myRequests.map((req) => (
                    <div key={req.id} className="auzio-card p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-[#C8102E] tabular-nums">
                            {req.requestCode} · {req.sourcingChannel.toUpperCase()}
                          </div>
                          <div className="text-sm font-bold text-[#111827]">
                            {req.yearMin}–{req.yearMax} {req.make} {req.model} (x{req.quantity})
                          </div>
                          <div className="text-xs text-[#6B7280] tabular-nums">
                            Max Budget: <strong className="text-[#111827]">{fmt(req.maxBudgetUsd)}</strong> ·{' '}
                            {getPortById(req.destinationPortId).name}, {req.destinationCountry}
                          </div>
                        </div>
                        <StatusBadge label={req.status.replace(/_/g, ' ')} tone="blue" />
                      </div>
                      {req.options && req.options.length > 0 && (
                        <div className="pt-2 border-t border-[#E5E7EB] space-y-2">
                          <div className="text-xs font-semibold text-[#111827]">
                            Shortlisted Options ({req.options.length})
                          </div>
                          {req.options.map((opt) => (
                            <div
                              key={opt.id}
                              className="p-3 bg-[#F7F8FA] border border-[#E5E7EB] rounded-lg text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[#111827]">{opt.title}</span>
                                <span className="font-bold text-[#C8102E] tabular-nums">
                                  {fmt(opt.estFobUsd)} FOB
                                </span>
                              </div>
                              <div className="text-[#6B7280] tabular-nums">
                                {opt.auctionHouse} Lot #{opt.lotNumber} · Grade {opt.grade} ·{' '}
                                {opt.mileageKm.toLocaleString()} km
                              </div>
                              {opt.translatedNotes && (
                                <p className="text-[#6B7280]">{opt.translatedNotes}</p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================
            SECTION 5: DOCUMENTS (Strictly customer-released only + access log)
        =================================================================== */}
        {activeTab === 'documents' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl font-bold text-[#111827]">Export Document Vault</h1>
              <p className="text-sm text-[#6B7280] mt-1">
                Download verified Proforma Invoices, Export Certificates, Inspection Certificates,
                and Bills of Lading released for your orders.
              </p>
            </div>

            {myVisibleDocs.length === 0 ? (
              <div className="auzio-card p-8">
                <EmptyState
                  icon={<FileCheck2 className="w-5 h-5" />}
                  title="No documents released yet"
                  description="Once your export documents are verified and released by our logistics desk, they will be available here for download."
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {myVisibleDocs.map((d) => (
                  <div
                    key={d.id}
                    className="auzio-card p-5 flex items-start justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="text-xs font-semibold text-[#C8102E] tabular-nums">
                        {d.orderNumber} · {d.docType.replace(/_/g, ' ').toUpperCase()}
                      </div>
                      <h3 className="text-sm font-bold text-[#111827] truncate">{d.title}</h3>
                      <div className="text-xs text-[#6B7280] truncate">{d.fileName}</div>
                      {d.notes && <p className="text-xs text-[#6B7280] pt-1">{d.notes}</p>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={d.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => handleDocAccess(d, 'view')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#111827] bg-white border border-[#E5E7EB] hover:border-[#0B1B33] rounded-lg"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        View
                      </a>
                      <a
                        href={d.fileUrl}
                        download={d.fileName}
                        onClick={() => handleDocAccess(d, 'download')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B1B33] hover:bg-slate-800 rounded-lg"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ===================================================================
            SECTION 6: PAYMENTS & SWIFT RECEIPT UPLOAD
        =================================================================== */}
        {activeTab === 'payments' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-[#111827]">Payments &amp; Wire Receipts</h1>
              <p className="text-sm text-[#6B7280] mt-1">
                Review order balances, view official corporate wire instructions, and upload SWIFT
                receipts for fast reconciliation.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Corporate Wire Details + Order Balances */}
              <div className="lg:col-span-7 space-y-5">
                <div className="auzio-card p-5 space-y-3">
                  <h2 className="text-base font-bold text-[#111827] flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-[#C8102E]" />
                    Official Corporate Bank Wire Instructions
                  </h2>
                  {hasBankDetails ? (
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-[#E5E7EB]">
                      <div>
                        <dt className="text-[#6B7280]">Bank Name</dt>
                        <dd className="font-semibold text-[#111827] mt-0.5">{settings.bankName}</dd>
                      </div>
                      <div>
                        <dt className="text-[#6B7280]">Branch</dt>
                        <dd className="font-semibold text-[#111827] mt-0.5">
                          {settings.bankBranch || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#6B7280]">Beneficiary / Account Name</dt>
                        <dd className="font-semibold text-[#111827] mt-0.5">
                          {settings.accountName}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#6B7280]">Account Number</dt>
                        <dd className="font-semibold text-[#111827] mt-0.5 tabular-nums">
                          {settings.accountNumber}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[#6B7280]">SWIFT / BIC Code</dt>
                        <dd className="font-semibold text-[#111827] mt-0.5 tabular-nums">
                          {settings.swiftCode}
                        </dd>
                      </div>
                      {settings.iban && (
                        <div>
                          <dt className="text-[#6B7280]">IBAN</dt>
                          <dd className="font-semibold text-[#111827] mt-0.5 tabular-nums">
                            {settings.iban}
                          </dd>
                        </div>
                      )}
                      {settings.bankAddress && (
                        <div className="sm:col-span-2">
                          <dt className="text-[#6B7280]">Bank Address</dt>
                          <dd className="font-medium text-[#111827] mt-0.5">
                            {settings.bankAddress}
                          </dd>
                        </div>
                      )}
                    </dl>
                  ) : (
                    <div className="p-4 rounded-lg bg-[#F7F8FA] border border-[#E5E7EB] text-xs text-[#6B7280]">
                      Contact our export desk
                      {settings.supportEmail ? ` (${settings.supportEmail})` : ''} for verified
                      corporate wire transfer details before sending payment.
                    </div>
                  )}
                </div>

                <div className="auzio-card overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-[#E5E7EB] font-semibold text-sm text-[#111827]">
                    Order Balances
                  </div>
                  {myOrders.length === 0 ? (
                    <div className="p-6 text-xs text-[#6B7280]">No active order balances.</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F7F8FA] text-[#6B7280] border-b border-[#E5E7EB]">
                          <tr>
                            <th className="px-4 py-2.5 font-semibold">Order</th>
                            <th className="px-4 py-2.5 font-semibold text-right">CIF Total</th>
                            <th className="px-4 py-2.5 font-semibold text-right">Paid</th>
                            <th className="px-4 py-2.5 font-semibold text-right">Balance Due</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5E7EB] tabular-nums">
                          {myOrders.map((ord) => {
                            const paid = ord.paidUsd || 0;
                            const bal =
                              typeof ord.balanceUsd === 'number'
                                ? ord.balanceUsd
                                : Math.max(0, ord.totalCifUsd - paid);
                            return (
                              <tr key={ord.id}>
                                <td className="px-4 py-3">
                                  <div className="font-semibold text-[#111827]">{ord.orderNumber}</div>
                                  <div className="text-[#6B7280] truncate max-w-[180px]">
                                    {ord.vehicleTitle}
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-right font-medium text-[#111827]">
                                  {fmt(ord.totalCifUsd)}
                                </td>
                                <td className="px-4 py-3 text-right font-medium text-[#16A34A]">
                                  {fmt(paid)}
                                </td>
                                <td className="px-4 py-3 text-right font-bold text-[#111827]">
                                  {fmt(bal)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* Upload SWIFT Payment Receipt Form */}
              <form onSubmit={handleReceiptSubmit} className="lg:col-span-5 auzio-card p-5 space-y-4">
                <div>
                  <h2 className="text-base font-bold text-[#111827] flex items-center gap-2">
                    <Upload className="w-4 h-4 text-[#C8102E]" />
                    Upload SWIFT Payment Receipt
                  </h2>
                  <p className="text-xs text-[#6B7280] mt-1">
                    Attach your bank wire transfer confirmation so our Finance team can verify and
                    update your balance promptly.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#111827] mb-1">
                    Select Order *
                  </label>
                  <select
                    value={receiptOrderId}
                    onChange={(e) => setReceiptOrderId(e.target.value)}
                    disabled={myOrders.length === 0}
                    className="auzio-input text-xs"
                  >
                    {myOrders.length === 0 ? (
                      <option value="">No orders available</option>
                    ) : (
                      myOrders.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.orderNumber} — {o.vehicleTitle}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#111827] mb-1">
                    Bank / SWIFT Reference Number
                  </label>
                  <input
                    type="text"
                    value={receiptRef}
                    onChange={(e) => setReceiptRef(e.target.value)}
                    placeholder="e.g. TT-20261202-001"
                    className="auzio-input text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#111827] mb-1">
                    Receipt File (PDF, JPG, PNG) *
                  </label>
                  <input
                    type="file"
                    accept="application/pdf,image/*"
                    onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                    className="block w-full text-xs text-[#6B7280] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-[#E5E7EB] file:text-xs file:font-semibold file:bg-[#F7F8FA] file:text-[#111827] hover:file:bg-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#111827] mb-1">
                    Notes (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={receiptNotes}
                    onChange={(e) => setReceiptNotes(e.target.value)}
                    placeholder="Remitter name, amount sent, currency..."
                    className="auzio-input text-xs"
                  />
                </div>

                <FieldError error={receiptError} />
                {receiptSuccess && (
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                    {receiptSuccess}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={receiptUploading || myOrders.length === 0}
                  className="w-full auzio-btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {receiptUploading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Upload SWIFT Receipt
                </button>
              </form>
            </div>
          </div>
        )}

        {/* ===================================================================
            SECTION 7: SAVED CARS
        =================================================================== */}
        {activeTab === 'saved' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl font-bold text-[#111827]">Saved Cars</h1>
              <p className="text-sm text-[#6B7280] mt-1">
                Vehicles you bookmarked from the catalog for quick review and quotation requests.
              </p>
            </div>

            {mySavedVehicles.length === 0 ? (
              <div className="auzio-card p-8">
                <EmptyState
                  icon={<Heart className="w-5 h-5" />}
                  title="No saved cars yet"
                  description="Click the Save button on any vehicle in the catalog to keep it shortlisted here."
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {mySavedVehicles.map((v) => (
                  <div key={v.id} className="auzio-card overflow-hidden flex flex-col">
                    <div className="relative aspect-[4/3] bg-[#F7F8FA]">
                      <VehicleImage
                        src={v.images[0]}
                        alt={`${v.year} ${v.make} ${v.model}`}
                      />
                      {onToggleSavedVehicle && (
                        <button
                          type="button"
                          onClick={() => onToggleSavedVehicle(v.id)}
                          aria-label="Remove from saved cars"
                          className="absolute top-2.5 right-2.5 p-2 rounded-lg bg-white/95 text-[#C8102E] border border-[#E5E7EB] hover:bg-red-50 cursor-pointer"
                        >
                          <Heart className="w-4 h-4 fill-[#C8102E]" />
                        </button>
                      )}
                    </div>
                    <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                      <div>
                        <div className="text-xs text-[#6B7280] tabular-nums">{v.stockCode}</div>
                        <div className="text-base font-bold text-[#111827]">
                          {v.year} {v.make} {v.model}
                        </div>
                        <div className="text-xs text-[#6B7280] mt-1 tabular-nums">
                          {v.mileageKm.toLocaleString()} km · {v.fuelType} · {v.transmission}
                        </div>
                      </div>
                      <div className="pt-2 border-t border-[#E5E7EB] flex items-center justify-between gap-2">
                        <div className="text-sm font-bold text-[#111827] tabular-nums">
                          FOB {fmt(v.fobPriceUsd)}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {onSelectVehicle && (
                            <button
                              type="button"
                              onClick={() => onSelectVehicle(v)}
                              className="px-3 py-1.5 text-xs font-semibold text-[#111827] bg-white border border-[#E5E7EB] hover:border-[#0B1B33] rounded-lg cursor-pointer"
                            >
                              Details
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setSrMake(v.make);
                              setSrModel(`${v.model} ${v.trim}`.trim());
                              setSrYearMin(v.year);
                              setSrYearMax(v.year);
                              setSrMaxBudgetUsd(v.fobPriceUsd);
                              onTabChange('sourcing');
                            }}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-[#C8102E] hover:bg-[#A30D25] rounded-lg cursor-pointer"
                          >
                            Request Quote
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ===================================================================
            SECTION 8: ORDER MESSAGES
        =================================================================== */}
        {activeTab === 'messages' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl font-bold text-[#111827]">Order Messages</h1>
              <p className="text-sm text-[#6B7280] mt-1">
                Direct communication thread with your export coordinator for each order.
              </p>
            </div>

            {myOrders.length === 0 ? (
              <div className="auzio-card p-8">
                <EmptyState
                  icon={<MessageSquare className="w-5 h-5" />}
                  title="No order threads yet"
                  description="Order messaging opens automatically as soon as your first export order is created."
                />
              </div>
            ) : (
              <div className="auzio-card overflow-hidden">
                <div className="px-5 py-3.5 bg-[#F7F8FA] border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
                    <MessageSquare className="w-4 h-4 text-[#C8102E]" />
                    <span>Order Thread:</span>
                  </div>
                  <select
                    value={selectedOrderId}
                    onChange={(e) => setSelectedOrderId(e.target.value)}
                    className="px-3 py-1.5 text-xs bg-white border border-[#E5E7EB] rounded-lg text-[#111827]"
                  >
                    {myOrders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.orderNumber} — {o.vehicleTitle}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="p-5 space-y-3 max-h-96 overflow-y-auto bg-white">
                  {activeOrderMessages.length === 0 ? (
                    <div className="text-center py-8 text-xs text-[#6B7280]">
                      No messages on this order yet. Send a message below to reach our export team.
                    </div>
                  ) : (
                    activeOrderMessages.map((msg) => {
                      const isMine = msg.senderUid === profile.uid;
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-lg rounded-xl px-4 py-2.5 text-xs space-y-1 ${
                              isMine
                                ? 'bg-[#0B1B33] text-white'
                                : 'bg-[#F7F8FA] border border-[#E5E7EB] text-[#111827]'
                            }`}
                          >
                            <div
                              className={`font-semibold ${
                                isMine ? 'text-red-300' : 'text-[#0B1B33]'
                              }`}
                            >
                              {msg.senderName}
                            </div>
                            <p className="leading-relaxed whitespace-pre-wrap">{msg.body}</p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <form
                  onSubmit={handleMessageSubmit}
                  className="p-4 border-t border-[#E5E7EB] bg-[#F7F8FA] flex items-center gap-2.5"
                >
                  <input
                    type="text"
                    value={messageDraft}
                    onChange={(e) => setMessageDraft(e.target.value)}
                    placeholder="Write a message about shipping, B/L details, or inspection..."
                    className="flex-1 auzio-input text-xs"
                  />
                  <button
                    type="submit"
                    disabled={sendingMsg || !messageDraft.trim()}
                    className="auzio-btn-primary inline-flex items-center gap-1.5 text-xs disabled:opacity-50"
                  >
                    {sendingMsg ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    Send
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {/* ===================================================================
            SECTION 9: PROFILE, CONSIGNEE DETAILS & KYC VERIFICATION
        =================================================================== */}
        {activeTab === 'profile' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-[#111827]">
                Profile, Consignee Details &amp; KYC
              </h1>
              <p className="text-sm text-[#6B7280] mt-1">
                Keep your Consignee, Notify Party, DHL address, and UK dealer verification up to
                date for Bills of Lading and Proforma Invoices.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Extended Consignee & Dealership Profile Form */}
              <form
                onSubmit={handleProfileSave}
                className="lg:col-span-7 auzio-card p-6 space-y-5"
              >
                <div className="border-b border-[#E5E7EB] pb-3">
                  <h2 className="text-base font-bold text-[#111827]">
                    Dealership &amp; Consignee Billing Profile
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Contact Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={pName}
                      onChange={(e) => setPName(e.target.value)}
                      className="auzio-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Dealership / Importer Name
                    </label>
                    <input
                      type="text"
                      value={pCompany}
                      onChange={(e) => setPCompany(e.target.value)}
                      className="auzio-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Default Discharge Port
                    </label>
                    <select
                      value={pPortId}
                      onChange={(e) => {
                        setPPortId(e.target.value);
                        setPCountry(getPortById(e.target.value).country);
                      }}
                      className="auzio-input"
                    >
                      {GLOBAL_PORTS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.country} — {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      WhatsApp / Direct Phone *
                    </label>
                    <input
                      type="tel"
                      required
                      value={pPhone}
                      onChange={(e) => {
                        setPPhone(e.target.value);
                        setPPhoneError('');
                      }}
                      placeholder="+44 7700 900000"
                      className="auzio-input tabular-nums"
                    />
                    <FieldError error={pPhoneError} />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Bill of Lading Consignee Name
                    </label>
                    <input
                      type="text"
                      value={pConsigneeName}
                      onChange={(e) => setPConsigneeName(e.target.value)}
                      placeholder="Legal consignee name on B/L"
                      className="auzio-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Notify Party (Clearing Agent / Same as Consignee)
                    </label>
                    <input
                      type="text"
                      value={pNotifyParty}
                      onChange={(e) => setPNotifyParty(e.target.value)}
                      placeholder="UK clearing agent name & contact"
                      className="auzio-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      UK VAT / EORI Number (Optional)
                    </label>
                    <input
                      type="text"
                      value={pVatNumber}
                      onChange={(e) => setPVatNumber(e.target.value)}
                      placeholder="GB000000000"
                      className="auzio-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Company Registration Number (Optional)
                    </label>
                    <input
                      type="text"
                      value={pCompanyReg}
                      onChange={(e) => setPCompanyReg(e.target.value)}
                      placeholder="Companies House / Reg #"
                      className="auzio-input"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#111827] mb-1">
                    Consignee Street Address *
                  </label>
                  <input
                    type="text"
                    required
                    value={pAddress}
                    onChange={(e) => setPAddress(e.target.value)}
                    placeholder="Full registered street address, city, postcode"
                    className="auzio-input"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#111827] mb-1">
                    DHL Original Document Delivery Address
                  </label>
                  <input
                    type="text"
                    value={pDhlAddress}
                    onChange={(e) => setPDhlAddress(e.target.value)}
                    placeholder="Leave blank if same as Consignee address"
                    className="auzio-input"
                  />
                </div>

                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="auzio-btn-primary inline-flex items-center gap-2"
                  >
                    {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
                    Save Profile &amp; Consignee Details
                  </button>
                </div>
              </form>

              {/* KYC Verification Upload Card */}
              <div className="lg:col-span-5 space-y-4">
                <form onSubmit={handleKycSubmit} className="auzio-card p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
                    <h2 className="text-base font-bold text-[#111827] flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#C8102E]" />
                      KYC Verification
                    </h2>
                    <StatusBadge label={kycStatusLabel} tone={kycBadgeTone} />
                  </div>

                  {profile.kycNote && (
                    <div className="p-3 rounded-lg bg-[#F7F8FA] border border-[#E5E7EB] text-xs text-[#111827]">
                      <strong>Reviewer Note:</strong> {profile.kycNote}
                    </div>
                  )}

                  <p className="text-xs text-[#6B7280] leading-relaxed">
                    Upload a valid Photo ID (Passport or Driving Licence) and optional Business
                    Registration certificate to verify your importer account.
                  </p>

                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Photo ID (Passport / Driving Licence) *
                    </label>
                    <input
                      type="file"
                      accept="application/pdf,image/*"
                      onChange={(e) => setKycIdFile(e.target.files?.[0] || null)}
                      className="block w-full text-xs text-[#6B7280] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-[#E5E7EB] file:text-xs file:font-semibold file:bg-[#F7F8FA] file:text-[#111827] hover:file:bg-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#111827] mb-1">
                      Business Registration / Dealer Proof (Optional)
                    </label>
                    <input
                      type="file"
                      accept="application/pdf,image/*"
                      onChange={(e) => setKycBizFile(e.target.files?.[0] || null)}
                      className="block w-full text-xs text-[#6B7280] file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-[#E5E7EB] file:text-xs file:font-semibold file:bg-[#F7F8FA] file:text-[#111827] hover:file:bg-slate-100"
                    />
                  </div>

                  <FieldError error={kycError} />
                  {kycSuccess && (
                    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                      {kycSuccess}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={kycSubmitting}
                    className="w-full auzio-btn-primary inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {kycSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    Submit KYC Documents
                  </button>
                </form>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
