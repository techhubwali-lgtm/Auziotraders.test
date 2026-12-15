export type CurrencyCode = string;

export type PersistedUserRole =
  | 'customer'
  | 'dealer'
  | 'sales'
  | 'team_lead'
  | 'sales_manager'
  | 'manager'
  | 'accounts'
  | 'operations'
  | 'hr'
  | 'marketing'
  | 'it'
  | 'management'
  | 'sub_admin'
  | 'admin'
  | 'owner';

export type UserRole = 'visitor' | PersistedUserRole;

export type PermissionAction = 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'export';

export type AdminModuleKey =
  | 'dashboard'
  | 'crm'
  | 'sales'
  | 'inventory'
  | 'auctions'
  | 'orders'
  | 'logistics'
  | 'accounts'
  | 'banking'
  | 'hr'
  | 'documents'
  | 'reports'
  | 'tasks'
  | 'messages'
  | 'cms'
  | 'ai'
  | 'users'
  | 'api_integrations'
  | 'backups'
  | 'settings';

export type RolePermissionsMap = Partial<Record<AdminModuleKey, PermissionAction[]>>;

export type LoginPortalType = 'customer' | 'staff';

export type ListingType = 'auzio_stock' | 'auction_listing' | 'partner_stock';

export type ShippingMethod = 'roro' | 'container_20ft' | 'container_40ft';

export type VehicleStatus = 'available' | 'reserved' | 'sold' | 'archived';

export type FuelType = 'Petrol' | 'Diesel' | 'Hybrid' | 'Electric';

export type TransmissionType = 'Automatic' | 'Manual' | 'CVT';

export type DrivetrainType = '2WD' | '4WD' | 'AWD';

export type SteeringType = 'RHD' | 'LHD';

export type BodyType =
  | 'SUV'
  | 'Pickup'
  | 'Sedan'
  | 'Hatchback'
  | 'Van'
  | 'Coupe'
  | 'Wagon';

export type OriginPort = 'Yokohama' | 'Nagoya' | 'Kobe' | 'Osaka' | 'Hakata';

export type ShippingRegion =
  | 'East & Central Africa'
  | 'Southern Africa'
  | 'Oceania'
  | 'Caribbean'
  | 'UK & Middle East';

export type TradeOrderMilestone =
  | 'request_received'
  | 'options_prepared'
  | 'quotation_sent'
  | 'customer_approved'
  | 'bid_placed'
  | 'vehicle_purchased'
  | 'payment_pending'
  | 'payment_received'
  | 'vehicle_in_yard'
  | 'export_docs_ready'
  | 'shipment_booked'
  | 'shipped'
  | 'arrived_port'
  | 'completed';

export type OrderMilestone =
  | 'received'
  | 'contacted'
  | 'proforma_issued'
  | 'deposit_confirmed'
  | 'inspection_passed'
  | 'vessel_booked'
  | 'shipped'
  | 'cancelled';

export type BodyPanelKey =
  | 'frontBumper'
  | 'hood'
  | 'roof'
  | 'rearBumper'
  | 'frontLeftFender'
  | 'frontLeftDoor'
  | 'rearLeftDoor'
  | 'rearLeftQuarter'
  | 'frontRightFender'
  | 'frontRightDoor'
  | 'rearRightDoor'
  | 'rearRightQuarter';

export interface MechanicalStatus {
  engine: string;
  transmission: string;
  suspension: string;
  airConditioning: string;
  frame: string;
}

export interface AuctionReport {
  exteriorGrade: string;
  interiorGrade: string;
  auctionHouse: string;
  lotNumber: string;
  inspectionDate: string;
  inspectorNotes: string;
  mechanicalStatus: MechanicalStatus;
  panelMarks: Partial<Record<BodyPanelKey, string>>;
}

export type AuctionFeedTable = 'main' | 'stats';

export interface AuctionSourceMeta {
  provider: 'auc.auziotraders.com' | 'ajes_api';
  table?: AuctionFeedTable;
  externalLotId: string;
  lotNumber: string;
  auctionHouse: string;
  auctionDate: string;
  auctionTime?: string;
  auctionStatus?: string;
  rawStartPriceJpy: number;
  rawAvgPriceJpy: number;
  rawFinishPriceJpy: number;
  priceBasis: 'start' | 'average' | 'finish' | 'estimated';
  powerHp?: string;
  equipmentRaw?: string;
  inspectorRawInfo?: string;
  auctionSheetUrl?: string;
  fullImageUrls?: string[];
  thumbnailUrls?: string[];
  sourceUrl: string;
}

export interface Vehicle {
  id: string;
  stockCode: string;
  listingType: ListingType;
  auctionDate: string;
  make: string;
  model: string;
  trim: string;
  year: number;
  chassisCode: string;
  mileageKm: number;
  engineCc: number;
  fuelType: FuelType;
  transmission: TransmissionType;
  drivetrain: DrivetrainType;
  steering: SteeringType;
  exteriorColor: string;
  bodyType: BodyType;
  originPort: OriginPort;
  volumeM3: number;
  fobPriceUsd: number;
  fobPriceJpy?: number;
  sellingCurrency?: CurrencyCode;
  costPriceUsd?: number; // Populated only for Owner/Admin/Manager/Finance from private vehicleInternal
  showOnWebsite?: boolean;
  auctionSheetUrl?: string;
  auctionSheetName?: string;
  reservationRequestedByUid?: string;
  reservationRequestedByName?: string;
  reservationStatus?: 'none' | 'pending' | 'approved' | 'rejected';
  status: VehicleStatus;
  featured: boolean;
  archived?: boolean;
  images: string[];
  features: string[];
  auctionReport: AuctionReport;
  auctionSourceMeta?: AuctionSourceMeta;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LiveAuctionMakeOption {
  id: string;
  name: string;
  modelCount: number;
  totalLots: number;
}

export interface LiveAuctionModelOption {
  makeId: string;
  name: string;
  count: number;
}

export interface LiveAuctionHouseOption {
  name: string;
  count: number;
}

export type LiveAuctionFeedMode = 'live_proxy' | 'auc_vip' | 'ajes_api' | 'unavailable';

export interface LiveAuctionMetaResponse {
  ok: boolean;
  source: string;
  mode: LiveAuctionFeedMode;
  makes: LiveAuctionMakeOption[];
  modelsByMake: Record<string, LiveAuctionModelOption[]>;
  auctions?: LiveAuctionHouseOption[];
  totalEstimatedLots: number;
  totalSoldStatsLots?: number;
  totalFixedPriceLots?: number;
  vipAuthenticated?: boolean;
  syncedAt: string;
  cached: boolean;
  message?: string;
}

export interface LiveAuctionSearchResponse {
  ok: boolean;
  source: string;
  mode: LiveAuctionFeedMode;
  table?: AuctionFeedTable;
  totalMatches: number;
  rawUpstreamMatches?: number;
  guestLockedRows?: number;
  vipAuthenticated?: boolean;
  page: number;
  pageSize: number;
  totalPages: number;
  items: Vehicle[];
  syncedAt: string;
  cached: boolean;
  message?: string;
}

export interface LiveAuctionLotDetailResponse {
  ok: boolean;
  lotId: string;
  table?: AuctionFeedTable;
  mode?: LiveAuctionFeedMode;
  images: string[];
  fullImages: string[];
  thumbnails: string[];
  auctionSheetUrl?: string;
  vehicle?: Vehicle;
  sourceUrl: string;
  cached?: boolean;
  message?: string;
}

export interface LiveAuctionStatusResponse {
  ok: boolean;
  source: string;
  mode: LiveAuctionFeedMode;
  reachable: boolean;
  ajesApiConfigured: boolean;
  vipConfigured?: boolean;
  vipAuthenticated?: boolean;
  makesCount: number;
  totalEstimatedLots: number;
  totalSoldStatsLots?: number;
  checkedAt: string;
  message: string;
}

export type DesignationLevel = 'director' | 'manager' | 'executive' | 'assistant';
export type AccountStatus = 'active' | 'suspended';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: PersistedUserRole;
  department?: string;
  designationLevel?: DesignationLevel;
  employeeCode?: string;
  reportingManagerName?: string;
  teamLeadUid?: string;
  accountStatus?: AccountStatus;
  twoFactorRequired?: boolean;
  permissions?: RolePermissionsMap;
  companyName: string;
  country: string;
  defaultPortId: string;
  phone: string;
  secondaryPhone?: string;
  city?: string;
  preferredCurrency?: RepOrderCurrency;
  paymentTerms?: string;
  preferredCars?: string;
  consigneeName?: string;
  consigneeAddress: string;
  notifyParty?: string;
  dhlAddress?: string;
  vatNumber?: string;
  companyRegNumber?: string;
  kycStatus?: 'not_submitted' | 'pending' | 'under_review' | 'approved' | 'rejected';
  kycNote?: string;
  repNotes?: string;
  savedVehicleIds?: string[];
  assignedRepUid?: string;
  assignedRepName: string;
  assignedRepEmail: string;
  openingBalanceJpy?: number;
  advanceCreditUsd?: number;
  customTotalValueNative?: number | null;
  customTotalPaidNative?: number | null;
  customFinancialCurrency?: RepOrderCurrency | null;
  verified: boolean;
  archived?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffInvitation {
  id: string;
  employeeName: string;
  employeeCode: string;
  officialEmail: string;
  department: string;
  designationLevel: DesignationLevel;
  reportingManagerName: string;
  role: PersistedUserRole;
  permissions: RolePermissionsMap;
  twoFactorRequired: boolean;
  status: 'pending' | 'accepted' | 'revoked';
  invitedByUid: string;
  invitedByEmail: string;
  acceptedByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SourcingOption {
  id: string;
  title: string;
  auctionHouse: string;
  lotNumber: string;
  grade: string;
  mileageKm: number;
  estFobUsd: number;
  translatedNotes: string;
}

export interface SourcingRequest {
  id: string;
  requestCode: string;
  customerId: string;
  customerName: string;
  customerCompany: string;
  assignedStaffId: string;
  assignedStaffName: string;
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
  maxBudgetJpy?: number;
  budgetCurrency: CurrencyCode;
  destinationCountry: string;
  destinationPortId: string;
  sourcingChannel: 'auction' | 'stock' | 'either';
  carSourceType?: 'auction_car' | 'custom_car';
  vendorSource?: 'AA Japan' | 'Apex Traders';
  referenceLinks: string;
  notes: string;
  maxBidAcknowledged: boolean;
  status: 'new' | 'options_sent' | 'quoted' | 'approved' | 'closed';
  options: SourcingOption[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Quotation {
  id: string;
  quoteNumber: string;
  sourcingRequestId: string;
  vehicleId: string;
  vehicleTitle: string;
  stockCode: string;
  customerId: string;
  customerName: string;
  customerCompany: string;
  preparedByStaffId: string;
  preparedByName: string;
  destinationPortId: string;
  destinationPortName: string;
  currency: CurrencyCode;
  fobVehicleUsd: number;
  auctionFeeUsd: number;
  exportDocsUsd: number;
  jevicInspectionUsd: number;
  seaFreightUsd: number;
  marineInsuranceUsd: number;
  totalCifUsd: number;
  authorizedMaxBidUsd: number;
  status: 'draft' | 'sent' | 'approved' | 'declined' | 'expired';
  approvedAt: string;
  approvedByUid: string;
  declineReason: string;
  validUntil: string;
  notes: string;
  lockedExchangeRate?: number;
  lockedCurrency?: CurrencyCode;
  lockedRateDate?: string;
  createdByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type RepOrderStatus = 'booked' | 'purchased' | 'shipped' | 'arrived' | 'delivered';

export type RepOrderCurrency = 'GBP' | 'USD' | 'EUR' | 'JPY' | 'PKR';

export type RepPaymentMethod = 'Bank transfer' | 'Cash' | 'Other';

export interface RepOrderPayment {
  id: string;
  date: string;
  amount: number;
  currency: RepOrderCurrency;
  method: RepPaymentMethod;
  reference: string;
  proofUrl?: string;
  proofFileName?: string;
  recordedByUid: string;
  recordedByName: string;
  createdAt: string;
}

export interface ExportOrder {
  id: string;
  orderNumber: string;
  trackingCode: string;
  quotationId: string;
  customerId: string;
  customerName: string;
  customerCompany: string;
  vehicleId: string;
  vehicleStockCode: string;
  chassisCode?: string;
  vehicleTitle: string;
  listingType: ListingType;
  destinationCountry: string;
  destinationPortId: string;
  destinationPortName: string;
  shippingMethod: ShippingMethod;
  fobUsd: number;
  freightUsd: number;
  inspectionUsd: number;
  insuranceUsd: number;
  totalCifUsd: number;
  currency: CurrencyCode;
  authorizedMaxBidUsd: number;
  placedBidUsd: number;
  milestone: TradeOrderMilestone;
  vesselName: string;
  vesselId?: string;
  vesselMmsi?: string;
  voyageNumber: string;
  blNumber: string;
  etdDate: string;
  etaDate: string;
  scheduleIsEstimate: boolean;
  assignedRepUid?: string;
  assignedRepName?: string;
  teamLeadUid?: string;
  containerId?: string;
  containerNumber?: string;
  paidUsd?: number;
  balanceUsd?: number;
  costPriceUsd?: number;
  milestoneHistory?: Array<{
    milestone: TradeOrderMilestone;
    actorName: string;
    actorUid: string;
    timestamp: string;
    note?: string;
  }>;
  courierName?: string;
  courierTrackingNumber?: string;
  archived?: boolean;
  dealDate?: string;
  lockedExchangeRate?: number;
  lockedCurrency?: CurrencyCode;
  lockedRateDate?: string;
  // Sales Rep Orders Tracker fields (native currency, car specs, shipping, payments)
  repStatus?: RepOrderStatus;
  repStageDates?: Partial<Record<RepOrderStatus, string>>;
  orderCurrency?: RepOrderCurrency;
  cnfPriceNative?: number;
  paidAmountNative?: number;
  balanceAmountNative?: number;
  paymentDueDate?: string;
  vehicleMake?: string;
  vehicleModel?: string;
  vehicleYear?: number;
  vehicleColour?: string;
  vehicleMileageKm?: number;
  supplierName?: string;
  auctionAndLot?: string;
  loadingPort?: string;
  buyerType?: 'dealer' | 'customer';
  repPayments?: RepOrderPayment[];
  repNotes?: string;
  financialEditedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderMessage {
  id: string;
  orderId: string;
  customerId: string;
  senderUid: string;
  senderName: string;
  senderRole: PersistedUserRole;
  body: string;
  isInternalStaffOnly: boolean;
  createdAt?: unknown;
}

export type ExportDocType =
  | 'proforma_invoice'
  | 'commercial_invoice'
  | 'export_certificate'
  | 'english_translation'
  | 'bill_of_lading'
  | 'shipping_manifest'
  | 'auction_sheet'
  | 'inspection_report'
  | 'shipping_instruction'
  | 'payment_receipt'
  | 'kyc_document'
  | 'company_document'
  | 'auction_purchase_invoice'
  | 'internal_cost_sheet';

export type DocumentLinkType = 'order' | 'container' | 'client' | 'company';

export interface ExportDocument {
  id: string;
  linkType?: DocumentLinkType;
  orderId: string;
  orderNumber: string;
  customerId: string;
  clientName?: string;
  chassisCode?: string;
  containerId?: string;
  containerNumber?: string;
  title: string;
  docType: ExportDocType;
  fileName: string;
  fileUrl: string;
  fileSizeBytes?: number;
  mimeType?: string;
  isCustomerVisible: boolean;
  uploadedByUid?: string;
  uploadedByName: string;
  notes: string;
  version?: number;
  previousVersions?: Array<{
    version: number;
    fileName: string;
    fileUrl: string;
    replacedAt: string;
    replacedByName: string;
  }>;
  overrideReason?: string;
  overrideByName?: string;
  viewLogs?: Array<{
    viewerUid: string;
    viewerName: string;
    action: 'view' | 'download';
    timestamp: string;
  }>;
  archived?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  actorUid: string;
  actorName?: string;
  actorEmail: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  createdAt?: unknown;
}

export interface ShippingPort {
  id: string;
  unLocode?: string;
  name: string;
  country: string;
  countryCode?: string;
  region: ShippingRegion | string;
  corridorNote?: string;
  rateAvailable?: boolean;
  roroRatePerM3Usd: number;
  container20ftUsd: number;
  container40ftUsd: number;
  inspectionName: string;
  inspectionFeeUsd: number;
  transitDaysMin: number;
  transitDaysMax: number;
}

export interface WorldPortOption {
  id: string;
  unLocode: string;
  name: string;
  countryCode: string;
  countryName: string;
  region: string;
  rateAvailable: boolean;
  verifiedPortId?: string;
  corridorNote?: string;
}

export interface WorldCountryOption {
  code: string;
  name: string;
  region: string;
  supportedShipping: boolean;
  ports: WorldPortOption[];
}

export interface LiveExchangeRateState {
  ok: boolean;
  loading: boolean;
  base: 'USD';
  rates: Record<string, number>;
  rawRates?: Record<string, number>;
  jpyRates?: Record<string, number>;
  supportedCount?: number;
  updatedAt: string | null;
  nextUpdateAt?: string | null;
  jpyUpdatedAt?: string | null;
  provider: string;
  attributionUrl?: string;
  attributionText?: string;
  source?: 'live_api' | 'firestore_cache' | 'unavailable';
  stale?: boolean;
  globalMarginPct?: number;
  currencyMargins?: Record<string, number>;
  message?: string;
  error?: string;
}

export interface CifBreakdown {
  fobUsd: number;
  freightUsd: number;
  inspectionUsd: number;
  inspectionLabel: string;
  insuranceUsd: number;
  totalCifUsd: number;
  transitDaysRange: string;
  port: ShippingPort;
  shippingMethod: ShippingMethod;
  includeInsurance: boolean;
  rateAvailable?: boolean;
}

export interface Inquiry {
  id: string;
  trackingCode: string;
  type: 'inquiry' | 'reservation';
  vehicleId: string;
  vehicleStockCode: string;
  vehicleTitle: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  buyerCountry: string;
  destinationPortId: string;
  destinationPortName: string;
  shippingMethod: ShippingMethod;
  includeInsurance: boolean;
  fobPriceUsd: number;
  freightUsd: number;
  inspectionUsd: number;
  insuranceUsd: number;
  quotedCifUsd: number;
  currency: CurrencyCode;
  message: string;
  status: OrderMilestone;
  vesselName: string;
  etaDate: string;
  adminNotes: string;
  callStatus?:
    | 'called_no_answer'
    | 'interested'
    | 'send_stock_list'
    | 'quote_requested'
    | 'converted_customer';
  convertedCustomerId?: string;
  nextFollowUpDate?: string;
  followUpHistory?: Array<{
    note: string;
    stage: OrderMilestone;
    nextFollowUpDate?: string;
    actorName: string;
    actorUid: string;
    timestamp: string;
  }>;
  assignedRepUid?: string;
  assignedRepName?: string;
  assignedRepEmail?: string;
  archived?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderStatusRecord {
  trackingCode: string;
  inquiryId: string;
  vehicleStockCode: string;
  vehicleTitle: string;
  destinationPortName: string;
  shippingMethod: ShippingMethod;
  quotedCifUsd: number;
  currency: CurrencyCode;
  milestone: string;
  vesselName: string;
  vesselId?: string;
  vesselMmsi?: string;
  etaDate: string;
  publicNote: string;
  lockedExchangeRate?: number;
  lockedCurrency?: CurrencyCode;
  lockedRateDate?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExchangeRates {
  JPY: number;
  EUR: number;
  AUD: number;
  GBP: number;
  KES: number;
  ZAR: number;
  NZD: number;
  CAD: number;
  [isoCode: string]: number;
}

export interface CompanySettings {
  companyName: string;
  legalName?: string;
  registrationNumber?: string;
  companyRegNumber?: string;
  companyRegistrationNumber?: string;
  vatNumber?: string;
  licenseNumber?: string;
  tagline: string;
  officeAddress: string;
  supportEmail: string;
  companyPhone?: string;
  supportPhone?: string;
  phone?: string;
  whatsappPhone: string;
  whatsappNumber?: string;
  bankName: string;
  bankBranch: string;
  accountName: string;
  accountNumber: string;
  swiftCode: string;
  iban?: string;
  bankAddress: string;
  invoicePrefix?: string;
  invoiceValidityDays: number;
  quoteValidityDays?: number;
  timezone?: string;
  logoUrl?: string;
  stampUrl?: string;
  signatureUrl?: string;
  approvalThresholdUsd?: number;
  expenseApprovalThresholdUsd?: number;
  aiDailyLimitPerUser?: number;
  showThirdPartyBadges?: boolean;
  exchangeRates: ExchangeRates;
  updatedAt?: unknown;
}

export interface CompanyStatItem {
  id: string;
  value: number | null;
  suffix: string;
  displayText?: string;
  label: string;
  sublabel: string;
}

export interface LandingServiceItem {
  id: string;
  title: string;
  description: string;
  ctaLabel: string;
  ctaTarget: 'catalog' | 'live_auctions' | 'sourcing' | 'shipping' | 'contact' | 'how_to_buy';
  imageKey:
    | 'export'
    | 'auction'
    | 'sourcing'
    | 'purchasing'
    | 'inspection'
    | 'shipping'
    | 'documentation'
    | 'wholesale'
    | 'yard';
}

export interface RemittanceBankInfo {
  bankName: string;
  bankBranch: string;
  accountName: string;
  accountNumber: string;
  swiftCode: string;
  bankAddress: string;
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface CustomerTestimonial {
  id: string;
  customerName: string;
  country: string;
  vehiclePurchased: string;
  photoUrl: string;
  rating: number;
  reviewText: string;
  verified: boolean;
  approved: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LandingPageContent {
  promoBannerEnabled: boolean;
  promoBannerText: string;
  promoBannerCtaLabel: string;
  heroHeadline: string;
  heroSecondaryHeadline: string;
  heroDescription: string;
  heroProblemSolution: string;
  heroImageUrl: string;
  stats: CompanyStatItem[];
  services: LandingServiceItem[];
  aboutHeadline: string;
  aboutIntro: string;
  aboutMission: string;
  aboutTransparency: string;
  aboutImageUrl: string;
  remittanceBank?: RemittanceBankInfo;
  faqs: FaqItem[];
  contactPhone: string;
  contactWhatsapp: string;
  contactEmail: string;
  contactAddress: string;
  socialLinks: {
    facebook: string;
    instagram: string;
    youtube: string;
    linkedin: string;
  };
  seoTitle: string;
  seoDescription: string;
  updatedAt?: unknown;
}

export interface QuickSearchCriteria {
  make?: string;
  model?: string;
  yearMin?: string;
  yearMax?: string;
  priceRange?: string;
  bodyType?: string;
  fuel?: string;
  transmission?: string;
  mileageMax?: string;
  steering?: string;
  stockType?: 'ALL' | 'auzio_stock' | 'live_auctions' | 'partner_stock';
}

export type AppView =
  | 'home'
  | 'catalog'
  | 'how_to_buy'
  | 'track'
  | 'vessel_tracking'
  | 'customer_portal'
  | 'staff_console';

export interface ProformaDraft {
  invoiceNumber: string;
  issueDate: string;
  validUntilDate: string;
  vehicle: Vehicle;
  cif: CifBreakdown;
  currency: CurrencyCode;
  lockedExchangeRate?: number;
  lockedRateDate?: string;
  isRateLocked?: boolean;
  consigneeName: string;
  consigneeAddress: string;
  consigneePhone: string;
  consigneeEmail: string;
  trackingCode?: string;
}

// =============================================================================
// Enterprise Admin Console Modules (Accounts, HR, Tasks, Messaging, Targets)
// =============================================================================

export type FinanceRecordType = 'invoice' | 'payment' | 'expense' | 'reversal';
export type FinanceRecordStatus = 'paid' | 'pending' | 'overdue' | 'reconciled' | 'awaiting_approval' | 'reversed';

export interface FinanceRecord {
  id: string;
  type: FinanceRecordType;
  invoiceKind?: 'proforma' | 'commercial';
  referenceCode: string;
  orderId: string;
  orderNumber: string;
  containerId?: string;
  counterpartyName: string;
  category: string;
  amountUsd: number;
  nativeAmount?: number;
  lockedExchangeRate?: number;
  currency: CurrencyCode;
  status: FinanceRecordStatus;
  reconciled: boolean;
  verifiedByName?: string;
  verifiedAt?: string;
  approvedByOwnerName?: string;
  proofFileUrl?: string;
  proofFileName?: string;
  reversedOfId?: string;
  dueDate?: string;
  transactionDate: string;
  notes: string;
  archived?: boolean;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type HrDocStatus = 'verified' | 'uploaded' | 'pending' | 'missing';

export interface HrEmployee {
  id: string;
  authUid?: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string;
  department: string;
  jobTitle: string;
  role?: PersistedUserRole;
  teamLeadUid?: string;
  teamLeadName?: string;
  status: 'active' | 'on_leave' | 'inactive';
  baseSalaryUsd: number;
  baseSalaryPkr?: number;
  commissionRatePct: number;
  commissionTier?: string;
  perVehicleCommissionPkr?: number;
  commissionPerVehicle?: number;
  commissionEarnedPkr?: number;
  commissionEarned?: number;
  cnicDocStatus?: HrDocStatus;
  cnicDocUrl?: string;
  offerLetterStatus?: HrDocStatus;
  offerLetterUrl?: string;
  contractStatus?: HrDocStatus;
  contractUrl?: string;
  attendanceDaysThisMonth: number;
  leaveDaysRemaining: number;
  annualLeaveBalance?: number;
  sickLeaveBalance?: number;
  casualLeaveBalance?: number;
  performanceRating: number;
  joinedDate: string;
  notes: string;
  archived?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HrPrivateRecord {
  id: string; // matches HrEmployee.id
  cnic: string;
  homeAddress: string;
  baseSalaryPkr: number;
  bankName: string;
  bankAccountNumber: string;
  iban?: string;
  updatedAt?: unknown;
}

export interface HrAttendanceRecord {
  id: string;
  employeeId: string;
  employeeUid: string;
  employeeName: string;
  date: string; // YYYY-MM-DD
  checkInAt: string;
  checkOutAt?: string;
  status: 'present' | 'late' | 'half_day' | 'absent';
  createdAt?: unknown;
}

export interface HrPayrollRun {
  id: string;
  month: string; // YYYY-MM
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  baseSalaryPkr: number;
  commissionPkr: number;
  deductionsPkr: number;
  netPayPkr: number;
  fxPkrPerUsd: number;
  status: 'draft' | 'approved' | 'paid';
  postedExpenseId?: string;
  createdAt?: unknown;
}

export interface HrLeaveRequest {
  id: string;
  employeeId: string;
  employeeUid?: string;
  employeeName: string;
  department: string;
  teamLeadUid?: string;
  leaveType: 'annual' | 'sick' | 'casual' | 'personal' | 'unpaid';
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  status: 'pending' | 'team_lead_approved' | 'approved' | 'rejected';
  teamLeadApprovedBy?: string;
  reviewedByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TeamTask {
  id: string;
  title: string;
  description: string;
  department: string;
  assignedToUid?: string;
  assignedToName: string;
  linkedType?: 'lead' | 'order' | 'container' | 'general';
  linkedId?: string;
  linkedCode?: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'todo' | 'in_progress' | 'review' | 'done';
  dueDate: string;
  reminderSent?: boolean;
  archived?: boolean;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type TeamChannelId = 'general' | 'sales' | 'logistics' | 'operations' | 'accounts' | 'management' | 'direct';

export interface TeamChannelMessage {
  id: string;
  channel: TeamChannelId;
  dmRecipientUid?: string;
  dmRecipientName?: string;
  senderUid: string;
  senderName: string;
  senderRole: PersistedUserRole;
  body: string;
  mentions?: string[];
  linkedRecordCode?: string;
  attachmentUrl?: string;
  attachmentName?: string;
  createdAt?: unknown;
}

export type ContainerStage =
  | 'in_yard'
  | 'vessel_booked'
  | 'on_water'
  | 'arrived_port'
  | 'delivered';

export interface ContainerShipment {
  id: string;
  containerNumber: string;
  shipmentType?: ShippingMethod;
  sealNumber: string;
  shippingLine: string;
  vesselName: string;
  imoNumber: string;
  mmsiNumber: string;
  voyageNumber: string;
  loadingPort: string;
  dischargePort: string; // e.g. Southampton, Liverpool
  blNumber: string;
  etdDate: string;
  etaDate: string;
  originalEtaDate?: string;
  shippingCostUsd: number;
  clearingAgentName: string;
  clearingAgentPhone: string;
  customsStatus: 'pending' | 'submitted' | 'cleared' | 'hold';
  stage: ContainerStage;
  orderIds: string[];
  vehicleIds: string[];
  courierName?: string;
  courierTrackingNumber?: string;
  notes?: string;
  archived?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VehicleInternalCost {
  id: string; // matches Vehicle.id
  costPriceUsd: number;
  costCurrency: CurrencyCode;
  auctionFeeUsd: number;
  inlandTransportUsd: number;
  repairCostUsd: number;
  supplierName?: string;
  notes?: string;
  updatedAt?: unknown;
}

export interface KycSubmission {
  id: string;
  customerId: string;
  customerName: string;
  customerEmail?: string;
  companyName: string;
  docCategory?: string;
  idDocumentUrl: string;
  idDocumentName: string;
  fileUrl?: string;
  fileName?: string;
  businessDocUrl?: string;
  businessDocName?: string;
  vatNumber?: string;
  companyRegNumber?: string;
  status: 'pending' | 'under_review' | 'approved' | 'rejected';
  reviewedByName?: string;
  reviewNote?: string;
  reviewerNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CmsVersionRecord {
  id: string;
  versionNumber: number;
  status: 'draft' | 'published';
  savedByName: string;
  summary: string;
  content: LandingPageContent;
  createdAt?: unknown;
}

export interface BankingSettingsDoc {
  bankName: string;
  bankBranch: string;
  accountName: string;
  accountNumber: string;
  swiftCode: string;
  iban: string;
  sortCode?: string;
  beneficiaryCurrency?: string;
  bankAddress: string;
  updatedByUid: string;
  updatedByEmail: string;
  updatedAt?: unknown;
}

export interface SalesTarget {
  id: string;
  staffName: string;
  staffEmail: string;
  period: string;
  targetRevenueUsd: number;
  achievedRevenueUsd: number;
  targetUnits: number;
  soldUnits: number;
  commissionRatePct: number;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SalesPreviousWork {
  id: string;
  repUid: string;
  repName: string;
  repEmail: string;
  teamLeadUid?: string;
  workType: 'vehicle_sale' | 'dealer_account' | 'auction_sourcing' | 'repeat_client' | 'other';
  title: string;
  customerName: string;
  customerCompany: string;
  vehicleSummary: string;
  chassisCode?: string;
  destinationPort: string;
  dealValueUsd: number;
  currency: CurrencyCode;
  completedDate: string; // YYYY-MM-DD
  proofUrl?: string;
  proofFileName?: string;
  notes: string;
  archived?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

// =============================================================================
// Real External API Integrations (ExchangeRate-API & AISStream Vessel Tracking)
// =============================================================================

export interface ExchangeRateCacheDoc {
  base: 'USD';
  rates: Record<string, number>;
  jpyRates: Record<string, number>;
  supportedCount: number;
  globalMarginPct: number;
  currencyMargins: Record<string, number>;
  provider: string;
  attributionUrl: string;
  updatedAt: string;
  nextUpdateAt: string;
  jpyUpdatedAt: string;
  lastSyncStatus: 'ok' | 'stale' | 'error';
  lastError?: string;
}

export interface RegisteredVessel {
  id: string;
  name: string;
  mmsi: string;
  imo: string;
  callSign: string;
  carrier: string;
  voyageNumber: string;
  originPort: string;
  destinationPort: string;
  etaReported: string;
  etaManual: string;
  latitude: number | null;
  longitude: number | null;
  speedKnots: number | null;
  courseDeg: number | null;
  headingDeg: number | null;
  navStatus: number | null;
  aisDestination: string;
  lastAisUpdateAt: string;
  manualStatus: string;
  manualLocationNote: string;
  manualLatitude?: number | null;
  manualLongitude?: number | null;
  manualUpdatedAt: string;
  trackingEnabled: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ApiErrorLogEntry {
  id: string;
  provider: 'exchange_rate' | 'aisstream' | 'auction_feed';
  level: 'error' | 'warning' | 'info';
  message: string;
  timestamp: string;
}

export interface ApiIntegrationConfig {
  exchangeRateEnabled: boolean;
  vesselTrackingEnabled: boolean;
  commercialDisplayConfirmed: boolean;
  lastFxSyncAt: string;
  lastAisSyncAt: string;
  errorLogs: ApiErrorLogEntry[];
  updatedAt?: unknown;
}

export interface LiveVesselTelemetry {
  mmsi: string;
  vesselName: string;
  imo: string;
  callSign: string;
  latitude: number | null;
  longitude: number | null;
  speedKnots: number | null;
  courseDeg: number | null;
  headingDeg: number | null;
  navStatus: number | null;
  navStatusText?: string;
  vesselType?: string;
  flag?: string;
  lastPort?: string;
  positionReceivedAgo?: string;
  destination: string;
  reportedEta: string;
  lastAisUpdateAt: string;
  messageType: 'PositionReport' | 'ShipStaticData';
  dataSource?: 'aisstream' | 'global_ais';
}

export interface AisServiceStatusResponse {
  configured: boolean;
  enabled: boolean;
  connected: boolean;
  state:
    | 'unconfigured'
    | 'disabled'
    | 'idle_no_vessels'
    | 'connecting'
    | 'connected'
    | 'reconnecting'
    | 'error';
  endpoint: string;
  subscribedMmsis: string[];
  lastConnectedAt: string | null;
  lastMessageAt: string | null;
  lastSyncAt: string | null;
  reconnectAttempts: number;
  trackedVesselCount: number;
  positions: Record<string, LiveVesselTelemetry>;
  errorLogs: Array<{
    timestamp: string;
    level: 'error' | 'warning' | 'info';
    message: string;
  }>;
}

export interface AisTestConnectionResponse {
  ok: boolean;
  configured: boolean;
  testedAt: string;
  latencyMs: number;
  handshakeOk: boolean;
  subscriptionSent: boolean;
  sampleReceived: boolean;
  testedMmsis: string[];
  message: string;
  error?: string;
}

// =============================================================================
// Carapis Japanese & Global Dealer Stock ("Cars We Can Source From Japan")
// =============================================================================

export type CatalogSourceMode =
  | 'curated'
  | 'live_auctions'
  | 'dealer_stock'
  | 'jp_direct_dealers';

export type CarapisSourceSlug = string;

export interface CarapisSourceMeta {
  slug: string;
  name: string;
  region: string;
  country: string;
  isJapan: boolean;
  availability: string;
  cachedCount: number;
}

export interface CarapisInspectionInfo {
  passed?: boolean | null;
  verified?: boolean | null;
  sheetUrl?: string | null;
  summary?: string | null;
  rawDetails?: Record<string, unknown> | null;
}

export interface CarapisAccidentInfo {
  hasAccident: boolean | null;
  summary?: string | null;
  details?: string | null;
}

export interface CarapisPriceHistoryEntry {
  date: string;
  priceJpy: number;
  note?: string;
}

export interface CarapisPublicListing {
  id: string;
  source: CarapisSourceSlug;
  sourceLabel: string;
  country?: string;
  region?: string;
  isJapan?: boolean;
  make: string;
  model: string;
  trim: string;
  year: number;
  mileageKm: number | null;
  priceJpy: number;
  priceOriginal?: number;
  originalCurrency?: string;
  priceUsdRef: number | null;
  currency: string;
  location: string;
  fuelType: string;
  transmission: string;
  bodyType: string;
  color: string;
  photos: string[];
  inspectionSheet: CarapisInspectionInfo | null;
  accidentHistory: CarapisAccidentInfo | null;
  priceHistory: CarapisPriceHistoryEntry[] | null;
  isNewVehicle: boolean;
  lastSeenAt: string | null;
  cachedAt: string;
}

export interface CarapisListingsResponse {
  ok: boolean;
  configured: boolean;
  listings: CarapisPublicListing[];
  totalCached: number;
  sourceCounts: Record<string, number>;
  availableSources: CarapisSourceMeta[];
  lastSyncedAt: string | null;
  nextSyncAt: string | null;
  rateLimitResetAt: string | null;
  requestsUsedToday: number;
  dailyLimit: number;
  syncStatus: {
    status: 'idle' | 'ok' | 'partial_rate_limited' | 'error' | 'unconfigured';
    pagesFetched: number;
    listingsStored: number;
    rateLimited: boolean;
    message: string;
    finishedAt: string | null;
  };
}

// =============================================================================
// JP Direct Dealers Stock (Apple Auto Network + FLEX Japan)
// =============================================================================

export type JpDirectSourceId = 'apple_auto' | 'flex_japan';

export interface JpDirectListing {
  refId: string;
  source: JpDirectSourceId;
  sourceLabel: string;
  make: string;
  model: string;
  trim: string;
  title: string;
  year: number;
  yearLabel: string;
  mileageKm: number | null;
  engineCc: number | null;
  priceJpy: number;
  totalPriceJpy: number | null;
  bodyType: string;
  fuelType: string;
  transmission: string;
  drivetrain: string;
  color: string;
  prefecture: string;
  location: string;
  repairHistory: 'No Repair History' | 'Repair History Noted' | 'Unknown';
  chassisCode: string;
  equipment: string[];
  photos: string[];
  cachedAt: string;
}

export interface JpDirectListingsResponse {
  ok: boolean;
  listings: JpDirectListing[];
  totalCached: number;
  totalAvailableCount: number;
  sourceAvailableCounts: Record<JpDirectSourceId, number>;
  sourceCachedCounts: Record<JpDirectSourceId, number>;
  lastSyncedAt: string | null;
  nextSyncAt: string | null;
  syncStatus: {
    status: 'idle' | 'ok' | 'partial' | 'error';
    applePagesFetched: number;
    flexPagesFetched: number;
    listingsStored: number;
    message: string;
    finishedAt: string | null;
  };
}

export interface JpDirectSearchResponse {
  ok: boolean;
  mode: 'live_japan_search' | 'cached_fallback';
  queryApplied: string;
  makerCodeApplied: string;
  page: number;
  totalMatches: number;
  hasNextPage: boolean;
  cached: boolean;
  fetchedAt: string;
  listings: JpDirectListing[];
  message?: string;
}



